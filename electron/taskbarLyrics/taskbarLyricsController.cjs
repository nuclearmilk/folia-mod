// electron/taskbarLyrics/taskbarLyricsController.cjs
// Manages the Windows native taskbar-lyrics.exe sidecar process in `--folia-ipc` mode.
//
// All side effects (spawn, timers, store) are dependency-injected so the lifecycle,
// JSONL protocol, replay-on-ready, and crash-loop protection can be unit-tested headless.

const TASKBAR_LYRICS_ENABLED_KEY = 'TASKBAR_LYRICS_ENABLED';

const RESTART_BACKOFF_MS = 2000;
const CRASH_LOOP_THRESHOLD = 3;
const CRASH_LOOP_WINDOW_MS = 60_000;
const SHUTDOWN_GRACE_MS = 1500;

/**
 * Pure JSONL parser for sidecar stdout lines. Returns the event object if valid, else null.
 */
function parseTaskbarLyricsEventLine(line) {
  if (typeof line !== 'string' || line.trim() === '') {
    return null;
  }
  try {
    const parsed = JSON.parse(line);
    if (parsed && typeof parsed.event === 'string') {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function createTaskbarLyricsController(options = {}) {
  const {
    store,
    platform = process.platform,
    resolveHelperPath = () => null,
    spawnFn = require('child_process').spawn,
    logWarn = console.warn.bind(console),
    logError = console.error.bind(console),
    setTimeoutFn = setTimeout,
    clearTimeoutFn = clearTimeout,
    nowFn = () => Date.now(),
    restartBackoffMs = RESTART_BACKOFF_MS,
    crashLoopThreshold = CRASH_LOOP_THRESHOLD,
    crashLoopWindowMs = CRASH_LOOP_WINDOW_MS,
    shutdownGraceMs = SHUTDOWN_GRACE_MS,
    onStatusChange,
    onControl,
  } = options;

  let child = null;
  let running = false;
  let stopping = false;
  let config = null;
  let error = null;
  let stdoutBuffer = '';
  let restartTimer = null;
  let shutdownKillTimer = null;
  let crashTimestamps = [];

  // Cache the latest state and lyrics so a freshly started/restarted sidecar immediately
  // receives the current track without waiting for the renderer's next poll tick.
  let lastState = null;
  let lastLyrics = null;

  function isSupported() {
    return platform === 'win32';
  }

  function isEnabledStored() {
    if (!store || typeof store.get !== 'function') {
      return false;
    }
    return store.get(TASKBAR_LYRICS_ENABLED_KEY) === true;
  }

  function buildStatus() {
    const supported = isSupported();
    const helperPath = supported ? resolveHelperPath() : null;
    const available = Boolean(helperPath);
    const enabled = supported && isEnabledStored();
    return {
      supported,
      available,
      enabled,
      running: enabled && running && Boolean(child),
      config: config ? { ...config } : null,
      error,
    };
  }

  function emitStatus() {
    if (typeof onStatusChange === 'function') {
      onStatusChange(buildStatus());
    }
  }

  function clearRestartTimer() {
    if (restartTimer) {
      clearTimeoutFn(restartTimer);
      restartTimer = null;
    }
  }

  function clearShutdownKillTimer() {
    if (shutdownKillTimer) {
      clearTimeoutFn(shutdownKillTimer);
      shutdownKillTimer = null;
    }
  }

  function writeLine(payload) {
    if (!child || !child.stdin || child.stdin.destroyed || !child.stdin.writable) {
      return false;
    }
    try {
      child.stdin.write(`${JSON.stringify(payload)}\n`);
      return true;
    } catch (err) {
      logWarn('[TaskbarLyrics] Failed to write stdin line:', err?.message || err);
      return false;
    }
  }

  function replayCachedPlayback() {
    if (lastState) {
      writeLine({ type: 'state', ...lastState });
    }
    if (lastLyrics) {
      writeLine({ type: 'lyrics', ...lastLyrics });
    }
  }

  function handleParsedEvent(evt) {
    if (!evt) return;
    if (evt.event === 'ready') {
      running = true;
      error = null;
      if (evt.config && typeof evt.config === 'object') {
        config = { ...evt.config };
      }
      replayCachedPlayback();
      emitStatus();
      return;
    }

    if (evt.event === 'config_changed') {
      if (evt.config && typeof evt.config === 'object') {
        config = { ...evt.config };
      }
      emitStatus();
      return;
    }

    if (evt.event === 'control') {
      if (typeof evt.action === 'string' && typeof onControl === 'function') {
        onControl({
          action: evt.action,
          positionMs: typeof evt.position_ms === 'number' ? evt.position_ms : undefined,
        });
      }
      return;
    }

    if (evt.event === 'already_running') {
      running = false;
      error = 'already_running';
      emitStatus();
    }
  }

  function handleStdoutChunk(chunk) {
    stdoutBuffer += String(chunk);
    const lines = stdoutBuffer.split(/\r?\n/);
    stdoutBuffer = lines.pop() ?? '';
    for (const line of lines) {
      const evt = parseTaskbarLyricsEventLine(line);
      if (evt) {
        handleParsedEvent(evt);
      }
    }
  }

  function scheduleRestartIfNeeded() {
    clearRestartTimer();
    if (stopping || !isEnabledStored() || error === 'already_running') {
      return;
    }

    const now = nowFn();
    crashTimestamps = crashTimestamps.filter((ts) => now - ts <= crashLoopWindowMs);
    crashTimestamps.push(now);
    if (crashTimestamps.length >= crashLoopThreshold) {
      error = 'crash_loop';
      logError('[TaskbarLyrics] Sidecar crashed repeatedly; pausing auto-restart.');
      emitStatus();
      return;
    }

    restartTimer = setTimeoutFn(() => {
      restartTimer = null;
      if (!stopping && isEnabledStored() && !child) {
        spawnSidecar();
      }
    }, restartBackoffMs);
    if (typeof restartTimer?.unref === 'function') {
      restartTimer.unref();
    }
  }

  function spawnSidecar() {
    if (!isSupported()) {
      return buildStatus();
    }
    if (child) {
      return buildStatus();
    }

    const helperPath = resolveHelperPath();
    if (!helperPath) {
      running = false;
      error = 'binary_missing';
      emitStatus();
      return buildStatus();
    }

    clearRestartTimer();
    stopping = false;
    error = null;
    stdoutBuffer = '';

    let spawned;
    try {
      spawned = spawnFn(helperPath, ['--folia-ipc'], {
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
    } catch (err) {
      running = false;
      error = err?.message || 'spawn_failed';
      logError('[TaskbarLyrics] Failed to spawn sidecar:', error);
      emitStatus();
      return buildStatus();
    }

    child = spawned;

    spawned.stdout?.on('data', (chunk) => {
      if (child !== spawned) return;
      handleStdoutChunk(chunk);
    });

    spawned.stderr?.on('data', (chunk) => {
      const text = String(chunk).trim();
      if (text) {
        logWarn('[TaskbarLyrics stderr]', text);
      }
    });

    spawned.on('error', (err) => {
      if (child !== spawned) return;
      child = null;
      running = false;
      error = err?.message || 'process_error';
      logError('[TaskbarLyrics] Sidecar error:', error);
      emitStatus();
      scheduleRestartIfNeeded();
    });

    spawned.on('exit', (code, signal) => {
      if (child !== spawned) return;
      child = null;
      running = false;
      clearShutdownKillTimer();

      if (!stopping && isEnabledStored() && error !== 'already_running') {
        logWarn(`[TaskbarLyrics] Sidecar exited unexpectedly (code=${code}, signal=${signal})`);
        error = error || 'exited';
        emitStatus();
        scheduleRestartIfNeeded();
      } else {
        emitStatus();
      }
    });

    emitStatus();
    return buildStatus();
  }

  function stopSidecar() {
    stopping = true;
    clearRestartTimer();
    const target = child;
    if (!target) {
      running = false;
      emitStatus();
      return buildStatus();
    }

    child = null;
    running = false;

    try {
      if (target.stdin && !target.stdin.destroyed && target.stdin.writable) {
        target.stdin.write(`${JSON.stringify({ type: 'shutdown' })}\n`);
        target.stdin.end();
      }
    } catch {
      // ignore broken pipe during shutdown
    }

    clearShutdownKillTimer();
    shutdownKillTimer = setTimeoutFn(() => {
      shutdownKillTimer = null;
      try {
        target.kill();
      } catch {
        // already exited
      }
    }, shutdownGraceMs);
    if (typeof shutdownKillTimer?.unref === 'function') {
      shutdownKillTimer.unref();
    }

    emitStatus();
    return buildStatus();
  }

  function startIfEnabled() {
    if (!isSupported()) {
      return buildStatus();
    }
    if (isEnabledStored()) {
      return spawnSidecar();
    }
    return buildStatus();
  }

  function setEnabled(enabled) {
    const next = Boolean(enabled);
    if (!isSupported()) {
      return buildStatus();
    }
    store?.set?.(TASKBAR_LYRICS_ENABLED_KEY, next);
    error = null;
    crashTimestamps = [];
    if (next) {
      return spawnSidecar();
    }
    return stopSidecar();
  }

  function updateConfig(patch) {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
      return buildStatus();
    }
    if (config) {
      config = { ...config, ...patch };
    }
    writeLine({ type: 'config', patch });
    emitStatus();
    return buildStatus();
  }

  function publishState(state) {
    if (!state || typeof state !== 'object') {
      return false;
    }
    lastState = state;
    if (!running || !child) {
      return false;
    }
    return writeLine({ type: 'state', ...state });
  }

  function publishLyrics(lyricsPayload) {
    if (!lyricsPayload || typeof lyricsPayload !== 'object') {
      lastLyrics = { lines: [], is_synced: false };
    } else {
      lastLyrics = lyricsPayload;
    }
    if (!running || !child) {
      return false;
    }
    return writeLine({ type: 'lyrics', ...lastLyrics });
  }

  function stop() {
    stopSidecar();
  }

  return {
    getStatus: buildStatus,
    startIfEnabled,
    setEnabled,
    updateConfig,
    publishState,
    publishLyrics,
    stop,
  };
}

module.exports = {
  TASKBAR_LYRICS_ENABLED_KEY,
  parseTaskbarLyricsEventLine,
  createTaskbarLyricsController,
};
