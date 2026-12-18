// ══ Native Web-API polyfills (React Native boot) ═════════════════════════════
// Installs minimal synchronous browser shims backed by native storage so shared
// `src/` modules on `main` (auth.js, firebase.js, reactBoot.ts, liveSync.ts,
// Zustand persist stores, storeSync.ts, i18n, engine) run natively with full
// cross-restart persistence and zero web-code forks.
import { kv } from '../../src/storage/kv';

const g = globalThis as Record<string, unknown>;

// 1. Synchronous persistent localStorage backed by op-sqlite Tier-0 `kv`.
if (typeof g !== 'undefined' && typeof (g.localStorage as Storage | undefined)?.setItem !== 'function') {
  const nativeLocalStorage: Storage = {
    get length() {
      return kv.keys().length;
    },
    clear() {
      kv.clearAll();
    },
    getItem(key: string) {
      return kv.getItem(String(key));
    },
    key(index: number) {
      const keys = kv.keys();
      return index >= 0 && index < keys.length ? (keys[index] ?? null) : null;
    },
    removeItem(key: string) {
      kv.removeItem(String(key));
    },
    setItem(key: string, value: string) {
      kv.setItem(String(key), String(value));
    },
  };
  Object.defineProperty(g, 'localStorage', {
    value: nativeLocalStorage,
    configurable: true,
    enumerable: true,
    writable: true,
  });
}

// 2. Minimal CustomEvent + in-process EventTarget on globalThis/window when
//    absent (Hermes does not provide DOM EventTarget by default). Powers
//    `andura:signedout` and guards `window.addEventListener(...)` calls in
//    shared `src/` modules (reactBoot.ts, liveSync.ts, auth.js).
type Listener = (ev: unknown) => void;
const _winListeners = new Map<string, Set<Listener>>();

if (typeof g !== 'undefined' && typeof g.CustomEvent === 'undefined') {
  class NativeCustomEvent<T = unknown> {
    readonly type: string;
    readonly detail: T | undefined;
    constructor(type: string, init?: { detail?: T }) {
      this.type = type;
      this.detail = init?.detail;
    }
  }
  g.CustomEvent = NativeCustomEvent;
}

if (typeof g !== 'undefined' && typeof g.addEventListener !== 'function') {
  g.addEventListener = (type: string, fn: Listener) => {
    if (typeof fn !== 'function') return;
    let set = _winListeners.get(type);
    if (!set) {
      set = new Set();
      _winListeners.set(type, set);
    }
    set.add(fn);
  };
  g.removeEventListener = (type: string, fn: Listener) => {
    _winListeners.get(type)?.delete(fn);
  };
  g.dispatchEvent = (ev: { type?: string }) => {
    const type = ev?.type;
    if (!type) return false;
    const set = _winListeners.get(type);
    if (!set) return true;
    for (const fn of [...set]) {
      try {
        fn(ev);
      } catch {
        // Isolate listener failures, matching DOM dispatchEvent semantics.
      }
    }
    return true;
  };
}

// 3. AbortSignal.timeout polyfill (Hermes / RN 0.76 lacks static AbortSignal.timeout,
//    used by src/auth.js, src/firebase.js, and storeSync.ts fetch timeouts).
if (
  typeof AbortSignal !== 'undefined' &&
  typeof (AbortSignal as { timeout?: unknown }).timeout !== 'function' &&
  typeof AbortController !== 'undefined'
) {
  (AbortSignal as unknown as { timeout: (ms: number) => AbortSignal }).timeout = (ms: number) => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
    }, ms);
    if (typeof (timer as { unref?: () => void }).unref === 'function') {
      (timer as { unref: () => void }).unref();
    }
    return controller.signal;
  };
}


