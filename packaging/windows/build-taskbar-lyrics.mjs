#!/usr/bin/env node
// Build or stage the Windows native taskbar lyrics sidecar (taskbar-lyrics.exe) into build/.
//
// Mirrors packaging/windows/build-wallpaper-helper.mjs:
// - No-op on non-Windows hosts so Linux/macOS builds never depend on a Windows Rust toolchain.
// - Local dev: stages dist/taskbar-lyrics.exe from FOLIA_TASKBAR_LYRICS_SOURCE_DIR or ../taskbar-lyrics,
//   or reuses an already-staged build/taskbar-lyrics.exe when present.
// - CI / clean checkout: clones FOLIA_TASKBAR_LYRICS_REPO (defaults to nuclearmilk/taskbar-lyrics)
//   into .taskbar-lyrics-src, runs `cargo build --release`, and stages build/taskbar-lyrics.exe.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT_DIR = path.join(ROOT, 'build');
const OUT_BIN = path.join(OUT_DIR, 'taskbar-lyrics.exe');
const DEFAULT_REPO_URL = 'https://github.com/nuclearmilk/taskbar-lyrics.git';

if (process.platform !== 'win32') {
  console.log('[taskbar-lyrics] non-Windows host, skipping build');
  process.exit(0);
}

mkdirSync(OUT_DIR, { recursive: true });

const forceBuild = process.env.FOLIA_TASKBAR_LYRICS_FORCE_BUILD === '1';
const localSourceDir = process.env.FOLIA_TASKBAR_LYRICS_SOURCE_DIR
  || path.resolve(ROOT, '..', 'taskbar-lyrics');
const localBuiltExe = path.join(localSourceDir, 'dist', 'taskbar-lyrics.exe');

if (!forceBuild && existsSync(localBuiltExe)) {
  copyFileSync(localBuiltExe, OUT_BIN);
  console.log(`[taskbar-lyrics] staged ${OUT_BIN} from ${localBuiltExe}`);
  process.exit(0);
}

if (!forceBuild && existsSync(OUT_BIN)) {
  console.log(`[taskbar-lyrics] reusing existing ${OUT_BIN}`);
  process.exit(0);
}

function hasTool(command) {
  try {
    execFileSync(command, ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

let buildDir = existsSync(path.join(localSourceDir, 'Cargo.toml')) ? localSourceDir : null;
if (!buildDir) {
  const cloneDir = path.join(ROOT, '.taskbar-lyrics-src');
  const repoUrl = process.env.FOLIA_TASKBAR_LYRICS_REPO || DEFAULT_REPO_URL;
  const repoRef = process.env.FOLIA_TASKBAR_LYRICS_REF || 'main';
  if (!existsSync(path.join(cloneDir, 'Cargo.toml'))) {
    console.log(`[taskbar-lyrics] cloning ${repoUrl} (${repoRef}) into ${cloneDir}`);
    execFileSync('git', ['clone', '--depth', '1', '--branch', repoRef, repoUrl, cloneDir], {
      stdio: 'inherit',
      cwd: ROOT,
    });
  } else {
    console.log(`[taskbar-lyrics] updating cached checkout in ${cloneDir}`);
    execFileSync('git', ['fetch', '--depth', '1', 'origin', repoRef], { stdio: 'inherit', cwd: cloneDir });
    execFileSync('git', ['checkout', '--force', 'FETCH_HEAD'], { stdio: 'inherit', cwd: cloneDir });
  }
  buildDir = cloneDir;
}

if (!hasTool('cargo')) {
  console.warn(`[taskbar-lyrics] cargo not found and ${OUT_BIN} is missing; Windows taskbar lyrics will be unavailable.`);
  process.exit(0);
}

const buildScript = path.join(buildDir, 'build.ps1');
if (!process.env.CI && existsSync(buildScript)) {
  execFileSync('powershell', ['-ExecutionPolicy', 'Bypass', '-File', buildScript, '-Release'], {
    stdio: 'inherit',
    cwd: buildDir,
  });
  const psBuiltExe = path.join(buildDir, 'dist', 'taskbar-lyrics.exe');
  if (existsSync(psBuiltExe)) {
    copyFileSync(psBuiltExe, OUT_BIN);
    console.log(`[taskbar-lyrics] built and staged ${OUT_BIN}`);
    process.exit(0);
  }
}

console.log(`[taskbar-lyrics] running cargo build --release in ${buildDir}`);
execFileSync('cargo', ['build', '--release'], { stdio: 'inherit', cwd: buildDir });
const cargoExe = path.join(buildDir, 'target', 'release', 'taskbar-lyrics.exe');
if (!existsSync(cargoExe)) {
  throw new Error(`[taskbar-lyrics] expected binary not found at ${cargoExe}`);
}
copyFileSync(cargoExe, OUT_BIN);
console.log(`[taskbar-lyrics] built and staged ${OUT_BIN}`);
