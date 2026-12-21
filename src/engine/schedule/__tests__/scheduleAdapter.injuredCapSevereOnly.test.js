// dp_injured_cap_severe_only_v1 (2026-12-21, probe midweek1221) — one pain report of any
// region / intensity capped the week at 3 days for 42 days. Real case (founder, Thu
// 2026-12-17): calendar Mon/Tue/Thu/Fri/Sun, report { umar-drept, intensity 2 } → today
// LEGS became FULL, Friday null, the week's glutes 0 / calves 0 / hams 3. "Nu ma mai doare"
// cleared only the pin. Now only a severe (3), uncleared report caps the week.

import { describe, it, expect, beforeEach } from 'vitest';
import { world, resetWorld } from '../../../../tests/engine/full-path-sim/fp-config.js';
import { DEV_FLAGS_KEY } from '../../../util/featureFlags.js';
import { DB } from '../../../db.js';
import { injuredCapApplies } from '../../injuredDayCap.js';
import { pinPain, clearPainPin } from '../../dp/painMemory.js';

const AT = new Date(2026, 11, 17, 7, 30).getTime();
const H = 3600e3;
const pain = (region, intensity, ts = AT - H) => ({ type: 'pain', region, intensity, ts });

describe('injuredCapApplies', () => {
  beforeEach(() => localStorage.clear());

  it('a mild / medium report does not cap the week (the probe reports)', () => {
    DB.set('pain-cdl', [pain('umar-drept', 2)]);
    expect(injuredCapApplies(AT)).toBe(false);
    DB.set('pain-cdl', [pain('lombar', 1)]);
    expect(injuredCapApplies(AT)).toBe(false);
  });

  it('a severe report caps it, within 42 days only', () => {
    DB.set('pain-cdl', [pain('genunchi-drept', 3)]);
    expect(injuredCapApplies(AT)).toBe(true);
    DB.set('pain-cdl', [pain('genunchi-drept', 3, AT - 43 * 24 * H)]);
    expect(injuredCapApplies(AT)).toBe(false);
  });

  it('a clear after the report lifts it; a clear before a new report does not', () => {
    DB.set('pain-cdl', [{ type: 'pain-cleared', region: 'lombar', ts: AT - H / 2 }, pain('lombar', 3)]);
    expect(injuredCapApplies(AT)).toBe(false);
    DB.set('pain-cdl', [pain('lombar', 3), { type: 'pain-cleared', region: 'lombar', ts: AT - 2 * H }]);
    expect(injuredCapApplies(AT)).toBe(true);
  });

  it('"Nu ma mai doare" on the pinned lift writes the clear', () => {
    DB.set('pain-cdl', [pain('umar-drept', 3)]);
    pinPain('Barbell Bench Press', { region: 'umar-drept', intensity: 3 });
    expect(injuredCapApplies(AT + H)).toBe(true);
    clearPainPin('Barbell Bench Press');
    expect(injuredCapApplies(AT + H)).toBe(false);
    expect(DB.get('pain-cdl')[0]).toMatchObject({ type: 'pain-cleared', region: 'umar-drept' });
  });
});

const WEEK = [true, true, false, true, true, false, false]; // Mon/Tue/Thu/Fri
const MON = new Date(2026, 11, 21, 8, 0);
const HINGE = /deadlift|good.?morning|hyperext|back extension|glute.?ham|barbell.*squat|back squat|goblet|hip thrust/i;

async function week(flagOn, entry) {
  const days = [];
  for (let off = 0; off < 7; off++) {
    if (!WEEK[off]) continue;
    resetWorld();
    localStorage.setItem(DEV_FLAGS_KEY, JSON.stringify({ dp_injured_cap_own_days_v1: true, dp_injured_cap_severe_only_v1: flagOn }));
    localStorage.setItem('wv2-schedule-store', JSON.stringify({ state: { days: WEEK.map((a) => (a ? 'training' : 'rest')) } }));
    DB.set('pain-cdl', [{ ...entry, ts: MON.getTime() - H }]);
    world.useOnboardingStore.setState({
      data: { age: 35, sex: 'm', trainingType: 'gym', goal: 'masa', frequency: '4', experience: 'intermediar', weight: 85, height: 180 },
      completed: true,
      completedAt: MON.getTime(),
    });
    const plan = await world.composePlannedWorkoutToday(new Date(MON.getTime() + off * 86400000));
    if (plan && !plan.error && plan.exercises?.length) days.push({ off, exercises: plan.exercises });
  }
  return days;
}

describe('dp_injured_cap_severe_only_v1 — the week through the compose path', () => {
  beforeEach(() => localStorage.clear());

  it('OFF — a medium shoulder report drops Friday (the bug)', async () => {
    const days = await week(false, { type: 'pain', region: 'umar-drept', intensity: 2 });
    expect(days.map((d) => d.off)).toEqual([0, 1, 4]);
  }, 120000);

  it('ON — a medium shoulder report keeps his 4 days', async () => {
    const days = await week(true, { type: 'pain', region: 'umar-drept', intensity: 2 });
    expect(days.map((d) => d.off)).toEqual([0, 1, 3, 4]);
  }, 120000);

  it('ON — a mild lumbar report keeps 4 days and still no hinge / axial lift', async () => {
    const days = await week(true, { type: 'pain', region: 'lombar', intensity: 1 });
    expect(days.map((d) => d.off)).toEqual([0, 1, 3, 4]);
    for (const d of days) for (const e of d.exercises) expect(HINGE.test(e.engineName), e.engineName).toBe(false);
  }, 120000);

  it('ON — a severe knee report still caps the week at 3 of his days', async () => {
    const days = await week(true, { type: 'pain', region: 'genunchi-drept', intensity: 3 });
    expect(days.map((d) => d.off)).toEqual([0, 1, 4]);
  }, 120000);
});
