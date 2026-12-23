// dp_core_closes_day_v1 (plan check 2026-12-23): a crunch sat between the leg press and the leg curl.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { coreLast as closeWithCore } from '../../src/engine/schedule/bigMuscleIsoOrder.js';
import { firstWeek, groupOf } from './plan-check/person.js';

const ex = (...names) => names.map((name) => ({ name, sets: 2 }));
const coreLast = (list) => closeWithCore(list, (e) => e.name);
const names = (list) => list.map((e) => e.name);

afterEach(() => { vi.useRealTimers(); localStorage.clear(); });

describe('the ab work closes the day', () => {
  // Leg day of a synthetic advanced lifter.
  const LEGS = ex('45-Degree Leg Press', 'Glute Drive Machine', 'Cable Crunch Kneeling', 'Seated Leg Curl',
    'Leg Press Calf Raise', 'Standing Calf Raise Machine');

  it('the crunch goes after the calves; same exercises and sets', () => {
    const out = coreLast(LEGS);
    expect(names(out)).toEqual(['45-Degree Leg Press', 'Glute Drive Machine', 'Seated Leg Curl',
      'Leg Press Calf Raise', 'Standing Calf Raise Machine', 'Cable Crunch Kneeling']);
    expect(out.every((e) => e.sets === 2)).toBe(true);
    expect(coreLast(out)).toBe(out);
  });

  it('grip work may follow the abs; a day without abs is untouched', () => {
    const grip = ex('Lat Pulldown', 'Cable Crunch Kneeling', 'Cable Wrist Curl');
    expect(coreLast(grip)).toBe(grip);
    const push = ex('Flat Chest Press Machine', 'DB Lateral Raise');
    expect(coreLast(push)).toBe(push);
  });

  it.each([['dumbbells only', { equipmentProfile: ['dumbbell'] }], ['full gym, lower back pain', { injury: 'lombar' }]])('composed week, %s: abs last, the same lifts and sets', async (_name, data) => {
    const p = { days: 4, sex: 'm', data: { age: 45, ...data } };
    // Nothing is logged between these days, so without this every day would count as his first.
    const week = { dp_week_from_first_session_v1: false };
    const off = await firstWeek(p, { ...week, dp_core_closes_day_v1: false });
    const on = await firstWeek(p, week);
    const early = (days) => days.filter((w) => {
      const g = w.exercises.map(groupOf);
      return g.includes('core') && g.slice(g.indexOf('core')).some((x) => x !== 'core' && x !== 'antebrate');
    }).length;
    expect(early(off)).toBeGreaterThan(0);
    expect(early(on)).toBe(0);
    const lifts = (week) => week.map((w) => w.exercises.map((e) => `${e.engineName} ${e.sets}`).sort());
    expect(lifts(on)).toEqual(lifts(off));
  }, 30000);
});
