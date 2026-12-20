// The per-user SQLite file on a real SQLite (node:sqlite, one database per file name):
// it follows the signed-in account in the same run, and a logout empties A's own file.
import { DatabaseSync } from 'node:sqlite';

const mockFiles = new Map<string, DatabaseSync>();
jest.mock('@op-engineering/op-sqlite', () => ({
  open: ({ name }: { name: string }) => {
    if (!mockFiles.has(name)) mockFiles.set(name, new (jest.requireActual('node:sqlite').DatabaseSync)(':memory:'));
    const db = mockFiles.get(name)!;
    const run = (sql: string, params: unknown[] = []) => {
      const stmt = db.prepare(sql);
      if (/^\s*(SELECT|PRAGMA)/i.test(sql)) return { rows: stmt.all(...(params as never[])) };
      stmt.run(...(params as never[]));
      return { rows: [] };
    };
    return { executeSync: run, execute: run, close: () => {} };
  },
}));
const mockKv = new Map<string, string>([['device-id', 'dev-iso']]);
jest.mock('../../../src/storage/kv', () => ({ kv: { getItem: (k: string) => mockKv.get(k) ?? null } }));
let mockUid: string | null = null;
jest.mock('../../../src/auth.js', () => ({ getAuthState: () => (mockUid ? { uid: mockUid } : null) }));

import { getNamespace, tier1Add, tier1All, closeDb, wipeUserDB } from '../../../src/storage/db.native.js';


it('an account signing in during the same run gets its own file', async () => {
  expect(getNamespace()).toBe('anonymous_dev_iso');
  await tier1Add('logs_tier1', { id: 'anon' });
  mockUid = 'uidB';
  expect(await tier1All('logs_tier1')).toEqual([]);
  await tier1Add('logs_tier1', { id: 'b' });
  mockUid = 'uidC';
  expect(await tier1All('logs_tier1')).toEqual([]);
});

it('a logout after a restart empties the file of the account that left', async () => {
  mockUid = 'uidA';
  await tier1Add('logs_tier1', { id: 'a' });
  await closeDb();
  mockUid = null; // the screen signs out first
  await wipeUserDB('uidA');
  mockUid = 'uidA';
  expect(await tier1All('logs_tier1')).toEqual([]);
});
