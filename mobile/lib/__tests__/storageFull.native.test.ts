// A full phone: SQLite refuses the write ("database or disk is full"). The shared code
// recovers from a Web Storage quota error by its name, so the native store has to raise
// the same one: an unnamed error escaped logSet and the Save tap (a crash in release).

export {};

const FULL = '[op-sqlite] statement execution error: database or disk is full';
const state = { error: null as string | null };

function load(): typeof import('../../../src/react/stores/workoutStore') & { DB: { set: (k: string, v: unknown) => { ok: boolean; error?: string } | undefined; get: (k: string) => unknown } } {
  jest.resetModules();
  jest.doMock('@op-engineering/op-sqlite', () => ({
    open: () => ({
      execute: (sql: string) => {
        if (state.error && /^INSERT/i.test(sql)) throw new Error(state.error);
        return { rows: [] };
      },
      close: () => undefined,
    }),
  }));
  delete (globalThis as { localStorage?: unknown }).localStorage;
  require('../nativePolyfills');
  return { ...require('../../../src/react/stores/workoutStore'), DB: require('../../../src/db.js').DB };
}

beforeEach(() => { state.error = null; });

it('logging and saving a session go on in memory', () => {
  const { useWorkoutStore, DB } = load();
  const st = useWorkoutStore.getState();
  st.startSession(Date.now());
  DB.set('muted', false);
  state.error = FULL;
  expect(() => st.logSet(0, { kg: 60, reps: 8, rating: 'potrivit' })).not.toThrow();
  expect(() => st.finishSession({ title: 'x', meta: '', ts: Date.now() })).not.toThrow();
  expect(useWorkoutStore.getState().sessionsHistory).toHaveLength(1);
  expect(() => DB.set('muted', true)).not.toThrow();
  expect(DB.get('muted')).toBe(false); // what the disk still holds
});

it('any other storage error is not mistaken for a full disk', () => {
  const { useWorkoutStore } = load();
  state.error = '[op-sqlite] statement execution error: disk I/O error';
  expect(() => useWorkoutStore.getState().startSession(1)).toThrow('disk I/O error');
});
