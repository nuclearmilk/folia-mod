"use strict";

// build/beforePack.cjs
// Stages native runtimes for electron-builder's target platform and architecture.

const ARCH_NAMES = ["ia32", "x64", "armv7l", "arm64", "universal"];

exports.default = async (context) => {
  const arch = ARCH_NAMES[context.arch];
  if (!arch)
    throw new Error(
      `Unsupported electron-builder architecture ordinal: ${context.arch}`,
    );
  const { prepareBundledFfmpeg } = await import(
    "../packaging/ffmpeg/fetch-ffmpeg.mjs"
  );
  await prepareBundledFfmpeg({ platform: context.electronPlatformName, arch });
  // The analysis models' runtime (electron/analysis/mnn.cjs), built from the pinned MNN source.
  try {
    const { prepareBundledMnn } = await import("./buildMnnRuntime.mjs");
    await prepareBundledMnn({ platform: context.electronPlatformName, arch });
  } catch (err) {
    console.warn('[beforePack] Optional MNN build skipped or failed:', err.message);
  }
  // The two models (Beat This! final0, htdemucs), verified against shared/modelManifest.json; one
  // file each for every platform.
  try {
    const { prepareBundledModels } = await import("./fetchModels.mjs");
    await prepareBundledModels({ outputDir: require("path").join(context.packager.projectDir, "models") });
  } catch (err) {
    console.warn('[beforePack] Optional models fetch skipped or failed:', err.message);
  }
  // Steam Audio, the scene engine's room sound (electron/acoustics/): every desktop platform's library,
  // from the pinned official SDK zip; extraResources takes this target's build/steam-audio/${os}-${arch}.
  // A target the SDK has no library for (Linux arm64) skips the download: the app runs without room sound.
  try {
    const { prepareSteamAudio, hasSteamAudioFor } = await import("./fetchSteamAudio.mjs");
    if (hasSteamAudioFor(context.electronPlatformName, arch)) await prepareSteamAudio();
    else console.log(`[steam-audio] no library for ${context.electronPlatformName}-${arch}, skipped`);
  } catch (err) {
    if (process.env.CI) throw err;
    console.warn('[beforePack] Optional Steam Audio fetch skipped or failed:', err.message);
  }
  // The Apple Music companion only goes into a package that carries the Apple Music source (FOLIA_BUNDLED_SOURCES,
  // build/bundledSources.mjs).
  const { bundlesSource } = await import('./bundledSources.mjs');
  const withAppleMusic = bundlesSource('appleMusic');
  if (context.electronPlatformName === 'win32' && withAppleMusic) {
    // The Apple Music WebView2 host (sources/appleMusic/native/windows), compiled with MSBuild.
    try {
      const { prepareWindowsCompanion } = require('../sources/appleMusic/native/windows/prepareBundle.cjs');
      prepareWindowsCompanion({ arch, projectRoot: context.packager.projectDir });
    } catch (err) {
      if (process.env.CI) throw err;
      console.warn('[beforePack] Optional Windows Apple Music companion build skipped or failed:', err.message);
    }
  }
  if (context.electronPlatformName === 'darwin') {
    if (withAppleMusic) {
      const { prepareMacCompanion } = require('../sources/appleMusic/native/macos/prepareBundle.cjs');
      prepareMacCompanion({ arch, projectRoot: context.packager.projectDir });
    }
    const { prepareBundledKoffi } = await import('../packaging/macos/prepare-koffi.mjs');
    await prepareBundledKoffi({ arch, projectRoot: context.packager.projectDir });
    // The wallpaper's Stage Manager click guard (issue #698), a small native helper.
    const { prepareDesktopClickGuard } = await import('../packaging/macos/build-desktop-click-guard.mjs');
    await prepareDesktopClickGuard({ arch, projectRoot: context.packager.projectDir });
  }
};
