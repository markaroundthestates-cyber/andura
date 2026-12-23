// plan_cache_v1 (founder 2026-10-10: "cache... dar si un mecanism de refresh ca sa nu
// arate date eronate dupa o modificare"). The plan is reused only while NOTHING it
// reads changed; any stored write, a session hint, a new day or 15 min recompose.
import { noteBusy } from '../../../engine/crowdedStations.js';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cachedPlan, invalidatePlanCache, planFingerprint, PLAN_CACHE_TTL_MS } from '../../lib/planCache';
import { setMachineNote } from '../../../engine/dp/machineNotes.js';
import { useWorkoutStore } from '../../stores/workoutStore';
import { composeYield } from '../../../engine/composeSteps.js';
import type { ComposeRun } from '../../../engine/composeSteps.js';

describe('planCache', () => {
  let n = 0;
  const compose = vi.fn(async () => ({ sessionType: 'PUSH', exercises: [{ name: 'Machine Shoulder Press', run: ++n }] }));

  beforeEach(() => {
    n = 0;
    compose.mockClear();
    invalidatePlanCache();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 9, 12, 8, 0));
    localStorage.setItem('logs', JSON.stringify([{ ex: 'Lat Pulldown', w: 52, reps: 8, ts: 1 }]));
  });
  afterEach(() => vi.useRealTimers());

  it('nothing changed → one compose, every caller its own copy', async () => {
    const a = await cachedPlan('today|{}', compose);
    const b = await cachedPlan('today|{}', compose);
    expect(compose).toHaveBeenCalledTimes(1);
    expect(b).toEqual(a);
    a.exercises[0]!.name = 'mutated';
    expect((await cachedPlan('today|{}', compose)).exercises[0]!.name).toBe('Machine Shoulder Press');
  });

  it('the same minutes picked on another day are not the plan of yesterday\'s pick', async () => {
    const pick = (min: number | null): void => useWorkoutStore.getState().setSessionTimeBudgetMin(min);
    vi.setSystemTime(new Date(2026, 9, 11, 20, 0));
    pick(30);
    vi.setSystemTime(new Date(2026, 9, 12, 8, 0));
    const old = await cachedPlan('today|{}', compose);
    pick(null);
    vi.setSystemTime(new Date(2026, 9, 12, 8, 2));
    pick(30);
    expect(await cachedPlan('today|{}', compose)).not.toEqual(old);
    // Picked again today, minutes later: the same plan.
    vi.setSystemTime(new Date(2026, 9, 12, 8, 4));
    pick(30);
    await cachedPlan('today|{}', compose);
    expect(compose).toHaveBeenCalledTimes(2);
    pick(null);
  });

  it('concurrent pages share one compose', async () => {
    await Promise.all([cachedPlan('today|{}', compose), cachedPlan('today|{}', compose), cachedPlan('today|{}', compose)]);
    expect(compose).toHaveBeenCalledTimes(1);
  });

  it('any stored write (a logged set, a synced change) recomposes', async () => {
    await cachedPlan('today|{}', compose);
    localStorage.setItem('logs', JSON.stringify([{ ex: 'Lat Pulldown', w: 52, reps: 9, ts: 1 }]));
    await cachedPlan('today|{}', compose);
    expect(compose).toHaveBeenCalledTimes(2);
  });

  it('a session hint the plan reads (time budget) recomposes', async () => {
    await cachedPlan('today|{}', compose);
    useWorkoutStore.setState({ sessionTimeBudgetMin: 30 });
    await cachedPlan('today|{}', compose);
    expect(compose).toHaveBeenCalledTimes(2);
    useWorkoutStore.setState({ sessionTimeBudgetMin: null });
  });

  it('15 minutes or a new day recompose (recovery moves with the clock)', async () => {
    await cachedPlan('today|{}', compose);
    vi.setSystemTime(new Date(2026, 9, 12, 8, 0) .getTime() + PLAN_CACHE_TTL_MS + 1);
    await cachedPlan('today|{}', compose);
    expect(compose).toHaveBeenCalledTimes(2);
    vi.setSystemTime(new Date(2026, 9, 13, 0, 1));
    await cachedPlan('today|{}', compose);
    expect(compose).toHaveBeenCalledTimes(3);
  });

  it('different requests (another day, "alta grupa") never share an entry', async () => {
    await cachedPlan('today|{}', compose);
    await cachedPlan('today|{"differentMuscleCluster":"legs"}', compose);
    await cachedPlan('day|3', compose);
    expect(compose).toHaveBeenCalledTimes(3);
  });

  it('"Ocupat" pressed mid-workout does not compose the plan again', async () => {
    await cachedPlan('today|{}', compose);
    noteBusy('Bayesian Curl');
    expect(localStorage.getItem('dp-busy-pending')).toContain('pulley');
    await cachedPlan('today|{}', compose);
    expect(compose).toHaveBeenCalledTimes(1);
  });

  it('flag OFF → every read recomposes', async () => {
    localStorage.setItem('_devFlags', JSON.stringify({ plan_cache_v1: false }));
    await cachedPlan('today|{}', compose);
    await cachedPlan('today|{}', compose);
    expect(compose).toHaveBeenCalledTimes(2);
  });

  it('starting a session (live-session fields churn) keeps the plan the preview composed', async () => {
    useWorkoutStore.setState({ sessionsHistory: [] });
    await cachedPlan('today|{}', compose);
    useWorkoutStore.setState({ sessionStart: Date.now(), phase: 'logging', exIdx: 0 });
    await cachedPlan('today|{}', compose);
    expect(compose).toHaveBeenCalledTimes(1);
    useWorkoutStore.setState({ sessionStart: null, phase: 'idle' });
  });

  it('writes no plan reads (debug mirror, auth refresh, sync guard) keep the plan', async () => {
    localStorage.setItem('debug-recent', '{"a":1}');
    localStorage.setItem('firebase-id-token', 't1');
    await cachedPlan('today|{}', compose);
    localStorage.setItem('debug-recent', '{"a":1,"b":2}');
    localStorage.setItem('firebase-id-token', 't2');
    localStorage.setItem('__suppressFirebaseSyncUntil', String(Date.now() + 5000));
    localStorage.removeItem('__suppressFirebaseSyncUntil');
    await cachedPlan('today|{}', compose);
    expect(compose).toHaveBeenCalledTimes(1);
  });

  it('the same stored state listed in another key order (native store after a restart) keeps the plan', async () => {
    localStorage.setItem('wv2-settings-store', '{"state":{"daysPerWeek":4}}');
    localStorage.setItem('readiness', '{"2026-10-12":85}');
    const fp = planFingerprint();
    // Re-inserting moves the keys to the end of the enumeration, values unchanged.
    for (const k of ['logs', 'wv2-settings-store']) {
      const v = localStorage.getItem(k)!;
      localStorage.removeItem(k);
      localStorage.setItem(k, v);
    }
    expect(planFingerprint()).toBe(fp);
    localStorage.setItem('readiness', '{"2026-10-12":60}');
    expect(planFingerprint()).not.toBe(fp);
  });

  it('cold-boot churn (feed launch stamp, unsent receipt, crash rows, engine trace) keeps the plan', async () => {
    await cachedPlan('today|{}', compose);
    localStorage.setItem('andura-desktop-feed-launch-ts', String(Date.now()));
    localStorage.setItem('andura-unsent', '{"k":["logs"]}');
    localStorage.setItem('andura-crash-pending', '[{"ts":1}]');
    localStorage.setItem('andura-engine-signal', '[{"v":1,"t":1}]');
    await cachedPlan('today|{}', compose);
    localStorage.removeItem('andura-unsent');
    await cachedPlan('today|{}', compose);
    expect(compose).toHaveBeenCalledTimes(1);
  });

  it('machine settings written during the workout keep the plan', async () => {
    await cachedPlan('today|{}', compose);
    setMachineNote('Leg Press', 'scaun 4, spatar 2');
    await cachedPlan('today|{}', compose);
    expect(compose).toHaveBeenCalledTimes(1);
  });

  it('a stored key appearing or disappearing recomposes', async () => {
    await cachedPlan('today|{}', compose);
    localStorage.setItem('wv2-calendar-override', '{"2026-10-12":"rest"}');
    await cachedPlan('today|{}', compose);
    localStorage.removeItem('wv2-calendar-override');
    await cachedPlan('today|{}', compose);
    expect(compose).toHaveBeenCalledTimes(3);
  });

  it('a new logged session in history recomposes', async () => {
    useWorkoutStore.setState({ sessionsHistory: [] });
    await cachedPlan('today|{}', compose);
    useWorkoutStore.setState({ sessionsHistory: [{ ts: 1, exercises: [] } as never] });
    await cachedPlan('today|{}', compose);
    expect(compose).toHaveBeenCalledTimes(2);
    useWorkoutStore.setState({ sessionsHistory: [] });
  });

  it('without structuredClone (Hermes) every caller still gets its own copy', async () => {
    const sc = globalThis.structuredClone;
    // @ts-expect-error simulate an engine without structuredClone
    delete globalThis.structuredClone;
    try {
      const a = await cachedPlan('today|{}', compose);
      a.exercises[0]!.name = 'mutated';
      const b = await cachedPlan('today|{}', compose);
      const c = await cachedPlan('today|{}', compose);
      expect(b.exercises[0]!.name).toBe('Machine Shoulder Press');
      b.exercises[0]!.name = 'again';
      expect(c.exercises[0]!.name).toBe('Machine Shoulder Press');
    } finally {
      globalThis.structuredClone = sc;
    }
  });

  it('a failed compose is not kept', async () => {
    const boom = vi.fn().mockRejectedValueOnce(new Error('x')).mockResolvedValue({ ok: 1 });
    await expect(cachedPlan('today|{}', boom)).rejects.toThrow('x');
    expect(await cachedPlan('today|{}', boom)).toEqual({ ok: 1 });
  });
});

