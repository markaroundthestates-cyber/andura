// ══ AUTHENTICATED SHELL (route prefix '/app') — guards + BottomNav ═════════
// RN twin of the PWA's /app branch: ProtectedRoute + Layout (src/react/routes/
// ProtectedRoute.tsx + Layout.tsx). The guards read the EXISTING web stores
// (src/react/stores/*) — auth logic is NOT reimplemented here. Guard order
// matches ProtectedRoute exactly:
//   1. not authenticated (+ not skip-auth)        → /auth
//   2. pendingDeletionRestore (soft-delete grace)  → /app/cont/restore-account
//   3. onboarding not completed                    → /onboarding/1
// Children render inside a Slot with the persistent BottomNav below — the web's
// 4-tab Layout shell. (The GymOnlyRoute gate lives on the workout route itself —
// app/app/antrenor/workout.tsx — mirroring router.tsx L175.)
//
// NOTE: the zustand `persist` stores read/write through the shared `kv` adapter
// (kv.native.js → MMKV on device, localStorage on web), so the guards read live
// persisted state on both native and web export — no AsyncStorage wiring needed.

import { useEffect, useState } from 'react';
import { View, Text, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Redirect, Slot, usePathname } from 'expo-router';
import { useAppStore } from '../../../src/react/stores/appStore';
import { useOnboardingStore } from '../../../src/react/stores/onboardingStore';
import { isAuthenticated as readAuthFromStorage } from '../../../src/auth.js';
import { runPostAuthSync } from '../../../src/react/lib/reactBoot';
import { BottomNav } from '../../components/BottomNav';
import { SessionPill } from '../../components/SessionPill';
import { PartnerInbox } from '../../components/PartnerInbox';
import { ErrorBoundary } from '../../components/ErrorBoundary';
import { MedicalDisclaimerModal } from '../../components/MedicalDisclaimerModal';
import { useSettingsStore } from '../../../src/react/stores/settingsStore';
import { SkinScene } from '../../components/skins/SkinScene';
import { GymBackdrop } from '../../components/skins/GymScene';
import { AuroraBackground } from '../../components/pulse/AuroraBackground';
import { isEnabled } from '../../../src/util/featureFlags.js';
import { useTheme } from '../../lib/theme';
import { t } from '../../../src/i18n/index.js';

const IN_SESSION_ROUTES = new Set([
  '/app/antrenor/workout',
  '/app/antrenor/finish-early-confirm',
  '/app/antrenor/post-rpe',
  '/app/antrenor/post-summary',
]);

export default function AppShellLayout() {
  const isAuthenticated = useAppStore((s) => s.isAuthenticated);
  const isSkipAuth = useAppStore((s) => s.isSkipAuth);
  const setAuthenticated = useAppStore((s) => s.setAuthenticated);
  const pendingDeletionRestore = useAppStore((s) => s.pendingDeletionRestore);
  const onboardingCompleted = useOnboardingStore((s) => s.completed);
  const pathname = usePathname();
  // Medical disclaimer gate (PWA Layout U-01 parity): shown until acknowledged; the
  // flag lives in the synced settings store, so accepting on any device counts.
  const acceptedDisclaimer = useSettingsStore((s) => s.acceptedDisclaimer);
  const acceptDisclaimer = useSettingsStore((s) => s.acceptDisclaimer);
  const { colors } = useTheme();
  const [hydrating, setHydrating] = useState<boolean>(
    () => !onboardingCompleted && !isSkipAuth && (isAuthenticated || readAuthFromStorage()),
  );

  // Mirror ProtectedRoute's mount sync: if storage already carries a valid
  // token (returning session) reflect it into the store.
  useEffect(() => {
    if (readAuthFromStorage() && !isAuthenticated) setAuthenticated(true);
  }, [isAuthenticated, setAuthenticated]);

  // Anti-race gate: for a returning authenticated user whose local onboarding
  // flag is still false (e.g. cold boot / fresh install / update), wait for
  // runPostAuthSync() to pull cloud state BEFORE redirecting to /onboarding/1.
  useEffect(() => {
    if (!hydrating) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      if (!cancelled) setHydrating(false);
    }, 8000);
    void runPostAuthSync().finally(() => {
      clearTimeout(timer);
      if (!cancelled) setHydrating(false);
    });
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [hydrating]);

  // 1. Auth gate — anon (no token, not skip-auth) → /auth.
  const passesAuthGate = isAuthenticated || isSkipAuth || readAuthFromStorage();
  if (!passesAuthGate) return <Redirect href="/auth" />;

  // 1b. Hold redirect while initial cloud hydration is in flight.
  if (hydrating && !onboardingCompleted) {
    return (
      <SafeAreaView edges={['top', 'bottom']} className="flex-1" style={{ backgroundColor: colors.paper, alignItems: 'center', justifyContent: 'center', gap: 12 }}>
        <ActivityIndicator size="large" color={colors.brick} />
        <Text style={{ color: colors.ink2, fontSize: 14 }}>{t('auth.syncing')}</Text>
      </SafeAreaView>
    );
  }

  // 2. Soft-delete grace — returning pending-deletion user → restore choice.
  //    Guard the self-redirect loop (the restore screen lives under /app/cont).
  if (pendingDeletionRestore && pathname !== '/app/cont/restore-account') {
    return <Redirect href="/app/cont/restore-account" />;
  }

  // 3. Onboarding gate — authenticated but onboarding incomplete → step 1.
  if (!onboardingCompleted) return <Redirect href="/onboarding/1" />;

  const inSession = IN_SESSION_ROUTES.has(pathname);

  return (
    <View style={{ flex: 1, backgroundColor: colors.paper }}>
      <AuroraBackground />
      {pathname === '/app/antrenor' && <SkinScene slot="home" />}
      <GymBackdrop pathname={pathname} />
      <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: 'transparent' }}>
        <View style={{ flex: 1, backgroundColor: 'transparent' }}>
          {/* A screen that throws shows the retry fallback in place of the screen only;
              the tab bar stays, and leaving the route clears it (PWA Layout parity). */}
          <ErrorBoundary resetKey={pathname}>
            <Slot />
          </ErrorBoundary>
        </View>
        {!inSession && <SessionPill />}
        {!inSession && <BottomNav />}
        {!inSession && isEnabled('partner_sync_v1') && <PartnerInbox />}
        <MedicalDisclaimerModal open={!acceptedDisclaimer} onAcknowledge={acceptDisclaimer} />
      </SafeAreaView>
    </View>
  );
}
