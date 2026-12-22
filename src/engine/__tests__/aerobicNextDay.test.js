// dp_aerobic_next_day_v1 (founder 2026-12-22) — after an evening class the legs stay lighter for
// the WHOLE next day. The fade used to end around mid-day, so the plan of one day changed.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { DEV_FLAGS_KEY } from '../../util/featureFlags.js';
import { getAerobicRecoveryContribution, mergeAerobicRecovery } from '../muscleRecovery.js';
import { getDailyWorkout } from '../schedule/scheduleAdapter.js';

// Deleting TZ does not bring the machine's zone back on Windows, so it is set by name.
const HOME_TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;
afterEach(() => { process.env.TZ = HOME_TZ; });

const LEGS = ['fese', 'gambe', 'picioare-hamstrings', 'picioare-quads'];
const at = (m, d, h, min = 0) => new Date(2026, m - 1, d, h, min).getTime();
const iso = (m, d) => `2026-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
/** A class logged at that hour of its own day. */
const cls = (type, m, d, h, min = 0) => ({ type, date: iso(m, d), minutes: 50, kcal: 300, ts: at(m, d, h, min) });
const eased = (sessions, now) => Object.keys(getAerobicRecoveryContribution(sessions, now)).sort();
const flagOff = () => localStorage.setItem(DEV_FLAGS_KEY, JSON.stringify({ dp_aerobic_next_day_v1: false }));
const NEXT_DAY = [[0, 0], [7, 30], [12, 0], [18, 5], [23, 59]];

describe('dp_aerobic_next_day_v1', () => {
  beforeEach(() => localStorage.clear());

  for (const type of ['aerobic', 'step', 'zumba', 'spinning', 'alta']) {
    it(`${type} at 19:10: legs + core eased all next day, nothing the day after`, () => {
      const s = [cls(type, 12, 14, 19, 10)];
      for (const [h, m] of NEXT_DAY) expect(eased(s, at(12, 15, h, m))).toEqual(['core', ...LEGS]);
      for (const h of [0, 9, 20]) expect(eased(s, at(12, 16, h))).toEqual([]);
    });
  }

  it('flag off: the same class is over by the next noon (some groups by 7:30)', () => {
    flagOff();
    const s = [cls('aerobic', 12, 14, 19, 10)];
    expect(eased(s, at(12, 15, 6, 30))).toEqual(['core', ...LEGS]);
    expect(eased(s, at(12, 15, 12))).toEqual([]);
  });

  it('a morning or lunch class fades as before (16:00 is the limit)', () => {
    for (const [h, m] of [[8, 0], [13, 0], [15, 59]]) {
      const s = [cls('spinning', 12, 14, h, m)];
      const on = [[14, h + 1], [14, 23], [15, 0], [15, 7], [15, 12]].map(([d, hh]) => eased(s, at(12, d, hh)));
      flagOff();
      expect([[14, h + 1], [14, 23], [15, 0], [15, 7], [15, 12]].map(([d, hh]) => eased(s, at(12, d, hh)))).toEqual(on);
      localStorage.clear();
      expect(eased(s, at(12, 15, 12))).toEqual([]);
    }
    expect(eased([cls('spinning', 12, 14, 16)], at(12, 15, 22))).toEqual(['core', ...LEGS]);
  });

  it("yesterday's class logged today (hour unknown) counts as an evening one; an older one does not", () => {
    const late = { type: 'zumba', date: iso(12, 14), ts: at(12, 15, 9) };
    expect(eased([late], at(12, 15, 20))).toEqual(['core', ...LEGS]);
    expect(eased([late], at(12, 16, 8))).toEqual([]);
    expect(eased([{ ...late, date: iso(12, 13) }], at(12, 15, 9))).toEqual([]);
  });

  it('never more than partial, and a group tired from weights keeps its state', () => {
    const s = [cls('spinning', 12, 14, 18), cls('step', 12, 14, 20)];
    const merged = mergeAerobicRecovery({ 'picioare-quads': 'fatigued', fese: 'recovered' }, s, at(12, 15, 21));
    expect(merged['picioare-quads']).toBe('fatigued');
    expect(merged.fese).toBe('partial');
  });

  // Clocks change in the night of 28-29 March and 24-25 October 2026 (Bucharest), 7-8 March and
  // 31 October-1 November (New York): a 23 h and a 25 h day.
  for (const [zone, m, d, m2, d2, m3, d3] of [
    ['Europe/Bucharest', 3, 28, 3, 29, 3, 30], ['Europe/Bucharest', 3, 29, 3, 30, 3, 31],
    ['Europe/Bucharest', 10, 24, 10, 25, 10, 26], ['Europe/Bucharest', 10, 25, 10, 26, 10, 27],
    ['America/New_York', 3, 7, 3, 8, 3, 9], ['America/New_York', 10, 31, 11, 1, 11, 2],
  ]) {
    it(`${zone} ${iso(m, d)}: the whole next day, not a minute more`, () => {
      process.env.TZ = zone;
      for (const h of [16, 19, 23]) {
        const s = [cls('zumba', m, d, h)];
        for (const [hh, mm] of NEXT_DAY) expect(eased(s, at(m2, d2, hh, mm))).toEqual(['core', ...LEGS]);
        expect(eased(s, at(m3, d3, 0))).toEqual([]);
      }
    });
  }
});

describe('dp_aerobic_next_day_v1 — the plan', () => {
  beforeEach(() => localStorage.clear());
  const state = (aerobicSessions) => ({
    user: { age: 32, goal: 'hipertrofie', persona: 'marius' },
    recentSessions: [], aerobicSessions, weights: {}, profileTier: 'T2', flags: {}, meta: { weeksElapsed: 0 },
  });
  // Wednesday 20 May 2026 (leg day on the default split), class on Tuesday evening.
  const plan = (sessions, d, h) => getDailyWorkout(state(sessions), new Date(2026, 4, d, h));
  const shape = (p) => (p?.exercises ?? []).map((e) => [e.name, e.sets]);
  const evening = [cls('spinning', 5, 19, 19)];

  it('is the same at 8, 14 and 21 and lighter on legs than without the class', async () => {
    const none = await plan([], 20, 14);
    const [a, b, c] = [await plan(evening, 20, 8), await plan(evening, 20, 14), await plan(evening, 20, 21)];
    expect(shape(a).length).toBeGreaterThan(0);
    expect(b.volumeTargets).toEqual(a.volumeTargets);
    expect(c.volumeTargets).toEqual(a.volumeTargets);
    expect(shape(b)).toEqual(shape(a));
    expect(shape(c)).toEqual(shape(a));
    expect(b.volumeTargets.quads).toBeLessThan(none.volumeTargets.quads);
    flagOff();
    expect((await plan(evening, 20, 14)).volumeTargets).toEqual(none.volumeTargets);
  });

  it('two days later, or with no class at all, nothing changes', async () => {
    const withClass = await plan(evening, 21, 9);
    const none = await plan([], 21, 9);
    expect(withClass.volumeTargets).toEqual(none.volumeTargets);
    expect(shape(withClass)).toEqual(shape(none));
    flagOff();
    const off = await plan([], 21, 9);
    expect(off.volumeTargets).toEqual(none.volumeTargets);
    expect(shape(off)).toEqual(shape(none));
  });
});
