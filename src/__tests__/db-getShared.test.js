// DB.getShared (perf 2026-12-18) — a parsed value reused while the stored string is
// unchanged; any write re-parses. Used only by read-only hot readers of `logs`.
import { describe, it, expect, beforeEach } from 'vitest';
import { DB } from '../db.js';

describe('DB.getShared', () => {
  beforeEach(() => localStorage.clear());

  it('missing / empty key → null, like get', () => {
    expect(DB.getShared('logs')).toBeNull();
    localStorage.setItem('logs', '');
    expect(DB.getShared('logs')).toBeNull();
  });

  it('unchanged string → the same parsed value', () => {
    DB.set('logs', [{ ex: 'Lat Pulldown', w: 52, reps: 8, ts: 1 }]);
    const a = DB.getShared('logs');
    expect(a).toEqual([{ ex: 'Lat Pulldown', w: 52, reps: 8, ts: 1 }]);
    expect(DB.getShared('logs')).toBe(a);
  });

  it('a write re-parses (never a stale log)', () => {
    DB.set('logs', [{ ex: 'Lat Pulldown', w: 52, reps: 8, ts: 1 }]);
    const a = DB.getShared('logs');
    DB.set('logs', [{ ex: 'Lat Pulldown', w: 55, reps: 8, ts: 2 }]);
    const b = DB.getShared('logs');
    expect(b).not.toBe(a);
    expect(b[0].w).toBe(55);
    localStorage.setItem('logs', JSON.stringify([{ ex: 'Row', w: 60, ts: 3 }]));
    expect(DB.getShared('logs')[0].ex).toBe('Row');
  });

  it('invalid JSON → null', () => {
    localStorage.setItem('logs', '{oops');
    expect(DB.getShared('logs')).toBeNull();
  });
});
