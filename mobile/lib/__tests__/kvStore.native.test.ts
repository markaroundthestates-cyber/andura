// Tier-0 KV store on op-sqlite (src/storage/mmkv.native.js): a value equal to the one
// already committed is not written again (Web Storage semantics: setItem returns early
// on an unchanged value). A boot pull rewrote ~1.2 MB of unchanged keys on the A13.

type Store = {
  set: (k: string, v: string) => void;
  getString: (k: string) => string | undefined;
  delete: (k: string) => void;
};
type SqliteMock = {
  open: (o: { name: string }) => { execute: (sql: string, p?: unknown[]) => { rows: Array<{ id: string; doc: string }> } };
};

function load(): { storage: Store; inserts: () => number; table: () => Record<string, string> } {
  let inserts = 0;
  let storage: Store | null = null;
  let sqlite: SqliteMock | null = null;
  jest.isolateModules(() => {
    sqlite = require('@op-engineering/op-sqlite') as SqliteMock;
    const realOpen = sqlite.open;
    jest.spyOn(sqlite, 'open').mockImplementation((opts) => {
      const db = realOpen(opts);
      const exec = db.execute;
      db.execute = (sql, params) => {
        if (/^INSERT/i.test(sql)) inserts++;
        return exec(sql, params);
      };
      return db;
    });
    storage = (require('../../../src/storage/mmkv.native.js') as { storage: Store }).storage;
  });
  const table = (): Record<string, string> => {
    const { rows } = sqlite!.open({ name: 'andura_tier0_kv.db' }).execute('SELECT id, doc FROM kv');
    return Object.fromEntries(rows.map((r) => [r.id, r.doc]));
  };
  return { storage: storage!, inserts: () => inserts, table };
}

afterEach(() => jest.restoreAllMocks());

it('commits a new value once and skips an identical rewrite', () => {
  const { storage, inserts, table } = load();
  const logs = JSON.stringify([{ ex: 'Leg Press', w: 100, ts: 1 }]);
  storage.set('logs', logs);
  expect(inserts()).toBe(1);
  storage.set('logs', logs);
  storage.set('logs', String(logs)); // equal content, another string
  expect(inserts()).toBe(1);
  expect(storage.getString('logs')).toBe(logs);
  expect(table()).toEqual({ logs });
});

it('a changed value, a change back and a re-set after delete are all committed', () => {
  const { storage, inserts, table } = load();
  storage.set('k', 'a');
  storage.set('k', 'b');
  storage.set('k', 'a');
  expect(inserts()).toBe(3);
  expect(table()).toEqual({ k: 'a' });
  storage.delete('k');
  storage.set('k', 'a');
  expect(inserts()).toBe(4);
  expect(storage.getString('k')).toBe('a');
  expect(table()).toEqual({ k: 'a' });
});
