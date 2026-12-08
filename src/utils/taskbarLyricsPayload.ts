// src/utils/taskbarLyricsPayload.ts
// Pure serializers converting Folia's parsed LyricData & SongResult into the compact JSON
// structures consumed by `taskbar-lyrics.exe --folia-ipc`.

import type { LyricData, SongResult } from '../types';
import type {
    TaskbarLyricsDataPayload,
    TaskbarLyricsLinePayload,
    TaskbarLyricsTrackPayload,
    TaskbarLyricsWordPayload,
} from '../types/taskbarLyrics';

function toSafeMs(seconds: number | undefined): number {
    if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) {
        return 0;
    }
    return Math.round(seconds * 1000);
}

/**
 * Resolve the translation text for a Folia lyric line (supports direct `translation` or `alternateTexts`).
 */
function resolveLineTranslation(line: LyricData['lines'][number]): string | undefined {
    if (typeof line.translation === 'string' && line.translation.trim().length > 0) {
        return line.translation.trim();
    }
    if (Array.isArray(line.alternateTexts)) {
        const tr = line.alternateTexts.find(
            (item) => item.role === 'translation' && typeof item.text === 'string' && item.text.trim().length > 0,
        );
        if (tr) {
            return tr.text.trim();
        }
    }
    return undefined;
}

/**
 * Convert Folia's `LyricData` into the wire payload for `taskbar-lyrics.exe --folia-ipc`.
 * Preserves word-by-word (syllable/word) timings when available so the taskbar performs smooth
 * karaoke sweep without re-fetching or re-parsing lyrics.
 */
export function buildTaskbarLyricsDataPayload(
    lyrics: LyricData | null | undefined,
    trackId?: string,
): TaskbarLyricsDataPayload {
    if (!lyrics || !Array.isArray(lyrics.lines) || lyrics.lines.length === 0) {
        return {
            track_id: trackId,
            is_synced: false,
            lines: [],
        };
    }

    const lines: TaskbarLyricsLinePayload[] = [];
    let hasTiming = false;

    for (const line of lyrics.lines) {
        const text = (line.fullText || '').trim();
        if (!text) continue;

        const startMs = toSafeMs(line.startTime);
        const endMs = toSafeMs(line.endTime);
        if (startMs > 0 || endMs > 0) {
            hasTiming = true;
        }

        const words: TaskbarLyricsWordPayload[] = [];
        if (Array.isArray(line.words) && line.words.length > 0) {
            for (const word of line.words) {
                if (Array.isArray(word.syllables) && word.syllables.length > 0) {
                    for (const syl of word.syllables) {
                        const sylText = syl.endsWithSpace ? `${syl.text} ` : syl.text;
                        if (!sylText) continue;
                        const wStart = toSafeMs(syl.startTime);
                        const wEnd = Math.max(wStart, toSafeMs(syl.endTime));
                        words.push({ start_ms: wStart, end_ms: wEnd, text: sylText });
                    }
                } else if (word.text) {
                    const wStart = toSafeMs(word.startTime);
                    const wEnd = Math.max(wStart, toSafeMs(word.endTime));
                    words.push({ start_ms: wStart, end_ms: wEnd, text: word.text });
                }
            }
            if (words.length > 0) {
                hasTiming = true;
            }
        }

        // Only attach word timings when the source actually carries word-level granularity
        // (multiple words or distinct timings); line-only LRC falls back to smooth line sweep.
        const useWordTiming = lyrics.isWordByWord === true
            || lyrics.ttml?.timingMode === 'Word'
            || words.length > 1;

        lines.push({
            start_ms: startMs,
            end_ms: endMs,
            text,
            translation: resolveLineTranslation(line),
            words: useWordTiming ? words : [],
        });
    }

    return {
        track_id: trackId,
        is_synced: hasTiming && lines.length > 0,
        lines,
    };
}

export function buildTaskbarLyricsTrackPayload(options: {
    song: SongResult | null;
    trackKey: string;
    externalTitle?: string | null;
    externalArtist?: string | null;
    coverUrl?: string | null;
    coverBase64?: string | null;
}): TaskbarLyricsTrackPayload | undefined {
    const { song, trackKey, externalTitle, externalArtist, coverUrl, coverBase64 } = options;

    if (!song && !externalTitle) {
        return undefined;
    }

    const title = song?.name || externalTitle || '';
    const artist = song?.artists?.map((a) => a.name).filter(Boolean).join(' / ')
        || externalArtist
        || '';
    const album = song?.album?.name || '';
    const isHttpCover = Boolean(coverUrl && /^https?:\/\//i.test(coverUrl));

    return {
        id: trackKey || String(song?.id ?? `${title}|${artist}`),
        title,
        artist,
        album,
        cover_url: isHttpCover ? (coverUrl ?? undefined) : undefined,
        cover_base64: coverBase64 ?? undefined,
    };
}
