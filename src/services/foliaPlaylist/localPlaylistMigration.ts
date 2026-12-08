import type { LocalSong, SongResult } from '../../types';
import type { FoliaPlaylist, FoliaPlaylistEntry } from '../../types/foliaPlaylist';
import { getPlaybackSongKey, isStagePlaybackSong } from '../../utils/appPlaybackGuards';
import { toStoredSongSnapshot } from '../../utils/songSnapshot';
import {
    FAVORITE_PLAYLIST_NAME,
    UNNAMED_PLAYLIST_NAME,
    buildLocalEntry,
    buildLocalRepairIndex,
    createFoliaPlaylistId,
    repairLocalEntries,
} from './foliaPlaylistRows';

// src/services/foliaPlaylist/localPlaylistMigration.ts
// 旧的本地歌单（api_cache 里 `local_playlists` 一行，LocalPlaylist[]：{ id, name, songIds, createdAt, updatedAt, isFavorite? }）
// 变成 Folia 聚合歌单：一张变一张，id、名字、时间、isFavorite、歌的顺序照搬，每个 songId 变成一条本地歌或旧版混合收藏夹
// (`custom_playlist_track_<key>`) 的条目。
// 这里只做换算（纯函数）；什么时候迁、迁没迁过，在 foliaPlaylistService 的事务里。旧的那一行只读不写、不删。

export const LEGACY_LOCAL_PLAYLISTS_CACHE_KEY = 'local_playlists';
export const LEGACY_CUSTOM_PLAYLIST_TRACK_PREFIX = 'custom_playlist_track_';

type LegacyPlaylistSongRef = string | { id?: unknown } | null | undefined;
type LegacyLocalPlaylist = {
    id?: unknown;
    name?: unknown;
    songIds?: unknown;
    trackIds?: unknown;
    songs?: unknown;
    tracks?: unknown;
    createdAt?: unknown;
    updatedAt?: unknown;
    isFavorite?: unknown;
};

const normalizeSongIdRef = (value: LegacyPlaylistSongRef): string | null => {
    if (typeof value === 'string') return value || null;
    if (value && typeof value === 'object' && typeof value.id === 'string') return value.id || null;
    return null;
};

// 更早的版本把歌存在 songs / tracks / trackIds 里：依次找，用第一个非空的。
const resolveLegacySongIds = (playlist: LegacyLocalPlaylist): string[] => {
    for (const collection of [playlist.songIds, playlist.trackIds, playlist.songs, playlist.tracks]) {
        if (!Array.isArray(collection)) continue;
        const seen = new Set<string>();
        const songIds: string[] = [];
        (collection as LegacyPlaylistSongRef[]).forEach(ref => {
            const songId = normalizeSongIdRef(ref);
            if (!songId || seen.has(songId)) return;
            seen.add(songId);
            songIds.push(songId);
        });
        if (songIds.length > 0) return songIds;
    }
    return [];
};

export type LocalPlaylistMigrationResult = {
    playlists: FoliaPlaylist[];
    /** 曲库里已经没有的 id（旧版本读歌单时同样会丢掉它们）。 */
    droppedSongCount: number;
    /** 不是对象的行，跳过了几个。 */
    skippedPlaylistCount: number;
};

const buildCustomTrackEntry = (song: SongResult, addedAt: number): FoliaPlaylistEntry | null => {
    if (!song || typeof song !== 'object' || isStagePlaybackSong(song)) return null;
    const snapshot = toStoredSongSnapshot(song);
    const key = getPlaybackSongKey(snapshot);
    if (!key) return null;
    return { key, song: snapshot, addedAt };
};

/**
 * 把旧的本地歌单换算成 Folia 歌单。和旧版本读歌单时做的修补一样：曲库里没有的 id 尝试从旧版混合收藏夹缓存
 * (`custom_playlist_track_*`) 找回，仍找不到的丢掉，重复导入的副本换成 canonical 那条并去重。
 * 只有第一张标了 isFavorite 的算「我喜欢的音乐」。一张歌单坏了只跳过它自己。
 */
