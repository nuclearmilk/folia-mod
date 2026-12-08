import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import {
  TASKBAR_LYRICS_ENABLED_KEY,
  createTaskbarLyricsController,
  parseTaskbarLyricsEventLine,
} from '../../electron/taskbarLyrics/taskbarLyricsController.cjs';

function createFakeStore(initial: Record<string, unknown> = {}) {
  const data = new Map<string, unknown>(Object.entries(initial));
  return {
    get: (key: string) => data.get(key),
    set: (key: string, value: unknown) => {
      data.set(key, value);
    },
  };
}

function createFakeChildProcess() {
  const proc = new EventEmitter() as EventEmitter & {
    stdout: EventEmitter;
    stderr: EventEmitter;
    stdin: {
      destroyed: boolean;
      writable: boolean;
      written: string[];
      ended: boolean;
      write: (chunk: string) => boolean;
      end: () => void;
    };
    killed: boolean;
    kill: () => void;
  };
  proc.stdout = new EventEmitter();
  proc.stderr = new EventEmitter();
  proc.stdin = {
    destroyed: false,
    writable: true,
    written: [],
    ended: false,
    write(chunk: string) {
      this.written.push(chunk);
      return true;
    },
    end() {
      this.ended = true;
      this.writable = false;
    },
  };
  proc.killed = false;
  proc.kill = () => {
    proc.killed = true;
  };
  return proc;
}

describe('taskbarLyricsController', () => {
  it('parses valid JSONL events and ignores malformed lines', () => {
    expect(parseTaskbarLyricsEventLine('')).toBeNull();
    expect(parseTaskbarLyricsEventLine('not json')).toBeNull();
    expect(parseTaskbarLyricsEventLine('{"foo":1}')).toBeNull();
    expect(parseTaskbarLyricsEventLine('{"event":"pong"}')).toEqual({ event: 'pong' });
  });

  it('spawns with --folia-ipc, hydrates config on ready, and replays cached state & lyrics', () => {
    const store = createFakeStore();
    const fakeChild = createFakeChildProcess();
    const spawnFn = vi.fn(() => fakeChild);
    const statuses: any[] = [];
    const controls: any[] = [];

    const controller = createTaskbarLyricsController({
      store,
      platform: 'win32',
      resolveHelperPath: () => 'C:\\fake\\taskbar-lyrics.exe',
      spawnFn,
      onStatusChange: (s: any) => statuses.push(s),
      onControl: (c: any) => controls.push(c),
      logWarn: () => {},
      logError: () => {},
    });

    // Publish playback before sidecar is ready so it gets replayed once ready arrives.
    controller.publishState({ playing: true, position_ms: 1500, duration_ms: 180000, has_track: true });
    controller.publishLyrics({
      track_id: 'track-1',
      is_synced: true,
      lines: [{ start_ms: 1000, end_ms: 4000, text: 'Hello', words: [] }],
    });

    controller.setEnabled(true);
    expect(store.get(TASKBAR_LYRICS_ENABLED_KEY)).toBe(true);
    expect(spawnFn).toHaveBeenCalledWith(
      'C:\\fake\\taskbar-lyrics.exe',
      ['--folia-ipc'],
      expect.objectContaining({ windowsHide: true }),
    );

    fakeChild.stdout.emit(
      'data',
      '{"event":"ready","pid":42,"config":{"show_translation":false,"text_alignment":"center"}}\n',
    );

    const status = controller.getStatus();
    expect(status.running).toBe(true);
    expect(status.config).toEqual({ show_translation: false, text_alignment: 'center' });

    // Cached state + lyrics should have been replayed immediately on ready.
    const sentMessages = fakeChild.stdin.written.map((line) => JSON.parse(line));
    expect(sentMessages.map((m) => m.type)).toEqual(['state', 'lyrics']);

    // Config updates flow both ways.
    controller.updateConfig({ show_translation: true });
    expect(JSON.parse(fakeChild.stdin.written.at(-1)!)).toEqual({
      type: 'config',
      patch: { show_translation: true },
    });

    fakeChild.stdout.emit('data', '{"event":"control","action":"next"}\n');
    expect(controls).toEqual([{ action: 'next', positionMs: undefined }]);

    // Disabling sends graceful shutdown and closes stdin.
    controller.setEnabled(false);
    expect(JSON.parse(fakeChild.stdin.written.at(-1)!)).toEqual({ type: 'shutdown' });
    expect(fakeChild.stdin.ended).toBe(true);
    expect(controller.getStatus().enabled).toBe(false);
  });

  it('reports already_running without crash-loop restarting', () => {
    const store = createFakeStore();
    const fakeChild = createFakeChildProcess();
    const spawnFn = vi.fn(() => fakeChild);

    const controller = createTaskbarLyricsController({
      store,
      platform: 'win32',
      resolveHelperPath: () => 'C:\\fake\\taskbar-lyrics.exe',
      spawnFn,
      logWarn: () => {},
      logError: () => {},
    });

    controller.setEnabled(true);
    fakeChild.stdout.emit('data', '{"event":"already_running"}\n');
    fakeChild.emit('exit', 0, null);

    expect(controller.getStatus().error).toBe('already_running');
    expect(controller.getStatus().running).toBe(false);
    expect(spawnFn).toHaveBeenCalledTimes(1);
  });

  it('trips the crash-loop breaker after repeated unexpected exits', () => {
    vi.useFakeTimers();
    try {
      const store = createFakeStore();
      const children: ReturnType<typeof createFakeChildProcess>[] = [];
      const spawnFn = vi.fn(() => {
        const proc = createFakeChildProcess();
        children.push(proc);
        return proc;
      });

      const controller = createTaskbarLyricsController({
        store,
        platform: 'win32',
        resolveHelperPath: () => 'C:\\fake\\taskbar-lyrics.exe',
        spawnFn,
        restartBackoffMs: 100,
        crashLoopThreshold: 3,
        logWarn: () => {},
        logError: () => {},
      });

      controller.setEnabled(true);
      expect(children).toHaveLength(1);

      children[0].emit('exit', 1, null);
      vi.advanceTimersByTime(100);
      expect(children).toHaveLength(2);

      children[1].emit('exit', 1, null);
      vi.advanceTimersByTime(100);
      expect(children).toHaveLength(3);

      children[2].emit('exit', 1, null);
      vi.advanceTimersByTime(500);
      expect(children).toHaveLength(3);
      expect(controller.getStatus().error).toBe('crash_loop');
    } finally {
      vi.useRealTimers();
    }
  });
});
