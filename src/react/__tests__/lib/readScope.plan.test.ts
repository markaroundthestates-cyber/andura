// Storage read scopes on the plan path (perf 2026-12-19). The plan and the Coach screen
// aggregate must be identical with and without DB.readScope / DB.readItem, and no code
// may write storage DIRECTLY while a scope is open (a direct write would be invisible to
// later reads of that key in the same scope; DB.set refreshes the scope).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { DB } from '../../../db.js';
import { persistSessionLogs } from '../../stores/workoutStore.logic';
import type { LastSessionSummary } from '../../stores/workoutStore.types';
import { composePlannedWorkoutToday } from '../../lib/scheduleAdapterAggregate';
import { getCoachToday } from '../../lib/coachDirectorAggregate';
import { invalidatePlanCache } from '../../lib/planCache';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { useWorkoutStore } from '../../stores/workoutStore';

const TODAY = new Date(2026, 10, 18, 8, 0); // a Wednesday
const DAY = 86_400_000;

type Db = { readScope?: (<T>(fn: () => T) => T) | undefined; readItem?: ((k: string) => string | null) | undefined; set: (k: string, v: unknown) => unknown };

function session(names: string[], ts: number, week: number): LastSessionSummary {
  return {
    title: 'x', meta: 'x', ts, energyEmoji: 'green', energy: 'green',
    exercises: names.map((engineName, i) => {
      const kg = 20 + 5 * i + week * 2.5;
      const sets = [0, 1, 2].map((s) => ({ kg, reps: 8 + ((week + s) % 3), rating: (['usor', 'potrivit', 'greu'] as const)[(i + s + week) % 3], timestamp: ts + (i * 3 + s) * 120_000 }));
      return { exerciseId: engineName.toLowerCase().replace(/[^a-z0-9]+/g, '-'), exerciseName: engineName, engineName, sets, totalVolume: kg * 27, peakOneRM: kg * 1.25 };
    }),
  } as unknown as LastSessionSummary;
}

async function seedHistory(): Promise<void> {
  // The exercises the engine itself plans for each weekday, trained for five weeks.
  const byDay: string[][] = [];
  for (let d = 0; d < 7; d++) {
    const date = new Date(TODAY.getTime() - ((TODAY.getDay() + 6) % 7) * DAY + d * DAY);
    const plan = await composePlannedWorkoutToday(date);
    byDay.push((plan?.exercises ?? []).map((e) => e.engineName ?? e.name));
  }
  const history: LastSessionSummary[] = [];
  for (let week = 5; week >= 1; week--) {
    for (let d = 0; d < 7; d++) {
      if (byDay[d]!.length === 0) continue;
      const ts = TODAY.getTime() - week * 7 * DAY + (d - 2) * DAY + 10 * 3_600_000;
      if (ts >= TODAY.getTime()) continue;
      const s = session(byDay[d]!, ts, 5 - week);
      persistSessionLogs(s, ts);
      history.push(s);
    }
  }
  useWorkoutStore.setState({ sessionsHistory: history });
}

function snapshot(): Record<string, string> {
  const o: Record<string, string> = {};
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i)!; o[k] = localStorage.getItem(k)!; }
  return o;
}

function restore(s: Record<string, string>): void {
  localStorage.clear();
  for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v);
}

async function surfaces(): Promise<unknown> {
  invalidatePlanCache();
  const today = await composePlannedWorkoutToday(new Date());
  const alt = await composePlannedWorkoutToday(new Date(), { differentMuscle: true });
  invalidatePlanCache();
  const coach = await getCoachToday();
  return { today, alt, coach, storage: snapshot() };
}

describe('read scopes on the plan path', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(TODAY);
    useOnboardingStore.setState({
      data: { age: 34, sex: 'm', goal: 'masa', frequency: '4', experience: 'intermediar', weight: 82, height: 180 },
      completed: true,
      completedAt: TODAY.getTime() - 60 * DAY,
    } as never);
    useWorkoutStore.setState({ exIdx: 0, setIdx: 0, phase: 'idle', history: {}, sessionStart: null, lastRating: null, lastSession: null, sessionsHistory: [] } as never);
  });
  afterEach(() => vi.useRealTimers());

  it('identical plan + coach output and storage with and without scopes', { timeout: 60_000 }, async () => {
    await seedHistory();
    expect((DB.get('logs') as unknown[]).length).toBeGreaterThan(100);
    const seeded = snapshot();
    const scoped = await surfaces();

    restore(seeded);
    const db = DB as unknown as Db;
    const { readScope, readItem } = db;
    db.readScope = undefined;
    db.readItem = undefined;
    let plain: unknown;
    try { plain = await surfaces(); } finally { db.readScope = readScope; db.readItem = readItem; }
    expect((scoped as { today: { exercises: unknown[] } | null }).today?.exercises.length).toBeGreaterThan(3);
    expect(scoped).toEqual(plain);
  });

  it('no direct storage write happens inside a read scope', { timeout: 60_000 }, async () => {
    await seedHistory();
    const db = DB as unknown as Db;
    const origScope = db.readScope!;
    const origSet = db.set;
    let depth = 0;
    let viaDb = 0;
    const direct: string[] = [];
    const proto = Storage.prototype;
    const { setItem, removeItem, clear } = proto;
    db.readScope = <T,>(fn: () => T): T => origScope(() => { depth++; try { return fn(); } finally { depth--; } });
    db.set = (k: string, v: unknown) => { viaDb++; try { return origSet(k, v); } finally { viaDb--; } };
    proto.setItem = function (this: Storage, k: string, v: string) {
      if (depth > 0 && viaDb === 0) direct.push(`set ${k}`);
      return setItem.call(this, k, v);
    };
    proto.removeItem = function (this: Storage, k: string) {
      if (depth > 0) direct.push(`remove ${k}`);
      return removeItem.call(this, k);
    };
    proto.clear = function (this: Storage) {
      if (depth > 0) direct.push('clear');
      return clear.call(this);
    };
    let writesViaDb = 0;
    const countSet = db.set;
    db.set = (k: string, v: unknown) => { if (depth > 0) writesViaDb++; return countSet(k, v); };
    try {
      await surfaces();
    } finally {
      Object.assign(proto, { setItem, removeItem, clear });
      db.readScope = origScope;
      db.set = origSet;
    }
    expect(direct).toEqual([]);
    // The guard is live: the plan does write through DB.set inside a scope.
    expect(writesViaDb).toBeGreaterThan(0);
  });
});
