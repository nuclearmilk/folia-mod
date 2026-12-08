#!/usr/bin/env node
// Build or stage the Windows native taskbar lyrics sidecar (taskbar-lyrics.exe) into build/.
//
// Mirrors packaging/windows/build-wallpaper-helper.mjs:
// - No-op on non-Windows hosts so Linux/macOS builds never depend on a Windows Rust toolchain.
// - If FOLIA_TASKBAR_LYRICS_SOURCE_DIR (or sibling ../taskbar-lyrics) is present and has build.ps1,
//   invokes build.ps1 -Release and copies dist/taskbar-lyrics.exe into build/taskbar-lyrics.exe.
// - Otherwise reuses an already-staged build/taskbar-lyrics.exe if present.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT_DIR = path.join(ROOT, 'build');
const OUT_BIN = path.join(OUT_DIR, 'taskbar-lyrics.exe');

if (process.platform !== 'win32') {
  console.log('[taskbar-lyrics] non-Windows host, skipping build');
  process.exit(0);
}

mkdirSync(OUT_DIR, { recursive: true });

const sourceDir = process.env.FOLIA_TASKBAR_LYRICS_SOURCE_DIR
  || path.resolve(ROOT, '..', 'taskbar-lyrics');
const buildScript = path.join(sourceDir, 'build.ps1');
const builtExe = path.join(sourceDir, 'dist', 'taskbar-lyrics.exe');

if (existsSync(builtExe)) {
  copyFileSync(builtExe, OUT_BIN);
  console.log(`[taskbar-lyrics] staged ${OUT_BIN} from ${builtExe}`);
  process.exit(0);
}

if (existsSync(buildScript)) {
  execFileSync('powershell', ['-ExecutionPolicy', 'Bypass', '-File', buildScript, '-Release'], {
    stdio: 'inherit',
    cwd: sourceDir,
  });
  if (existsSync(builtExe)) {
    copyFileSync(builtExe, OUT_BIN);
    console.log(`[taskbar-lyrics] built and staged ${OUT_BIN}`);
    process.exit(0);
  }
}

if (existsSync(OUT_BIN)) {
  console.log(`[taskbar-lyrics] reusing existing ${OUT_BIN}`);
  process.exit(0);
}

console.warn(`[taskbar-lyrics] binary not found at ${OUT_BIN}; Windows taskbar lyrics will be unavailable until built.`);
