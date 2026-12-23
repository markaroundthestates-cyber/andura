// dp_press_after_press_v1 (founder 2026-12-23: "inclinatul e prea greu doar pentru ca vine dupa
// banca") - a press after other pressing is one step lighter until a load was lifted there.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DB } from '../../../db.js';
import { DP } from '../../dp.js';
import { isPress, lightenPressAfterPress } from '../pressAfterPress.js';

const NOW = new Date('2026-12-25T08:00:00').getTime();
const DAY = 86400000;
const FLAT = 'Flat Barbell Bench';
const INCLINE = 'Incline DB Press';
const MACHINE = 'Flat Chest Press Machine';
const rack = { nowMs: NOW, prev: (kg) => kg - 2, next: (kg) => kg + 2 };
/** One session, `ago` days back: [lift, kg, sets] in the order done. */
const day = (ago, lifts) => {
  const ts = NOW - ago * DAY;
  return lifts.flatMap(([ex, w, sets], i) => Array.from({ length: sets }, (_, k) => ({
    ex, w, kg: w, reps: '8', rpe: 7.5, set: k + 1, ts: ts + (i * 10 + k * 3) * 60000, session: ts,
    date: new Date(ts).toISOString().slice(0, 10),
  }))).reverse();
};
const prior = [{ name: FLAT, sets: 3 }];
const run = (result, rows, ex = INCLINE, before = prior) => { lightenPressAfterPress(result, ex, before, rows, rack); return result; };

describe('which lifts are presses', () => {
  it('chest and overhead presses, not flies, raises or triceps work', () => {
    for (const n of [FLAT, INCLINE, 'Machine Shoulder Press', 'Flat Chest Press Machine']) expect(isPress(n)).toBe(true);
    for (const n of ['Pec Deck / Cable Fly', 'DB Lateral Raise', 'Cable Triceps Kickback Rope', 'Lat Pulldown']) expect(isPress(n)).toBe(false);
  });
});

describe('a press after other presses', () => {
  it('never done there: one step lighter, the reps stay', () => {
    expect(run({ kg: 26, repsTarget: 8 }, day(3, [[INCLINE, 26, 3]]))).toMatchObject({ kg: 24, repsTarget: 8 });
  });

  it('26 asked after two sessions at 22 there: one step, 24', () => {
    const rows = [...day(3, [[FLAT, 60, 3], [INCLINE, 22, 3]]), ...day(8, [[FLAT, 60, 4], [INCLINE, 22, 3]])];
    expect(run({ kg: 26, repsTarget: 6 }, rows).kg).toBe(24);
  });

  it('a load lifted there after the same work is not cut again, nor the next step from it', () => {
    const rows = day(3, [[FLAT, 60, 3], [INCLINE, 24, 3]]);
    expect(run({ kg: 24, repsTarget: 8 }, rows)).toEqual({ kg: 24, repsTarget: 8 });
    expect(run({ kg: 26, repsTarget: 8 }, rows)).toEqual({ kg: 26, repsTarget: 8 });
  });

  it('one bad day does not lower what he can do there', () => {
    const rows = [...day(3, [[FLAT, 60, 4], [INCLINE, 20, 4]]), ...day(12, [[FLAT, 60, 4], [INCLINE, 26, 3]])];
    expect(run({ kg: 26, repsTarget: 6 }, rows).kg).toBe(26);
  });

  it('one cut with the older fatigue rule, never two', () => {
    const rows = day(3, [[INCLINE, 26, 3]]);
    expect(run({ kg: 24, repsTarget: 8, preFatigueKgBefore: 26 }, rows)).toMatchObject({ kg: 24, repsTarget: 8 });
    // The older rule had taken two reps: the lighter load replaces them.
    expect(run({ kg: 26, repsTarget: 6, preFatigueRepsBefore: 8 }, rows)).toMatchObject({ kg: 24, repsTarget: 8 });
  });

  it('a stack whose next step is a very big cut: fewer reps, the same load', () => {
    const r = { kg: 20, repsTarget: 10 };
    lightenPressAfterPress(r, INCLINE, prior, day(3, [[INCLINE, 20, 3]]), { ...rack, prev: () => 10 });
    expect(r.kg).toBe(20);
    expect(r.repsTarget).toBeLessThan(10);
  });

  it('first press of the day, a lift never done, a fly: untouched', () => {
    const rows = day(3, [[INCLINE, 26, 3], ['Pec Deck / Cable Fly', 50, 2]]);
    expect(run({ kg: 26, repsTarget: 8 }, rows, INCLINE, [{ name: 'Lat Pulldown', sets: 3 }]).kg).toBe(26);
    expect(run({ kg: 26, repsTarget: 8 }, day(3, [[FLAT, 60, 3]]))).toEqual({ kg: 26, repsTarget: 8 });
    expect(run({ kg: 50, repsTarget: 11 }, rows, 'Pec Deck / Cable Fly').kg).toBe(50);
  });
});

describe('through the recommendation', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW); localStorage.clear(); });
  afterEach(() => vi.useRealTimers());
  const rec = (on, rows, before) => {
    localStorage.clear();
    localStorage.setItem('_devFlags', JSON.stringify({ dp_press_after_press_v1: on }));
    DB.set('logs', rows);
    return DP.getSmartRecommendation(MACHINE, 80, null, NOW, 'normala', before, { sex: 'm' });
  };
  // The flat press always first so far; today it comes after three incline sets.
  const first = [...day(3, [[MACHINE, 80, 3]]), ...day(7, [[MACHINE, 80, 3]]), ...day(10, [[MACHINE, 80, 3]])];
  const incline = [{ name: 'Incline Barbell Bench', sets: 3 }];

  it('the flat press after the incline is one step lighter than fresh, not two', () => {
    const fresh = rec(true, first, []);
    const after = rec(true, first, incline);
    expect([fresh.kg, after.kg]).toEqual([90, 80]);
    expect(after.repsTarget).toBe(fresh.repsTarget);
    expect(rec(false, first, incline).kg).toBe(90); // the older rule alone: the same load
  });

  it('once done after the incline, the rule changes nothing', () => {
    const there = [...day(3, [['Incline Barbell Bench', 50, 3], [MACHINE, 75, 3]]), ...first.map((r) => ({ ...r, ts: r.ts - 4 * DAY, session: r.session - 4 * DAY }))];
    const on = rec(true, there, incline);
    const off = rec(false, there, incline);
    expect([on.kg, on.repsTarget]).toEqual([off.kg, off.repsTarget]);
  });
});
