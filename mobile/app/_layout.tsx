// ══ ROOT LAYOUT (expo-router) — Wave 2 nav shell ═══════════════════════════
// Mirrors the PWA route tree (src/react/routes/router.tsx). Top-level screens
// (Splash / Auth / AuthCallback / Onboarding / Terms / Privacy / NotFound) sit
// here, OUTSIDE the bottom-nav shell — exactly like the web's TopLevelRoute. The
// authenticated 4-tab app lives under the `app/` segment (app/app/_layout.tsx),
// which carries the ProtectedRoute + onboarding + soft-delete + gym-only guards.
//
// This layout also: imports the NativeWind global stylesheet (compiled by Metro)
// and kicks off the Pulse font load (scaffolded — see lib/fonts.ts; .ttf files
// flagged missing, app does not block).

import '../lib/nativePolyfills';
import '../global.css';

import { useEffect } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { useFonts } from 'expo-font';
import { Stack, usePathname } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { pulseFontMap } from '../lib/fonts';
import { ToastViewport } from '../components/Toast';
import { OverlayHost, UnderOverlay } from '../components/OverlayModal';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { runLaunchUpdateCheck } from '../lib/updates';
import { useTheme, useThemeColorSchemeSync } from '../lib/theme';
import { runReactBoot } from '../../src/react/lib/reactBoot';
import { livePullNow, flushBeforeBackground } from '../../src/react/lib/liveSync';
import { syncHealthConnect } from '../lib/healthConnect';
import { registerBackgroundHealthImport } from '../lib/backgroundHealth';
import { installMetabolicLedger } from '../lib/metabolicLedger';
import { installAthleteWidget, athleteWidgetStale, scheduleAthleteWidgetRefresh } from '../lib/athleteWidget';
import { installNativePush } from '../lib/nativePush';
import { installRestAlertCleanup } from '../lib/restNotification';
import { closeStaleSession } from '../lib/staleSession';
import { setCrashRoute } from '../lib/crashLog';
import { installComposeYield } from '../lib/composeYield';

// Before any screen composes a plan.
installComposeYield();

export default function RootLayout() {
  // Empty map (fonts flagged missing) resolves instantly → never blocks render.
  useFonts(pulseFontMap());

  // Keep NativeWind's runtime colorScheme in lockstep with the stored theme so
  // `dark:` utilities + the token hook flip together (the web CSS cascade twin).
  useThemeColorSchemeSync();
  const { colors, isDark } = useTheme();
  const pathname = usePathname();
  useEffect(() => { setCrashRoute(pathname); }, [pathname]);

  // Launch-time OTA auto-check (§D102) + idempotent Andura boot orchestration
  // (migrations, tier rotation, storeSync push subs, liveSync pull, session
  // rehydration & cloud backup restore for returning authenticated users).
  useEffect(() => {
    const timer = setTimeout(() => {
      // Each boot step stands alone: one that throws must not skip the others.
      const step = (name: string, fn: () => unknown): void => {
        try {
          const r = fn();
          if (r && typeof (r as Promise<unknown>).catch === 'function') {
            (r as Promise<unknown>).catch((e) => console.warn(`[boot] ${name} failed:`, String(e)));
          }
        } catch (e) {
          console.warn(`[boot] ${name} failed:`, String(e));
        }
      };
      step('updates', runLaunchUpdateCheck);
      // First: a process Android started headless (Health Connect import) and kept is not a
      // cold start, so a session open since then was never checked for age.
      step('staleSession', closeStaleSession);
      step('metabolicLedger', installMetabolicLedger); // listens for the pull reactBoot starts
      step('reactBoot', runReactBoot);
      step('healthConnect', () => syncHealthConnect({ requestIfMissing: false }));
      // Overnight Health Connect import while the app is closed (replaces Andura Bridge).
      step('backgroundHealth', registerBackgroundHealthImport);
      // Home-screen widget: listens for sync/sign-out; a snapshot from another day or
      // account is rebuilt once the Coach has planned today (plan cache warm).
      step('widget', () => {
        installAthleteWidget();
        if (athleteWidgetStale()) scheduleAthleteWidgetRefresh(6000);
      });
      // Native push: keep this device's FCM token registered, route notification taps.
      step('push', installNativePush);
      step('restAlert', installRestAlertCleanup);
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  // Native foreground/background bridge for liveSync (replaces browser
  // visibilitychange on Android/iOS).
  useEffect(() => {
    const sub = AppState.addEventListener('change', (next: AppStateStatus) => {
      if (next === 'active') {
        closeStaleSession();
        void livePullNow('appstate_active');
        void syncHealthConnect({ requestIfMissing: false });
        if (athleteWidgetStale()) scheduleAthleteWidgetRefresh(4000);
      } else if (next === 'background' || next === 'inactive') {
        void flushBeforeBackground();
      }
    });
    return () => sub.remove();
  }, []);

  return (
    <SafeAreaProvider>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <ErrorBoundary resetKey={pathname}>
      <UnderOverlay>
        <Stack
          screenOptions={{
            headerShown: false,
            animation: 'fade_from_bottom',
            animationDuration: 220,
            contentStyle: { backgroundColor: colors.paper },
          }}
        />
      </UnderOverlay>
      </ErrorBoundary>
      <OverlayHost />
      <ToastViewport />
    </SafeAreaProvider>
  );
}
