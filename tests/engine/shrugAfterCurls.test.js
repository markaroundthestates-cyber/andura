// dp_shrug_after_curls_v1 (founder 2026-12-23): the shrug tired the grip between two curls.
import { afterEach, expect, it, vi } from 'vitest';
import { composeOn, groupOf, seed } from './plan-check/person.js';

afterEach(() => { vi.useRealTimers(); localStorage.clear(); });

it('pull day of an advanced lifter with dumbbells: the shrug follows the last curl, the same lifts and sets', async () => {
  const p = { days: 5, sex: 'm', data: { experience: 'avansat', equipmentProfile: ['dumbbell'] } };
  const pullDay = async (flags) => {
    await seed(p, { dp_week_from_first_session_v1: false, ...flags });
    for (const d of [0, 1, 2, 4, 5]) {
      const plan = await composeOn(d);
      if (plan?.exercises.some((e) => /shrug/i.test(e.engineName))) return plan.exercises;
    }
    return [];
  };
  const curlsAfterShrug = (list) => list.slice(list.findIndex((e) => /shrug/i.test(e.engineName))).filter((e) => groupOf(e) === 'biceps').length;
  const off = await pullDay({ dp_shrug_after_curls_v1: false });
  const on = await pullDay({});
  expect(curlsAfterShrug(off)).toBe(1);
  expect(curlsAfterShrug(on)).toBe(0);
  const lifts = (list) => list.map((e) => `${e.engineName} ${e.sets}`).sort();
  expect(on.length).toBeGreaterThan(0);
  expect(lifts(on)).toEqual(lifts(off));
}, 30000);
