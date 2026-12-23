// dp_time_per_day_v1 (founder 2026-12-23, idea 154): every planned day is built for the usual minutes of its
// weekday; a day without a limit and an account without the setting get the plan they always got.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { composeOn, finish, firstWeek, seed, weekSets } from './plan-check/person.js';
import { getWorkoutForDay } from '../../src/react/lib/engineWrappers';
import { pickToday } from '../../src/react/lib/pickedTime';
import { readWhatChanged } from '../../src/react/lib/whatChanged';
import { setLocale } from '../../src/i18n/index.js';
import { useOnboardingStore } from '../../src/react/stores/onboardingStore';
import { useScheduleStore } from '../../src/react/stores/scheduleStore';

import { weeklyMinimums } from '../../src/engine/schedule/weeklyMevFloor.js';

const OFF = { dp_time_per_day_v1: false };
const MAN = { days: 4, sex: 'm' }; // Monday upper, Tuesday lower, Thursday upper, Friday lower
const PEOPLE = {
  'intermediate man, 4 days': MAN,
  'beginner woman, 3 days': { days: 3, sex: 'f', data: { experience: 'incepator', age: 25 } },
  'advanced man, 5 days, v-taper': { days: 5, sex: 'm', data: { experience: 'avansat', focusPreset: 'v-taper' } },
  'woman of 65, maintenance, 3 days': { days: 3, sex: 'f', data: { age: 65, goal: 'mentenanta' } },
};
const usual = (m) => useOnboardingStore.getState().setField('usualMinutes', m);
/** The first week with the setting, logged as planned. */
async function weekWith(p, minutes, days) {
  await seed(p);
  usual(minutes);
  const week = [];
  for (const d of days) {
    const plan = await composeOn(d);
    week.push(plan);
    finish(plan);
    await new Promise((r) => setTimeout(r, 30));
  }
  return week;
}
const text = (x) => JSON.stringify(x);
beforeEach(() => setLocale('ro'));
afterEach(() => { vi.useRealTimers(); localStorage.clear(); });

describe('nothing set', () => {
  it.each(Object.entries(PEOPLE))('%s: the same week, byte for byte', async (_name, p) => {
    const off = text(await firstWeek(p, OFF, { log: true }));
    expect(text(await firstWeek(p, undefined, { log: true }))).toBe(off);
  }, 30000);
});

describe('a time for each day', () => {
  it('each day keeps to its own minutes, planned ahead too', async () => {
    const week = await weekWith(MAN, { mon: 45, tue: 30, thu: 90, fri: 60 }, [0, 1, 3, 4]);
    expect(week.map((w, i) => w.estimatedDuration <= [45, 30, 90, 60][i])).toEqual([true, true, true, true]);
    await seed(MAN);
    const plain = (await getWorkoutForDay(3)).estimatedDuration;
    usual({ thu: 30 });
    expect(plain).toBeGreaterThan(45);
    expect((await getWorkoutForDay(3)).estimatedDuration).toBeLessThanOrEqual(30);
  }, 30000);

  it('a day without a limit is the whole workout, whatever the other days have', async () => {
    const wrong = [];
    for (const [name, p] of Object.entries(PEOPLE)) {
      await seed(p);
      const plain = text(await composeOn(0));
      await seed(p);
      usual({ tue: 30, wed: 30, thu: 45, fri: 30, sat: 45 });
      if (text(await composeOn(0)) !== plain) wrong.push(name);
    }
    expect(wrong).toEqual([]);
  }, 30000);

  it('today\'s pick is stronger: other minutes, or no limit at all', async () => {
    await seed(MAN);
    const plain = text(await composeOn(0));
    usual({ mon: 30 });
    expect((await composeOn(0)).estimatedDuration).toBeLessThanOrEqual(30);
    pickToday(45);
    expect((await composeOn(0)).estimatedDuration).toBeGreaterThan(30);
    pickToday(null);
    expect(text(await composeOn(0))).toBe(plain);
  }, 30000);

  it('a moved day: the minutes stay on the weekday', async () => {
    await seed(MAN);
    usual({ tue: 30 });
    const days = ['training', 'rest', 'training', 'training', 'training', 'rest', 'rest'];
    useScheduleStore.setState({ days });
    await new Promise((r) => setTimeout(r, 50));
    const moved = text(await composeOn(2));
    usual(null);
    expect(text(await composeOn(2))).toBe(moved);
  }, 30000);

  it('a longer day first takes over what the shorter ones after it cannot hold', async () => {
    const minimums = weeklyMinimums();
    const short = async (minutes) => {
      const sets = weekSets(await weekWith(MAN, minutes, [0, 1, 3, 4]));
      return Object.entries(minimums).reduce((n, [g, min]) => (g === 'fese' ? n : n + Math.max(0, min - (sets[g] ?? 0))), 0);
    };
    // The same 240 minutes: Monday and Thursday share the upper body, Tuesday and Friday the legs.
    expect(await short({ mon: 90, tue: 60, thu: 45, fri: 45 })).toBeLessThan(await short({ mon: 60, tue: 60, thu: 60, fri: 60 }));
    await seed(MAN);
    usual({ mon: 90 });
    const alone = weekSets([await composeOn(0)]);
    usual({ mon: 90, thu: 30 });
    const beside = await composeOn(0);
    expect(beside.estimatedDuration).toBeLessThanOrEqual(90);
    const more = Object.entries(weekSets([beside])).filter(([g, n]) => n > (alone[g] ?? 0)).map(([g]) => g);
    expect(more.length).toBeGreaterThan(0);
    expect(more.every((g) => minimums[g] > 0)).toBe(true);
  }, 60000);
});

describe('what changed', () => {
  it('Saturday or any other day changed: nothing new is said about a day without a limit', async () => {
    await weekWith(MAN, null, [0, 1, 3, 4]);
    const say = async () => { const plan = await composeOn(7); return text(readWhatChanged(plan, plan.exercises, { pain: false })); };
    useScheduleStore.setState({ weekStartISO: '2026-09-14' });
    await new Promise((r) => setTimeout(r, 50));
    const before = await say();
    usual({ fri: 30 });
    expect(await say()).toBe(before);
    usual({ mon: 45 });
    expect(await say()).toContain('Antrenament mai scurt');
  }, 30000);
});
