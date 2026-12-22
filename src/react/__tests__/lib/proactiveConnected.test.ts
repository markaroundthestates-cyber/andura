// proactive_connected_v1 (D189 #9) — the proactive checks read real data. Every caller
// passed `{}`, so protein, low energy, untrained groups and breaks never fired.

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { DB, todDate } from '../../../db.js';
import { getProactiveAlerts } from '../../lib/engineWrappers';
import { proactiveContext, inactivityMinDays } from '../../lib/proactiveContext';
import { useNutritionStore } from '../../stores/nutritionStore';
import { useProgresStore } from '../../stores/progresStore';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { useAerobicStore } from '../../stores/aerobicStore';
import { t } from '../../../i18n/index.js';

const DAY = 86400000;
const NOW = Date.now();
const iso = (back: number): string => {
  const d = new Date(NOW);
  d.setDate(d.getDate() - back);
  return todDate(d);
};
const at = (back: number): number => NOW - back * DAY;

function seed(opts: { logs?: Array<{ ex: string; back: number }>; protein?: number; energy?: number } = {}): void {
  localStorage.clear();
  useOnboardingStore.setState({ data: { ...useOnboardingStore.getState().data, weight: 90, frequency: '3' } });
  useProgresStore.setState({ weightLog: [{ kg: 90, date: iso(1), ts: at(1) }] as never });
  const dailyLog = [];
  for (let back = 1; back <= 6; back++) {
    dailyLog.push({ dateISO: iso(back), kcal: null, protein: opts.protein ?? 170, ts: at(back) });
  }
  useNutritionStore.setState({ dailyLog } as never);
  DB.set('logs', (opts.logs ?? []).map((l) => ({ ex: l.ex, w: 50, r: 10, ts: at(l.back), date: iso(l.back) })));
  if (opts.energy != null) {
    const answers: Record<string, number> = {};
    for (let back = 0; back < 3; back++) answers[iso(back)] = opts.energy;
    DB.set('readiness', answers);
  }
}

const types = (ctx: Record<string, unknown>, home = false): string[] =>
  getProactiveAlerts(ctx, { home }).map((a) => a.id.replace(/_\d+$/, ''));

describe('proactive checks connected to real data', () => {
  beforeEach(() => localStorage.removeItem('_devFlags'));

  it('protein under the app target fires, against the same target the nutrition screen shows', () => {
    seed({ protein: 90, logs: [{ ex: 'Leg Press', back: 1 }] });
    const alerts = getProactiveAlerts(proactiveContext());
    const protein = alerts.find((a) => a.id.startsWith('protein_deficit'));
    expect(protein?.text).toContain('162'); // 90 kg x 1.8 g/kg
  });

  it('protein on target stays quiet', () => {
    seed({ protein: 170, logs: [{ ex: 'Leg Press', back: 1 }] });
    expect(types(proactiveContext())).not.toContain('protein_deficit');
  });

  it('low energy on the last check-ins fires (answer 1 + low protein the day before)', () => {
    seed({ protein: 50, energy: 1, logs: [{ ex: 'Leg Press', back: 1 }] });
    expect(types(proactiveContext())).toContain('sleep_debt');
  });

  it('a "normal" energy answer never shows a PR-day alert (the readiness card owns it)', () => {
    seed({ energy: 3, logs: [{ ex: 'Leg Press', back: 1 }] });
    expect(types(proactiveContext())).not.toContain('pr_opportunity');
  });

  it('a big group untrained for more than a week is named the way the user reads it', () => {
    seed({ logs: [{ ex: 'Flat Barbell Bench', back: 10 }, { ex: 'Leg Press', back: 1 }] });
    const alert = getProactiveAlerts(proactiveContext()).find((a) => a.id.startsWith('undertrained_groups'));
    expect(alert?.text).toContain(t('coachEngine.muscleGroupsBare.piept').toLowerCase());
    expect(alert?.text).not.toContain('picioare-');
  });

  it('a break off his schedule fires once, without the list of every group on top', () => {
    seed({ logs: [{ ex: 'Flat Barbell Bench', back: 7 }, { ex: 'Leg Press', back: 7 }] });
    const t = types(proactiveContext());
    expect(t).toContain('inactivity');
    expect(t).not.toContain('undertrained_groups');
  });

  it('a normal gap for 3 days a week is not a break', () => {
    seed({ logs: [{ ex: 'Leg Press', back: 4 }] });
    expect(types(proactiveContext())).not.toContain('inactivity');
    expect(inactivityMinDays(3)).toBe(6);
    expect(inactivityMinDays(5)).toBe(5);
  });

  it('Home gets one alert at most, never the streak', () => {
    seed({ protein: 50, energy: 1, logs: [0, 1, 2, 3, 4, 5].map((back) => ({ ex: 'Leg Press', back })) });
    expect(types(proactiveContext())).toContain('training_streak');
    const home = types(proactiveContext(), true);
    expect(home.length).toBeLessThanOrEqual(1);
    expect(home).not.toContain('training_streak');
  });

  it('flag OFF: the historical empty context, nothing fires', () => {
    seed({ protein: 50, energy: 1, logs: [{ ex: 'Leg Press', back: 7 }] });
    localStorage.setItem('_devFlags', JSON.stringify({ proactive_connected_v1: false }));
    expect(proactiveContext()).toEqual({});
  });
});

describe('logged classes are training too (audit 12-22)', () => {
  const zumba = (back: number, ts = at(back)) => ({ date: iso(back), type: 'zumba' as const, minutes: 60, kcal: 400, ts });
  const mode = (trainingType: 'gym' | 'aerobic' | 'both') => useOnboardingStore.setState({ data: { ...useOnboardingStore.getState().data, trainingType } });
  beforeEach(() => { localStorage.removeItem('_devFlags'); useAerobicStore.setState({ sessions: [] }); mode('gym'); });
  afterEach(() => { useAerobicStore.setState({ sessions: [] }); mode('gym'); });

  it('a class yesterday ends the "you have not trained" alert', () => {
    seed({ logs: [{ ex: 'Leg Press', back: 14 }] });
    mode('both');
    expect(types(proactiveContext())).toContain('inactivity');
    useAerobicStore.setState({ sessions: [zumba(1)] });
    expect(types(proactiveContext())).not.toContain('inactivity');
    // ...while the lifting groups are still reported as untrained.
    expect(types(proactiveContext())).toContain('undertrained_groups');
  });

  it('a class counts on its own day, not on the day it was typed in', () => {
    seed({ logs: [{ ex: 'Leg Press', back: 20 }] });
    mode('both');
    useAerobicStore.setState({ sessions: [zumba(12, at(0))] });
    expect(types(proactiveContext())).toContain('inactivity');
  });

  it('classes only: no lifting group is called untrained', () => {
    seed({ logs: [{ ex: 'Leg Press', back: 14 }] });
    mode('aerobic');
    useAerobicStore.setState({ sessions: [zumba(1)] });
    expect(types(proactiveContext())).toEqual([]);
  });
});
