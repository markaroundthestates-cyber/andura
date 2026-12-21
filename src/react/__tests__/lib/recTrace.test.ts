// Idea #6: the steps behind a load. OFF = no field and the same plan, byte for byte.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { buildRecTrace } from '../../../engine/recTrace';
import { composePlannedWorkoutToday } from '../../lib/scheduleAdapterAggregate';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { DB } from '../../../db.js';
import { DEV_FLAGS_KEY } from '../../../util/featureFlags.js';

const NOW = new Date(2026, 4, 19, 10);

describe('buildRecTrace', () => {
  const rules = (a: Parameters<typeof buildRecTrace>[0]) => buildRecTrace(a).map((s) => `${s.rule} ${s.kg}x${s.reps}`);

  it('a plain step has one entry', () => {
    const r = { kg: 50, repsTarget: 9, status: 'CONSOLIDATE' };
    expect(rules({ raw: r, base: r, final: r, plan: { kg: 50, reps: 9 } })).toEqual(['start:CONSOLIDATE 50x9']);
  });

  it('names the floor, the low readiness hold, the fatigue cut and the rack in order', () => {
    const raw = { kg: 45, repsTarget: 8, status: 'INCREASE' };
    const base = { kg: 55, repsTarget: 8, status: 'INCREASE' };
    const final = { kg: 48, repsTarget: 10, status: 'CONSOLIDATE', preFatigueKgBefore: 52 };
    expect(rules({ raw, base, final, plan: { kg: 47.5, reps: 10 }, readinessScore: 40 })).toEqual([
      'start:INCREASE 45x8', 'ownCapacity 55x8', 'lowReadiness 52x8', 'preFatigue 48x8', 'repTarget 48x10', 'rack 47.5x10',
    ]);
  });

  it('says other for a change no known rule explains', () => {
    const r = { kg: 50, repsTarget: 8, status: 'MAINTAIN' };
    expect(rules({ raw: r, base: r, final: { ...r, kg: 60 }, plan: { kg: 60, reps: 8 } })).toEqual(['start:MAINTAIN 50x8', 'other 60x8']);
  });
});

describe('dp_rec_trace_v1 on the composed plan', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    useOnboardingStore.setState({
      data: { age: 30, sex: 'm', goal: 'masa', frequency: '4', experience: 'intermediar', weight: 75, height: 175 },
      completed: true, completedAt: NOW.getTime(),
    });
  });
  afterEach(() => { vi.useRealTimers(); });

  it('OFF (default) = no field; ON = the same plan plus a chain that ends on the prescribed load', async () => {
    const first = await composePlannedWorkoutToday(NOW);
    const names = first!.exercises.map((e) => e.engineName!);
    const day = 86_400_000;
    DB.set('logs', names.flatMap((ex, i) => [4, 11, 18].flatMap((d) => [0, 1, 2].map((n) => ({
      ex, w: 20 + i * 5, kg: 20 + i * 5, reps: 8 + n, rpe: [6.5, 7.5, 8.5][(i + n) % 3], set: n + 1,
      ts: NOW.getTime() - d * day + n * 120_000, session: NOW.getTime() - d * day, date: new Date(NOW.getTime() - d * day).toISOString().slice(0, 10),
    })))));
    const before = Object.entries({ ...localStorage });
    const off = await composePlannedWorkoutToday(NOW);
    expect(off!.exercises.some((e) => 'recTrace' in e)).toBe(false);

    const written = JSON.stringify(Object.entries({ ...localStorage }).sort());

    // The engine writes while it reads (plateau counter), so both runs start from the same storage.
    localStorage.clear();
    for (const [k, v] of before) localStorage.setItem(k, v);
    localStorage.setItem(DEV_FLAGS_KEY, JSON.stringify({ dp_rec_trace_v1: true }));
    const on = await composePlannedWorkoutToday(NOW);
    localStorage.removeItem(DEV_FLAGS_KEY);
    expect(JSON.stringify(Object.entries({ ...localStorage }).sort())).toBe(written);
    const traced = on!.exercises.filter((e) => e.recTrace);
    expect(traced.length).toBeGreaterThan(0);
    for (const e of traced) expect(e.recTrace!.at(-1)).toMatchObject({ kg: e.targetKg, reps: e.targetReps });
    const bare = { ...on!, exercises: on!.exercises.map(({ recTrace: _t, ...e }) => e) };
    expect(JSON.stringify(bare)).toBe(JSON.stringify(off));
  });
});
