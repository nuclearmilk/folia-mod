// src/components/app/playback/bridges/useTaskbarLyricsBridge.ts
// Bridges Folia's live playback clock, parsed word-by-word lyrics, and album artwork directly to
// the Windows native taskbar-lyrics.exe sidecar over Electron IPC.

import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { PlayerState } from '../../../../types';
import type { LyricData, SongResult } from '../../../../types';
import type { TaskbarLyricsStatus } from '../../../../types/taskbarLyrics';
import {
    buildTaskbarLyricsDataPayload,
    buildTaskbarLyricsTrackPayload,
} from '../../../../utils/taskbarLyricsPayload';
import { getPlaybackSongKey } from '../../../../utils/appPlaybackGuards';
import { currentTime } from '../../../../stores/motionSignals';
import { getObservedMedia } from '../../../../services/hifi/hifiMediaShim';
import { omni } from '../../../../services/onlineMusic/omni';

const PLAYBACK_DRIFT_SYNC_INTERVAL_MS = 2000;
const COVER_THUMBNAIL_PX = 96;

type UseTaskbarLyricsBridgeOptions = {
    isElectronWindow: boolean;
    currentSong: SongResult | null;
    lyrics: LyricData | null;
    coverUrl: string | null;
    duration: number;
    playerState: PlayerState;
    audioSrc: string | null;
    lyricTimelineOffsetMs?: number;
    audioRef: RefObject<HTMLAudioElement | null>;
    getDisplayAudioElement?: () => HTMLAudioElement | null;
    isNowPlayingStageActive: boolean;
    externalTrackTitle: string | null;
    externalTrackArtist: string | null;
    isNowPlayingControlDisabledRef: RefObject<boolean>;
    taskbarHasTrackRef: RefObject<boolean>;
    taskbarPlayerStateRef: RefObject<PlayerState>;
    mediaSessionPlayRef: RefObject<() => Promise<void>>;
    mediaSessionPauseRef: RefObject<() => void>;
    mediaSessionPrevRef: RefObject<() => void>;
    mediaSessionNextRef: RefObject<() => Promise<void> | void>;
};

async function renderCoverUrlToBase64(url: string): Promise<string | null> {
    if (typeof document === 'undefined' || typeof Image === 'undefined') {
        return null;
    }
    if (url.startsWith('data:image/')) {
        return url;
    }
    return new Promise((resolve) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        const timer = window.setTimeout(() => resolve(null), 4000);
        img.onload = () => {
            window.clearTimeout(timer);
            try {
                const canvas = document.createElement('canvas');
                canvas.width = COVER_THUMBNAIL_PX;
                canvas.height = COVER_THUMBNAIL_PX;
                const ctx = canvas.getContext('2d');
                if (!ctx) {
                    resolve(null);
                    return;
                }
                ctx.drawImage(img, 0, 0, COVER_THUMBNAIL_PX, COVER_THUMBNAIL_PX);
                resolve(canvas.toDataURL('image/jpeg', 0.88));
            } catch {
                resolve(null);
            }
        };
        img.onerror = () => {
            window.clearTimeout(timer);
            resolve(null);
        };
        img.src = url;
    });
}

