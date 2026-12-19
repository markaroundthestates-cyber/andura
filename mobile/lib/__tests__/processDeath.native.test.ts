// The process can die between any two writes of the Tier-0 file (force stop, battery,
// the OS killing a frozen app). Every scenario below is run once per write: the disk
// keeps the first N writes, the app is loaded again from that disk and the user goes
// on as he would. Nothing he logged may be lost or counted twice.

export {};

type Row = { id: string; doc: string };
type Modules = {
  useWorkoutStore: typeof import('../../../src/react/stores/workoutStore').useWorkoutStore;
  rescue: () => void;
  DB: { get: <T>(k: string) => T | null };
};

const H = 3_600_000;
const T0 = new Date(2026, 11, 14, 18, 0, 0).getTime();

const disk = { rows: new Map<string, string>(), left: Infinity, writes: 0 };

function openFake(): unknown {
  const write = (fn: () => void): void => {
    disk.writes++;
    if (disk.left <= 0) return; // dead: nothing after this point reaches the disk
    disk.left--;
    fn();
  };
  const execute = (sql: string, p: string[] = []): { rows: Row[] } => {
    if (/^INSERT/i.test(sql)) write(() => disk.rows.set(p[0]!, p[1]!));
    else if (/^DELETE FROM \w+ WHERE/i.test(sql)) write(() => disk.rows.delete(p[0]!));
    else if (/^SELECT id, doc/i.test(sql)) return { rows: [...disk.rows].map(([id, doc]) => ({ id, doc })) };
    return { rows: [] };
  };
  return { execute, close: () => undefined };
}

/** A cold start: fresh modules over whatever is on the disk. */
function boot(left = Infinity): Modules {
  disk.left = left;
  disk.writes = 0;
  jest.resetModules();
  jest.doMock('@op-engineering/op-sqlite', () => ({ open: openFake }));
  delete (globalThis as { localStorage?: unknown }).localStorage;
  require('../nativePolyfills');
  return {
    useWorkoutStore: require('../../../src/react/stores/workoutStore').useWorkoutStore,
    rescue: require('../../../src/react/lib/abandonedSession').rescueAbandonedSession,
    DB: require('../../../src/db.js').DB,
  };
}

const set = (min: number, kg: number) => ({
  kg, reps: 8, rating: 'potrivit' as const, timestamp: T0 + min * 60_000,
  engineName: 'Leg Press', exerciseName: 'Leg Press',
});
const SETS = [set(3, 100), set(6, 100), set(9, 105)];

/** What the rating screen does on Save, from the sets the store holds. */
function finish(m: Modules, now: number): void {
  const st = m.useWorkoutStore.getState();
  const sets = Object.values(st.history).flat().map((s) => ({ ...s, timestamp: s.timestamp! }));
  st.finishSession({
    title: 'Antrenament', meta: '', ts: now, sets: sets.length, durationMin: 10, volumeKg: 0,
    exercises: [{ exerciseId: 'a', exerciseName: 'Leg Press', engineName: 'Leg Press', sets, totalVolume: 0, peakOneRM: 0 }],
  } as never);
  st.incrementStreak(now);
}

function logRows(m: Modules): number[] {
  return (m.DB.get<Array<{ ts: number }>>('logs') ?? []).map((l) => l.ts).sort((a, b) => a - b);
}

beforeEach(() => {
  disk.rows.clear();
  jest.useFakeTimers({ now: T0 + 10 * 60_000, doNotFake: ['queueMicrotask', 'nextTick'] });
});
afterEach(() => jest.useRealTimers());

/** The disk of a session with every set logged, before Save. */
function midSessionDisk(): Map<string, string> {
  const m = boot();
  m.useWorkoutStore.getState().startSession(T0);
  for (const s of SETS) m.useWorkoutStore.getState().logSet(0, s);
  return new Map(disk.rows);
}

it('a kill during Save: the reopened session saved again is counted once', () => {
  const before = midSessionDisk();
  disk.rows = new Map(before);
  finish(boot(), T0 + 10 * 60_000);
  const total = disk.writes;
  expect(total).toBeGreaterThan(2);
  const bad: string[] = [];
  for (let n = 0; n <= total; n++) {
    disk.rows = new Map(before);
    finish(boot(n), T0 + 10 * 60_000);
    const m = boot();
    if (m.useWorkoutStore.getState().sessionStart !== null) finish(m, T0 + 12 * 60_000);
    const sessions = m.useWorkoutStore.getState().sessionsHistory.length;
    const rows = logRows(m);
    if (sessions !== 1 || rows.join() !== SETS.map((s) => s.timestamp).join()) bad.push(`write ${n}/${total}: ${sessions} sessions, ${rows.length} rows`);
  }
  expect(bad).toEqual([]);
});

it('a kill during the rescue of a session left open: saved once', () => {
  const before = midSessionDisk();
  jest.setSystemTime(T0 + 20 * H);
  disk.rows = new Map(before);
  boot().rescue();
  const total = disk.writes;
  const bad: string[] = [];
  for (let n = 0; n <= total; n++) {
    disk.rows = new Map(before);
    boot(n).rescue();
    const m = boot();
    m.rescue();
    const sessions = m.useWorkoutStore.getState().sessionsHistory.length;
    const rows = logRows(m);
    if (sessions !== 1 || rows.join() !== SETS.map((s) => s.timestamp).join()) bad.push(`write ${n}/${total}: ${sessions} sessions, ${rows.length} rows`);
  }
  expect(bad).toEqual([]);
});

it('a kill while logging: every set whose write landed is back, in order', () => {
  boot();
  const run = (m: Modules): void => {
    m.useWorkoutStore.getState().startSession(T0);
    SETS.forEach((s, i) => {
      m.useWorkoutStore.getState().logSet(0, s);
      m.useWorkoutStore.getState().setRestState({ restEndsAt: T0 + i, restInitialSec: 90, pendingAdvance: false, phase: 'rest' });
    });
  };
  run(boot());
  const total = disk.writes;
  for (let n = 1; n <= total; n++) {
    disk.rows = new Map();
    run(boot(n));
    const st = boot().useWorkoutStore.getState();
    expect(st.sessionStart).toBe(T0);
    expect((st.history[0] ?? []).map((s) => s.timestamp)).toEqual(SETS.slice(0, Math.floor(n / 2)).map((s) => s.timestamp));
  }
});
