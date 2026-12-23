// Native durable behavior store (debug log / behavior archive) on a REAL SQLite
// (node:sqlite) standing in for op-sqlite: the same four operations debugLog uses on
// the web Dexie table must work on the APK (they were silently off before).
import { DatabaseSync } from 'node:sqlite';

const mem = new DatabaseSync(':memory:');
const fakeDb = {
  executeSync(sql: string, params: unknown[] = []) {
    const stmt = mem.prepare(sql);
    if (/^\s*(SELECT|PRAGMA)/i.test(sql)) return { rows: stmt.all(...(params as never[])) };
    stmt.run(...(params as never[]));
    return { rows: [] };
  },
};
jest.mock('../../../src/storage/db', () => ({ getDb: () => fakeDb }));

import { putEvent, allEvents, deleteBefore, clearEvents, deleteEvents } from '../../../src/storage/behaviorStore.native.js';

describe('behaviorStore (native)', () => {
  beforeEach(async () => {
    await clearEvents();
  });

  it('puts, replaces by id and reads every row back intact', async () => {
    await putEvent({ id: 'a', t: 100, kind: 'log', data: { kg: 80 } } as never);
    await putEvent({ id: 'b', t: 200, kind: 'rec' } as never);
    await putEvent({ id: 'a', t: 150, kind: 'log', data: { kg: 82.5 } } as never);
    const rows = (await allEvents()).sort((x, y) => x.t - y.t);
    expect(rows).toEqual([
      { id: 'a', t: 150, kind: 'log', data: { kg: 82.5 } },
      { id: 'b', t: 200, kind: 'rec' },
    ]);
  });

  it('prunes strictly below the cutoff (Dexie .below) and clears', async () => {
    await putEvent({ id: 'old', t: 99 } as never);
    await putEvent({ id: 'edge', t: 100 } as never);
    await putEvent({ id: 'new', t: 101 } as never);
    await deleteBefore(100);
    expect((await allEvents()).map((r) => r.id).sort()).toEqual(['edge', 'new']);
    await clearEvents();
    expect(await allEvents()).toEqual([]);
  });

  it('a set taken back removes only its own rows', async () => {
    for (const id of ['a', 'b', 'c']) await putEvent({ id, t: 100 } as never);
    await deleteEvents(['a', 'c']);
    expect((await allEvents()).map((r) => r.id)).toEqual(['b']);
  });
});
