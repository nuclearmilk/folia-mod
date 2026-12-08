import { describe, expect, it } from 'vitest';
import type { LyricData, SongResult } from '../../src/types';
import {
  buildTaskbarLyricsDataPayload,
  buildTaskbarLyricsTrackPayload,
} from '../../src/utils/taskbarLyricsPayload';

describe('taskbarLyricsPayload', () => {
  it('converts word-by-word syllables and translations into milliseconds', () => {
    const lyrics: LyricData = {
      isWordByWord: true,
      lines: [
        {
          startTime: 1.25,
          endTime: 4.5,
          fullText: 'Hello world',
          translation: '你好世界',
          words: [
            {
              text: 'Hello',
              startTime: 1.25,
              endTime: 2.0,
              syllables: [
                { text: 'Hel', startTime: 1.25, endTime: 1.6 },
                { text: 'lo', startTime: 1.6, endTime: 2.0, endsWithSpace: true },
              ],
            },
            {
              text: 'world',
              startTime: 2.0,
              endTime: 4.5,
            },
          ],
        },
        {
          startTime: 5.0,
          endTime: 8.0,
          fullText: 'Second line',
          alternateTexts: [{ role: 'translation', text: '第二行' }],
          words: [],
        },
      ],
    };

    const payload = buildTaskbarLyricsDataPayload(lyrics, 'song-42');
    expect(payload.track_id).toBe('song-42');
    expect(payload.is_synced).toBe(true);
    expect(payload.lines).toHaveLength(2);
    expect(payload.lines[0]).toEqual({
      start_ms: 1250,
      end_ms: 4500,
      text: 'Hello world',
      translation: '你好世界',
      words: [
        { start_ms: 1250, end_ms: 1600, text: 'Hel' },
        { start_ms: 1600, end_ms: 2000, text: 'lo ' },
        { start_ms: 2000, end_ms: 4500, text: 'world' },
      ],
    });
    expect(payload.lines[1].translation).toBe('第二行');
  });

  it('handles null/empty lyrics gracefully', () => {
    expect(buildTaskbarLyricsDataPayload(null, 'x')).toEqual({
      track_id: 'x',
      is_synced: false,
      lines: [],
    });
  });

  it('builds track payload with HTTP cover_url or local cover_base64', () => {
    const song = {
      id: 12345,
      name: 'Sakura',
      artists: [{ id: 1, name: 'Artist A' }, { id: 2, name: 'Artist B' }],
      album: { id: 9, name: 'Spring Album', picUrl: '' },
      durationMs: 210000,
    } as SongResult;

    const httpTrack = buildTaskbarLyricsTrackPayload({
      song,
      trackKey: 'netease:12345',
      coverUrl: 'https://example.com/cover.jpg',
    });
    expect(httpTrack).toEqual({
      id: 'netease:12345',
      title: 'Sakura',
      artist: 'Artist A / Artist B',
      album: 'Spring Album',
      cover_url: 'https://example.com/cover.jpg',
      cover_base64: undefined,
    });

    const localTrack = buildTaskbarLyricsTrackPayload({
      song,
      trackKey: 'local:1',
      coverUrl: 'blob:http://localhost/abc',
      coverBase64: 'data:image/jpeg;base64,AAAA',
    });
    expect(localTrack?.cover_url).toBeUndefined();
    expect(localTrack?.cover_base64).toBe('data:image/jpeg;base64,AAAA');
  });
});
