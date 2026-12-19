// ══ Crimson Athlete widget — on-device test states (debug only) ════════════
// Opened by deep link (andura:///app/cont/widget-test?state=r85) while testing the
// home-screen widget on a phone. Works only with the debug log switched on in
// Settings; it writes a SYNTHETIC snapshot to the widget (never to the account) and
// `state=real` puts the real one back. Anything else returns to Account.
import { useEffect } from 'react';
import { View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { isDebugEnabled } from '../../../../src/react/lib/debugLog';
import { getAuthState } from '../../../../src/auth.js';
import { getCurrentLocale } from '../../../../src/i18n/index.js';
import { tod } from '../../../../src/db.js';
import { dumpAthleteWidget, setAthleteWidgetSnapshot } from '../../../modules/athlete-widget';
import {
  athleteWidgetLabels,
  refreshAthleteWidget,
  resetAthleteWidget,
  type AthleteWidgetSnapshot,
} from '../../../lib/athleteWidget';

function yesterday(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function testState(state: string): AthleteWidgetSnapshot | null {
  const base: AthleteWidgetSnapshot = {
    v: 1,
    uid: getAuthState()?.uid ?? 'test',
    date: tod(),
    lang: getCurrentLocale(),
    readiness: 85,
    workout: { state: 'planned', title: 'Push', sub: 'Chest & Shoulders' },
    weight: { kg: 77.4, date: tod() },
    kcal: { consumed: 1400, target: 1788 },
    labels: athleteWidgetLabels(),
  };
  const r = /^r(\d{1,3})$/.exec(state);
  if (r) return { ...base, readiness: Math.min(100, Number(r[1])) };
  switch (state) {
    case 'over': return { ...base, kcal: { consumed: 1950, target: 1788 } };
    case 'zero': return { ...base, kcal: { consumed: 600, target: 0 } };
    case 'nometa': return { ...base, kcal: { consumed: null, target: null } };
    case 'rest': return { ...base, workout: { state: 'rest' } };
    case 'done': return { ...base, workout: { state: 'done', title: 'Legs' } };
    case 'active': return { ...base, workout: { state: 'active', title: 'Pull' } };
    case 'long': return { ...base, workout: { state: 'planned', title: 'Shoulders and arms', sub: 'Shoulders, Biceps, Triceps & Forearms' } };
    case 'stale': return { ...base, date: yesterday() };
    case 'noread': return { ...base, readiness: null };
    default: return null;
  }
}

export default function WidgetTest() {
  const { state, dump } = useLocalSearchParams<{ state?: string; dump?: string }>();
  useEffect(() => {
    void (async () => {
      if (isDebugEnabled() && typeof state === 'string') {
        if (state === 'real') {
          await resetAthleteWidget();
          await refreshAthleteWidget();
        } else if (state === 'empty') {
          await resetAthleteWidget();
        } else {
          const snap = testState(state);
          if (snap) await setAthleteWidgetSnapshot(JSON.stringify(snap));
        }
        // ?dump=1: the drawing as a PNG in the app's external files dir (adb pull).
        if (dump === '1') await dumpAthleteWidget(state).catch(() => null);
      }
      router.replace('/app/cont' as never);
    })();
  }, [state, dump]);
  return <View testID="widget-test" style={{ flex: 1 }} />;
}
