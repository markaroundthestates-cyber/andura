// A set deleted on one phone stays deleted when a device closed for months opens again
// (sync audit 12-23: its mark expired after 90 days), and the marks do not pile up.
import { describe, it, expect, beforeEach } from 'vitest';
import { applyTombstoneFilter, getTombstones, liveTombstones, markTombstones, DELETED_SET_KEY } from '../tombstones.js';

const NOW = Date.parse('2026-12-23T07:00:00Z');
const DAY = 86_400_000;
const SET = NOW - 200 * DAY;
beforeEach(() => localStorage.clear());

describe('deletion marks', () => {
  it('a deleted set stays out after 95 days, and after a year', () => {
    for (const days of [95, 365]) {
      markTombstones([SET], DELETED_SET_KEY, { now: Date.now() - days * DAY });
      expect(applyTombstoneFilter([{ ts: SET, w: 140 }, { ts: SET + 1, w: 85 }])).toEqual([{ ts: SET + 1, w: 85 }]);
    }
  });
  it('the marks of a deleted session leave after 90 days (the history lists it for good)', () => {
    const map = { 1: { deletedAt: NOW - 95 * DAY, key: 'logs' }, 2: { deletedAt: NOW - 85 * DAY, key: 'logs' }, 3: { deletedAt: NOW - 95 * DAY, key: DELETED_SET_KEY } };
    expect(Object.keys(liveTombstones(map, NOW))).toEqual(['2', '3']);
  });
  it('at most 500 deleted sets are remembered, the newest, the same on every device', () => {
    const ids = Array.from({ length: 620 }, (_, i) => i + 1);
    const map = Object.fromEntries(ids.map((i) => [i, { deletedAt: NOW + i, key: DELETED_SET_KEY }]));
    const live = liveTombstones(map, NOW);
    expect(Object.keys(live)).toHaveLength(500);
    expect(live[121]).toBeDefined();
    expect(live[120]).toBeUndefined();
    expect(liveTombstones(Object.fromEntries(Object.entries(map).reverse()), NOW)).toEqual(live);
    expect(getTombstones()).toEqual({});
  });
});
