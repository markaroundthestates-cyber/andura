// ══ REACT ENTRY POINT — Andura Clasic Build Phase 2 Routing Wire ══════════
// Per DECISIONS.md §D015 + §D016 + Co-CTO LOCK Phase 2 routing C hybrid.
// Phase 1 App.tsx placeholder = preserved (used as splash content reuse
// option future). Router config în src/react/routes/router.tsx.

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router-dom';
import { router } from './react/routes/router';
import { initSentry, stopSentry, captureException } from './util/sentry.js';
import { applyInitialTheme, ThemeSync } from './react/lib/themeSync';
import { applyInitialPalette, PaletteSync } from './react/lib/paletteSync';
import { useSettingsStore } from './react/stores/settingsStore';
import { runReactBoot } from './react/lib/reactBoot';
import { loadActiveBundle, syncHtmlLang } from './i18n/index.js';
import { isEnabled } from './util/featureFlags.js';
import './styles/global.css';

// Apply persisted theme synchronously pre-mount to prevent FOUC flash.
applyInitialTheme();
// Apply persisted palette (Luxury/Living Body override layer) pre-mount too —
// same anti-FOUC reason; clasic/brain-coach clear the attr so theme owns them.
applyInitialPalette();
// §i18n 2026-05-28 — sync <html lang> with the persisted/detected locale at
// boot so a11y tools + SEO see "en" by default (or "ro" if the user opted in
// via Cont > Setari > Limba). Pre-mount so the initial HTML reflects choice.
syncHtmlLang();

// §SECURITY-HIGH-1-SENTRY-FIX (DIM 10 SECURITY-AUDIT-DEEPER chat 5) +
// founder pick 2026-06-12 (crash reporting DEFAULT-ON, opt-out). Sentry init is
// gated on the persisted `telemetryOptIn` flag (SettingsPrivacy "Crash reporting"
// toggle). The default is now TRUE (settingsStore DEFAULTS) so a fresh / cold /
// PWA-updated bundle reports crashes unless the user has explicitly opted OUT —
// the persisted `false` survives reload + bundle update (zustand persist hydrates
// the stored value synchronously before this read). The gate still reads the live
// store value, so a user who turned it OFF keeps Sentry uninitialized. Toggle gates
// ONLY Sentry crash/error monitoring (PII-scrubbed sentry.js beforeSend) — NU usage
// metrics. Subscribe lazy-inits on a false->true flip so a user who opts back in
// mid-session starts reporting without a reload; a true->false flip calls
// stopSentry() (Sentry.close) so opting OUT stops NEW envelopes immediately,
// without waiting for the next reload (SECURITY-PRIVACY-03).
if (useSettingsStore.getState().telemetryOptIn) {
  initSentry();
}
useSettingsStore.subscribe((state, prevState) => {
  if (state.telemetryOptIn && !prevState.telemetryOptIn) {
    initSentry();
  } else if (!state.telemetryOptIn && prevState.telemetryOptIn) {
    // Opt OUT mid-session — stop NEW envelopes immediately (Sentry.close) instead
    // of waiting for the next reload (SECURITY-PRIVACY-03). Fire-and-forget.
    void stopSentry();
  }
});

// §13-H3 + §13-H4 audit fix — global async + sync error handlers route to
// Sentry. Catches errors escaping React ErrorBoundary tree (third-party
// scripts, async promise rejection unhandled, browser API exceptions).
window.addEventListener('unhandledrejection', (event) => {
  const reason = event.reason instanceof Error
    ? event.reason
    : new Error(String(event.reason));
  captureException(reason, { tags: { source: 'unhandledrejection' } });
});
window.addEventListener('error', (event) => {
  if (event.error instanceof Error) {
    captureException(event.error, { tags: { source: 'window.error' } });
  }
});

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Root element #root not found in index.html');
}