export const convertLegacyLocalPlaylists = (
    legacy: unknown,
    localSongs: readonly LocalSong[],
    now: number = Date.now(),
    customTracks?: ReadonlyMap<string, SongResult>,
): LocalPlaylistMigrationResult => {
    const result: LocalPlaylistMigrationResult = { playlists: [], droppedSongCount: 0, skippedPlaylistCount: 0 };
    if (!Array.isArray(legacy)) return result;

    const { validSongById, canonicalByDuplicateKey } = buildLocalRepairIndex(localSongs);
    const usedIds = new Set<string>();
    let hasFavorite = false;

    (legacy as unknown[]).forEach(item => {
        if (!item || typeof item !== 'object') {
            result.skippedPlaylistCount += 1;
            return;
        }
        const playlist = item as LegacyLocalPlaylist;
        const isFavorite = Boolean(playlist.isFavorite) && !hasFavorite;
        hasFavorite ||= isFavorite;
        const createdAt = typeof playlist.createdAt === 'number' ? playlist.createdAt : now;
        const updatedAt = typeof playlist.updatedAt === 'number' ? playlist.updatedAt : now;
        const songIds = resolveLegacySongIds(playlist);
        const entries: FoliaPlaylistEntry[] = [];
        const seenKeys = new Set<string>();
        songIds.forEach(songId => {
            const localSong = validSongById.get(songId);
            if (localSong) {
                const entry = buildLocalEntry(localSong, createdAt);
                if (!seenKeys.has(entry.key)) {
                    seenKeys.add(entry.key);
                    entries.push(entry);
                }
                return;
            }
            const customSong = customTracks?.get(songId);
            if (customSong) {
                const entry = buildCustomTrackEntry(customSong, createdAt);
                if (entry && !seenKeys.has(entry.key)) {
                    seenKeys.add(entry.key);
                    entries.push(entry);
                }
            }
        });
        result.droppedSongCount += songIds.length - entries.length;

        let id = typeof playlist.id === 'string' && playlist.id ? playlist.id : createFoliaPlaylistId();
        while (usedIds.has(id)) id = createFoliaPlaylistId();
        usedIds.add(id);

        result.playlists.push({
            id,
            name: typeof playlist.name === 'string' && playlist.name
                ? playlist.name
                : (isFavorite ? FAVORITE_PLAYLIST_NAME : UNNAMED_PLAYLIST_NAME),
            createdAt,
            updatedAt,
            ...(isFavorite ? { isFavorite: true } : {}),
            entries: repairLocalEntries(entries, validSongById, canonicalByDuplicateKey).entries,
        });
    });

    return result;
};

export type LegacyCustomTrackBackfillPlan = {
    appendByPlaylistId: Map<string, FoliaPlaylistEntry[]>;
    createPlaylists: FoliaPlaylist[];
};

/**
 * 为已先运行过一次上游迁移（当时只搬了本地歌、漏掉 custom_playlist_track_* 混合在线/B站歌）的库做一次性无损补迁。
 */
export const planLegacyCustomTrackBackfill = (
    legacy: unknown,
    customTracks: ReadonlyMap<string, SongResult>,
    existingPlaylists: ReadonlyArray<{ id: string; name: string; isFavorite?: boolean; existingKeys: ReadonlySet<string> }>,
    now: number = Date.now(),
): LegacyCustomTrackBackfillPlan => {
    const appendByPlaylistId = new Map<string, FoliaPlaylistEntry[]>();
    const createPlaylists: FoliaPlaylist[] = [];
    if (!Array.isArray(legacy) || customTracks.size === 0) {
        return { appendByPlaylistId, createPlaylists };
    }

    const existingById = new Map(existingPlaylists.map(p => [p.id, p]));
    const existingFavorite = existingPlaylists.find(p => p.isFavorite);
    const usedIds = new Set(existingPlaylists.map(p => p.id));
    let seenFavorite = false;

    (legacy as unknown[]).forEach(item => {
        if (!item || typeof item !== 'object') return;
        const playlist = item as LegacyLocalPlaylist;
        const isFavorite = Boolean(playlist.isFavorite) && !seenFavorite;
        seenFavorite ||= isFavorite;
        const createdAt = typeof playlist.createdAt === 'number' ? playlist.createdAt : now;
        const updatedAt = typeof playlist.updatedAt === 'number' ? playlist.updatedAt : now;
        const songIds = resolveLegacySongIds(playlist);

        const customEntries: FoliaPlaylistEntry[] = [];
        const localSeen = new Set<string>();
        songIds.forEach(songId => {
            const customSong = customTracks.get(songId);
            if (!customSong) return;
            const entry = buildCustomTrackEntry(customSong, createdAt);
            if (entry && !localSeen.has(entry.key)) {
                localSeen.add(entry.key);
                customEntries.push(entry);
            }
        });
        if (customEntries.length === 0) return;

        const legacyId = typeof playlist.id === 'string' && playlist.id ? playlist.id : '';
        const target = (legacyId ? existingById.get(legacyId) : undefined)
            ?? (isFavorite ? existingFavorite : undefined);

        if (target) {
            const prevPlanned = appendByPlaylistId.get(target.id) ?? [];
            const alreadyPlanned = new Set(prevPlanned.map(e => e.key));
            const toAppend = customEntries.filter(
                entry => !target.existingKeys.has(entry.key) && !alreadyPlanned.has(entry.key),
            );
            if (toAppend.length > 0) {
                appendByPlaylistId.set(target.id, [...prevPlanned, ...toAppend]);
            }
            return;
        }

        let id = legacyId || createFoliaPlaylistId();
        while (usedIds.has(id)) id = createFoliaPlaylistId();
        usedIds.add(id);
        createPlaylists.push({
            id,
            name: typeof playlist.name === 'string' && playlist.name
                ? playlist.name
                : (isFavorite ? FAVORITE_PLAYLIST_NAME : UNNAMED_PLAYLIST_NAME),
            createdAt,
            updatedAt,
            ...(isFavorite && !existingFavorite ? { isFavorite: true } : {}),
            entries: customEntries,
        });
    });

    return { appendByPlaylistId, createPlaylists };
};
