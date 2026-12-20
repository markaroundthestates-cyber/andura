// DB.getShared (perf 2026-12-18) — a parsed value reused while the stored string is
// unchanged; any write re-parses. Used only by read-only hot readers of `logs`.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { DB } from '../db.js';
import { getAdherenceScore } from '../engine/adherence.js';
import { getReadinessScore } from '../engine/readiness.js';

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

// getEngineSignals runs on every logged set: adherence and the ACWR readiness term each
// re-parsed the ~0.25 MB log. They read it through the shared parse and only loop/filter.
describe('read-only log readers on the shared parse (adherence, ACWR readiness)', () => {
  const DAY = 86400000;
  const NOW = 2_000_000_000_000;
  const today = new Date(NOW).toISOString().slice(0, 10);
  const logs = [];
  for (let d = 28; d >= 0; d -= d > 6 ? 7 : 1) {
    for (let s = 0; s < (d > 6 ? 1 : 4); s++) logs.push({ ex: 'Flat DB Press', w: 60, reps: '10', rpe: 7.5, ts: NOW - d * DAY + s * 1000, date: d === 0 ? today : '2000-01-01' });
  }

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('_devFlags', JSON.stringify({ dp_acwr_readiness_v1: true }));
    DB.set('logs', logs);
  });

  const run = () => [getAdherenceScore(NOW), getReadinessScore(4, null, null, null, null, NOW)];

  it('same scores as a fresh parse; the log parsed once; the shared value untouched', () => {
    const shared = DB.getShared;
    DB.getShared = undefined; // the pre-change path (DB.get)
    let fresh;
    try { fresh = run(); } finally { DB.getShared = shared; }
    expect(fresh[1]).toBeLessThan(95); // the spike's ACWR penalty is in play

    const raw = localStorage.getItem('logs');
    const parse = vi.spyOn(JSON, 'parse');
    expect(run()).toEqual(fresh);
    expect(run()).toEqual(fresh);
    expect(parse.mock.calls.filter(([s]) => s === raw)).toHaveLength(1);
    parse.mockRestore();
    expect(DB.getShared('logs')).toEqual(JSON.parse(raw));
  });
});
