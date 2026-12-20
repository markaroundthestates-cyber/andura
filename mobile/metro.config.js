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

// Shared src/ modules import storage siblings WITH an explicit extension
// (`./db.js`, `../storage/migrateAnonymousToAuth.js`); Metro then never tries the
// `.native` variant, so the APK ran the Dexie/IndexedDB versions (tier rotation,
// anonymous→auth migration) that cannot work on Hermes (2026-12-19). For a file
// under src/ that has a `<name>.native.<ext>` sibling, use the sibling on native.
const fs = require('fs');
const _nativeSibling = new Map();
// Skin packs are private artwork outside git: bundle them when they are on this machine,
// the empty list otherwise (or with ANDURA_NO_SKINS=1, for a build meant for a store).
const skinStub = path.join(projectRoot, 'lib', 'skins', 'packs.ts');
const skinPacks = path.join(projectRoot, 'assets', 'skins', 'packs.js');
const withSkins = fs.existsSync(skinPacks) && process.env.ANDURA_NO_SKINS !== '1';

config.resolver.resolveRequest = (context, moduleName, platform) => {
  const res = context.resolveRequest(context, moduleName, platform);
  if (withSkins && res?.type === 'sourceFile' && res.filePath === skinStub) {
    return { type: 'sourceFile', filePath: skinPacks };
  }
  if (platform === 'web' || !res || res.type !== 'sourceFile') return res;
  const file = res.filePath;
  if (!file.startsWith(srcRoot + path.sep) || /\.native\.[jt]sx?$/.test(file)) return res;
  if (!_nativeSibling.has(file)) {
    const sibling = file.replace(/\.([jt]sx?)$/, '.native.$1');
    _nativeSibling.set(file, sibling !== file && fs.existsSync(sibling) ? sibling : null);
  }
  const sibling = _nativeSibling.get(file);
  return sibling ? { type: 'sourceFile', filePath: sibling } : res;
};

module.exports = withNativeWind(config, { input: './global.css' });