export const useTaskbarLyricsBridge = ({
    isElectronWindow,
    currentSong,
    lyrics,
    coverUrl,
    duration,
    playerState,
    audioSrc,
    lyricTimelineOffsetMs,
    audioRef,
    getDisplayAudioElement,
    isNowPlayingStageActive,
    externalTrackTitle,
    externalTrackArtist,
    isNowPlayingControlDisabledRef,
    taskbarHasTrackRef,
    taskbarPlayerStateRef,
    mediaSessionPlayRef,
    mediaSessionPauseRef,
    mediaSessionPrevRef,
    mediaSessionNextRef,
}: UseTaskbarLyricsBridgeOptions) => {
    const isWindowsElectron = isElectronWindow && window.electron?.platform === 'win32';
    const [status, setStatus] = useState<TaskbarLyricsStatus | null>(null);
    const [resolvedCoverBase64, setResolvedCoverBase64] = useState<{ url: string; data: string } | null>(null);

    const lastSentTrackKeyRef = useRef<string>('');
    const lastSentCoverRef = useRef<string>('');

    // Subscribe to sidecar status (enabled / running / config).
    useEffect(() => {
        if (!isWindowsElectron || !window.electron?.getTaskbarLyricsStatus) {
            setStatus(null);
            return;
        }
        let cancelled = false;
        void window.electron.getTaskbarLyricsStatus()
            .then((next) => {
                if (!cancelled) setStatus(next);
            })
            .catch(() => {});

        const unsubscribe = window.electron.onTaskbarLyricsStatusChanged?.((next) => {
            if (!cancelled) setStatus(next);
        });
        return () => {
            cancelled = true;
            unsubscribe?.();
        };
    }, [isWindowsElectron]);

    const isActive = Boolean(isWindowsElectron && status?.enabled && status?.running);

    // For non-HTTP(S) covers (blob:, file:, data:, local embedded FLAC/MP3 art), render a small
    // 96x96 JPEG base64 thumbnail once per cover URL so Monet dual-color extraction & the Start-
    // button cover overlay work seamlessly for local tracks too.
    useEffect(() => {
        if (!isActive || !coverUrl) {
            setResolvedCoverBase64(null);
            return;
        }
        if (/^https?:\/\//i.test(coverUrl)) {
            setResolvedCoverBase64(null);
            return;
        }
        let cancelled = false;
        void renderCoverUrlToBase64(coverUrl).then((data) => {
            if (!cancelled && data) {
                setResolvedCoverBase64({ url: coverUrl, data });
            }
        });
        return () => {
            cancelled = true;
        };
    }, [coverUrl, isActive]);

    const trackKey = currentSong
        ? getPlaybackSongKey(currentSong)
        : (isNowPlayingStageActive && externalTrackTitle ? `stage:${externalTrackTitle}|${externalTrackArtist ?? ''}` : '');

    // Push parsed lyrics whenever lyrics, track, or active sidecar changes.
    useEffect(() => {
        if (!isActive || !window.electron?.publishTaskbarLyricsData) {
            return;
        }
        const payload = buildTaskbarLyricsDataPayload(lyrics, trackKey || undefined);
        void window.electron.publishTaskbarLyricsData(payload).catch((err) => {
            console.warn('[TaskbarLyrics] Failed to publish lyrics:', err);
        });
    }, [isActive, lyrics, trackKey]);

    // Push playback state & track metadata (and keep clock synced every 2s while playing).
    useEffect(() => {
        if (!isActive || !window.electron?.publishTaskbarLyricsState) {
            lastSentTrackKeyRef.current = '';
            lastSentCoverRef.current = '';
            return;
        }

        const publishState = (forceIncludeTrack: boolean) => {
            const hasTrack = Boolean(currentSong || (isNowPlayingStageActive && externalTrackTitle));
            if (!hasTrack) {
                lastSentTrackKeyRef.current = '';
                lastSentCoverRef.current = '';
                void window.electron?.publishTaskbarLyricsState({
                    playing: false,
                    position_ms: 0,
                    duration_ms: 0,
                    has_track: false,
                }).catch(() => {});
                return;
            }

            const audioElement = getObservedMedia(getDisplayAudioElement?.() ?? audioRef.current);
            const rawSec = audioElement?.currentTime ?? currentTime.get();
            const clipStartMs = audioSrc ? omni.previewClipStartMsOfAudioSource(audioSrc) : 0;
            const positionMs = Math.max(0, Math.round((Number.isFinite(rawSec) ? rawSec : 0) * 1000) + clipStartMs);
            const durationMs = Math.max(
                0,
                Math.round((Number.isFinite(duration) && duration > 0 ? duration : (currentSong?.durationMs ?? 0) / 1000) * 1000),
            );
            const isPlaying = playerState === PlayerState.PLAYING;
            const offsetMs = typeof lyricTimelineOffsetMs === 'number' && Number.isFinite(lyricTimelineOffsetMs)
                ? Math.round(lyricTimelineOffsetMs)
                : 0;

            const matchingBase64 = resolvedCoverBase64 && resolvedCoverBase64.url === coverUrl
                ? resolvedCoverBase64.data
                : null;
            const coverSig = matchingBase64 ? `b64:${coverUrl}` : (coverUrl ?? '');
            const includeTrack = forceIncludeTrack
                || trackKey !== lastSentTrackKeyRef.current
                || coverSig !== lastSentCoverRef.current;

            if (includeTrack) {
                lastSentTrackKeyRef.current = trackKey;
                lastSentCoverRef.current = coverSig;
            }

            const track = includeTrack
                ? buildTaskbarLyricsTrackPayload({
                    song: currentSong,
                    trackKey,
                    externalTitle: isNowPlayingStageActive ? externalTrackTitle : null,
                    externalArtist: isNowPlayingStageActive ? externalTrackArtist : null,
                    coverUrl,
                    coverBase64: matchingBase64,
                })
                : undefined;

            void window.electron?.publishTaskbarLyricsState({
                playing: isPlaying,
                position_ms: positionMs,
                duration_ms: durationMs,
                offset_ms: offsetMs,
                sampled_at_epoch_ms: Date.now(),
                has_track: true,
                track,
            }).catch(() => {});
        };

        publishState(true);

        const observedMedia = getObservedMedia(getDisplayAudioElement?.() ?? audioRef.current);
        const handleSeekOrMeta = () => publishState(false);
        if (observedMedia) {
            observedMedia.addEventListener('seeked', handleSeekOrMeta);
            observedMedia.addEventListener('loadedmetadata', handleSeekOrMeta);
        }

        const timer = playerState === PlayerState.PLAYING
            ? window.setInterval(() => publishState(false), PLAYBACK_DRIFT_SYNC_INTERVAL_MS)
            : null;
        return () => {
            if (observedMedia) {
                observedMedia.removeEventListener('seeked', handleSeekOrMeta);
                observedMedia.removeEventListener('loadedmetadata', handleSeekOrMeta);
            }
            if (timer !== null) {
                window.clearInterval(timer);
            }
        };
    }, [
        audioRef,
        audioSrc,
        coverUrl,
        currentSong,
        duration,
        externalTrackArtist,
        externalTrackTitle,
        getDisplayAudioElement,
        isActive,
        isNowPlayingStageActive,
        lyricTimelineOffsetMs,
        playerState,
        resolvedCoverBase64,
        trackKey,
    ]);

    // Route playback control commands from taskbar tray/click back to Folia.
    useEffect(() => {
        if (!isWindowsElectron || !window.electron?.onTaskbarLyricsControl) {
            return;
        }
        return window.electron.onTaskbarLyricsControl((control) => {
            if (isNowPlayingControlDisabledRef.current || !taskbarHasTrackRef.current) {
                return;
            }
            if (control.action === 'previous') {
                mediaSessionPrevRef.current();
                return;
            }
            if (control.action === 'next') {
                void mediaSessionNextRef.current();
                return;
            }
            if (control.action === 'pause') {
                mediaSessionPauseRef.current();
                return;
            }
            if (control.action === 'play') {
                void mediaSessionPlayRef.current();
                return;
            }
            if (control.action === 'toggle_play_pause') {
                if (taskbarPlayerStateRef.current === PlayerState.PLAYING) {
                    mediaSessionPauseRef.current();
                } else {
                    void mediaSessionPlayRef.current();
                }
            }
        });
    }, [
        isNowPlayingControlDisabledRef,
        isWindowsElectron,
        mediaSessionNextRef,
        mediaSessionPauseRef,
        mediaSessionPlayRef,
        mediaSessionPrevRef,
        taskbarHasTrackRef,
        taskbarPlayerStateRef,
    ]);
};