describe('planCache — a newer compose supersedes the running one', () => {
  beforeEach(() => {
    invalidatePlanCache();
    localStorage.setItem('logs', JSON.stringify([{ ex: 'Lat Pulldown', w: 52, reps: 8, ts: 1 }]));
  });

  // A compose of `steps` yield points (composeSteps), tagged with what it read.
  const stepped = (tag: string, steps: number, done: string[]) => async (run: ComposeRun) => {
    for (let i = 0; i < steps; i++) {
      await new Promise((r) => setTimeout(r, 0));
      await composeYield(run);
    }
    done.push(tag);
    return { tag };
  };

  it('the stored state moved mid-compose (cloud sync): the old one stops, its callers get the new plan', async () => {
    const done: string[] = [];
    const first = cachedPlan('today|{}', stepped('before-sync', 5, done));
    await new Promise((r) => setTimeout(r, 0));
    localStorage.setItem('logs', JSON.stringify([{ ex: 'Lat Pulldown', w: 52, reps: 9, ts: 1 }]));
    const second = cachedPlan('today|{}', stepped('after-sync', 5, done));
    expect(await first).toEqual({ tag: 'after-sync' });
    expect(await second).toEqual({ tag: 'after-sync' });
    expect(done).toEqual(['after-sync']);
    // The superseded caller got its own copy, not the cache's or the new caller's object.
    expect(await first).not.toBe(await second);
  });

  it('nothing moved: the second caller shares the running compose, none is superseded', async () => {
    const done: string[] = [];
    const first = cachedPlan('today|{}', stepped('one', 3, done));
    const second = cachedPlan('today|{}', stepped('two', 3, done));
    expect(await first).toEqual({ tag: 'one' });
    expect(await second).toEqual({ tag: 'one' });
    expect(done).toEqual(['one']);
  });

  it('a finished compose is never superseded: the next miss just recomposes', async () => {
    const done: string[] = [];
    expect(await cachedPlan('today|{}', stepped('a', 1, done))).toEqual({ tag: 'a' });
    localStorage.setItem('logs', '[]');
    expect(await cachedPlan('today|{}', stepped('b', 1, done))).toEqual({ tag: 'b' });
    expect(done).toEqual(['a', 'b']);
  });
});