// The texts of the active language are their own download (i18n/bundles.lazy.js): the boot
// shell of index.html stays up until they are here, so no key or wrong language is ever drawn.
function start(root: HTMLElement): void {
// §S-07 audit fix (AUDIT-3) — wire boot orchestration into the React entry.
// The D028 vanilla→React swap left schema migrations + tier rotation + cloud
// restore wired only into the retired src/main.js. Fire-and-forget here so
// migrations + tier rotation run eagerly + a returning authenticated user's
// cloud backup is pulled, WITHOUT blocking first paint (graceful degradation
// per ADR 018 §4). See src/react/lib/reactBoot.ts for the no-data-loss
// invariants. Fresh-login restore is triggered separately in AuthCallback.
void runReactBoot();

createRoot(root).render(
  <StrictMode>
    {/* React Router v7: state updates already run in React.startTransition (the old v7_startTransition flag is the default). */}
    <ThemeSync />
    <PaletteSync />
    <RouterProvider router={router} />
  </StrictMode>
);
}
void loadActiveBundle().then(() => start(rootEl), () => {
  // Neither language came: no connection and no cache, or a deploy replaced the files. A
  // reload fetches the new page; once per tab, then again when the connection is back.
  window.addEventListener('online', () => window.location.reload());
  if (sessionStorage.getItem('andura-texts-retry')) return;
  sessionStorage.setItem('andura-texts-retry', '1');
  if (navigator.onLine) window.location.reload();
});

// LOCK V1 D060 + D064 — PWA quadruple optimization §4 modulepreload + hash-agnostic requestIdleCallback pattern (DECISIONS.md §D060 + §D064)
// Perf chat 5 MODULEPRELOAD-CRITICAL-CHUNKS-FIX (Lighthouse post-lazy
// opportunity #1) — preload Splash + Auth lazy chunks post-FCP idle.
// Vite default genereaza modulepreload pentru vendor chunks (react/state/
// icons), NU pentru React.lazy() dynamic imports — browser blocheaza pe
// chunk fetch la Suspense resolve ~150-300ms primul navigate.
//
// requestIdleCallback dupa mount = chunks descarcate parallel cu render
// initial, gata la React Suspense resolve (instant route swap). Fallback
// setTimeout pentru Safari < 16.4 fara rIC. ZERO impact LCP (fetch idle,
// nu blocheaza main thread). Maria 65 mobile 3G first-paint -100-150ms
// estimated. Hash-agnostic via Vite resolved import URL (NU fragile
// hard-coded path).
const preloadCriticalChunks = (): void => {
  // Splash = first-paint pe /, Auth = next-likely pentru anon users
  void import('./react/routes/screens/Splash');
  void import('./react/routes/screens/Auth');
  // route_prefetch_v1 (founder 2026-10-10: "inclusiv la schimbarea de pagini") — the
  // tabs and the workout flow are lazy chunks evaluated on the first tap; warm them
  // while the app is idle so the first switch is instant.
  // 2026-11-16 perf pass: run 3 s later. Fired right at the first idle, these ~30 chunks
  // downloaded in parallel with the first screen's own chunk — live Lighthouse LCP 7.3 s,
  // 92% render delay. The screen being opened is fetched by its route anyway; the rest
  // still warm well before a second tap.
  if (isEnabled('route_prefetch_v1')) {
    setTimeout(() => {
      void import('./react/routes/screens/antrenor/Antrenor');
      void import('./react/routes/screens/progres/Progres');
      void import('./react/routes/screens/istoric/Istoric');
      void import('./react/routes/screens/cont/Cont');
      void import('./react/routes/screens/antrenor/WorkoutPreview');
      void import('./react/routes/screens/antrenor/Workout');
    }, 3000);
  }
};
if ('requestIdleCallback' in window) {
  window.requestIdleCallback(preloadCriticalChunks, { timeout: 2000 });
} else {
  // Safari < 16.4 fallback — 200ms post-mount approximates idle
  setTimeout(preloadCriticalChunks, 200);
}
