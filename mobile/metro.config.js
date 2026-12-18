// Metro config — extends the Expo default so the framework-agnostic engine
// living ABOVE this dir (repo-root `src/**`, plain JS) resolves cleanly inside
// the RN bundle. Metro refuses to bundle files outside the project root unless
// they sit in a declared watchFolder.
//
// IMPORTANT: watch ONLY `../src` (source files), NOT the whole repo root. The
// repo root carries the web app's node_modules (thousands of packages), `.git`,
// and the Obsidian vault — crawling all of it timed out Metro's file watcher
// ("Failed to start watch mode") and left the dependency graph empty. `src/`
// is bounded source only, so the watcher starts instantly.
//
// NativeWind v4 (Wave 2): `withNativeWind` wires the Tailwind CSS pipeline into
// Metro (compiles `global.css` → RN style objects). Applied last so it wraps the
// engine-scoped resolver config above.
const { getDefaultConfig } = require('expo/metro-config');
const { withNativeWind } = require('nativewind/metro');
const { FileStore } = require('metro-cache');
const path = require('path');

const projectRoot = __dirname;                           // .../salafull/mobile
const srcRoot = path.resolve(projectRoot, '..', 'src');  // .../salafull/src
const exerciseMediaRoot = path.resolve(projectRoot, '..', 'public', 'exercise-media');

const config = getDefaultConfig(projectRoot);

// Project-local Metro cache (isolation): the default OS-temp `metro-cache` is
// shared across every checkout on the machine. When the same repo is checked
// out in multiple git worktrees (the RN-port agents), Metro's transform cache
// keyed there leaks ABSOLUTE module paths from a SIBLING worktree into this
// build's dependency graph ("Unable to resolve ...agent-XXXX/mobile/node_
// modules/metro-runtime..."). Pinning the cache under this worktree keeps each
// checkout's graph self-contained. Regenerates automatically.
config.cacheStores = [
  new FileStore({ root: path.join(projectRoot, '.metro-cache') }),
];

// Let Metro read the engine source + exercise media above mobile/ — bounded folders only.
config.watchFolders = [srcRoot, exerciseMediaRoot];

// Resolve deps from the mobile package ONLY (never the web app's node_modules,
// which would pull conflicting react/react-native versions).
config.resolver.nodeModulesPaths = [path.resolve(projectRoot, 'node_modules')];

// Web-only optional SDKs imported lazily by shared `src/` modules: resolve to
// native no-op shims so Metro bundles cleanly without web DOM dependencies.
config.resolver.extraNodeModules = {
  ...(config.resolver.extraNodeModules || {}),
  '@sentry/browser': path.resolve(srcRoot, 'util', 'sentry-sdk', 'index.native.js'),
};

module.exports = withNativeWind(config, { input: './global.css' });
