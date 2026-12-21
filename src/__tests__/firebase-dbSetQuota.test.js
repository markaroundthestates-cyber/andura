// Audit 12-21: firebase.js wraps DB.set for stamps + push and dropped its result, so a
// full store failed with no signal (callers such as equipmentLadder read `.ok`), and the
// failed write was still stamped as the newest value.
import { it, expect, afterEach, vi } from 'vitest';
import '../firebase.js';
import { DB } from '../db.js';

afterEach(() => vi.restoreAllMocks());

it('a write the store refused returns its failure through the wrapped DB.set', () => {
  const quota = Object.assign(new Error('full'), { name: 'QuotaExceededError' });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw quota; });
  expect(DB.set('logs', [{ ex: 'New', w: 50, r: 10 }])).toEqual({ ok: false, error: 'quota_exceeded', key: 'logs' });
});

it('a write that lands still reports ok', () => {
  expect(DB.set('logs', [])).toEqual({ ok: true });
});
