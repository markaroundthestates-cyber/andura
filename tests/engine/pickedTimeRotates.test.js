// dp_picked_time_rotates_v1 (founder 2026-12-23): picked minutes are kept, what stays out goes first next
// time, and with no minutes picked nothing changes at all.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { composeOn, finish, firstWeek, groupOf, seed } from './plan-check/person.js';
import { daysWithout, fitPickedTime, groupsByTurn } from '../../src/react/lib/pickedTime';
import { getTodayWorkout } from '../../src/react/lib/engineWrappers';
import { invalidatePlanCache } from '../../src/react/lib/planCache';
import { useWorkoutStore } from '../../src/react/stores/workoutStore';

const OFF = { dp_picked_time_rotates_v1: false, dp_time_pick_one_day_v1: false };
const PEOPLE = {
  'intermediate man, 4 days': { days: 4, sex: 'm' },
  'beginner woman, 3 days': { days: 3, sex: 'f', data: { experience: 'incepator', age: 25 } },
  'advanced man, 5 days, v-taper': { days: 5, sex: 'm', data: { experience: 'avansat', focusPreset: 'v-taper' } },
  'advanced man, strength, 4 days': { days: 4, sex: 'm', data: { experience: 'avansat', goal: 'forta', age: 45 } },
  'woman of 65, maintenance, 3 days': { days: 3, sex: 'f', data: { age: 65, goal: 'mentenanta' } },
  'dumbbells, chest focus, 2 days': { days: 2, sex: 'm', data: { equipmentProfile: ['dumbbell'], focusPreset: 'chest' } },
};
const pick = (min) => useWorkoutStore.getState().setSessionTimeBudgetMin(min);
// The week's counts for Progres (weekSets) follow a pick on the day it was made; they are not the plan.
const planOf = ({ weekSets: _counts, ...w }) => JSON.stringify(w);
const countsWithout = (w, day) => Object.entries(w.weekSets).map(([g, perDay]) => [g, { ...perDay, [day]: 0 }]).sort();
afterEach(() => { vi.useRealTimers(); localStorage.clear(); });

describe('no minutes picked: the same plan, byte for byte', () => {
  it.each(Object.entries(PEOPLE))('%s', async (_name, p) => {
    // The trace of the engine and every other field are in the comparison, not only the lifts.
    const off = JSON.stringify(await firstWeek(p, OFF, { log: true }));
    expect(JSON.stringify(await firstWeek(p, undefined, { log: true }))).toBe(off);
  }, 30000);

  it('a limit taken off, one from yesterday and one of a finished session leave nothing behind', async () => {
    const p = PEOPLE['intermediate man, 4 days'];
    await seed(p, OFF);
    const plain = await composeOn(1);
    const ways = {
      'taken off': async () => { vi.setSystemTime(new Date(2026, 8, 8, 17)); pick(30); pick(null); },
      'taken off after the preview': async () => { vi.setSystemTime(new Date(2026, 8, 8, 17)); pick(30); await composeOn(1); pick(null); },
      'from yesterday': async () => { vi.setSystemTime(new Date(2026, 8, 7, 17)); pick(30); },
      'of a dropped session': async () => { vi.setSystemTime(new Date(2026, 8, 8, 17)); pick(30); useWorkoutStore.getState().discardSession(); },
    };
    const wrong = [];
    for (const [name, leave] of Object.entries(ways)) {
      await seed(p);
      await leave();
      const w = await composeOn(1);
      if (planOf(w) !== planOf(plain)) wrong.push(name);
      // Monday was cut to 30 minutes: only Monday's counts may differ.
      expect(countsWithout(w, 0), name).toEqual(countsWithout(plain, 0));
      if (name !== 'from yesterday') expect(w.weekSets, name).toEqual(plain.weekSets);
    }
    expect(wrong).toEqual([]);
  }, 30000);
});

describe('minutes picked', () => {
  it('no lift gets more sets than on the whole day', async () => {
    // Two weeks as planned. In the second one the whole day moves sets from a group that has enough to
    // one short of its week, and the short day was built from the counts before that.
    const people = {
      'beginner woman, 3 days': [{ days: 3, sex: 'f', data: { experience: 'incepator', age: 36, weight: 62 } }, [0, 2, 4]],
    };
    const wrong = [];
    for (const [who, [p, second]] of Object.entries(people)) {
      await firstWeek(p, undefined, { log: true });
      for (const d of second) {
        const full = await composeOn(7 + d);
        const most = new Map(full.exercises.map((e) => [e.engineName, e.sets]));
        for (const min of [30, 45, 60]) {
          pick(min);
          const short = await getTodayWorkout({});
          if (full.estimatedDuration > min) for (const e of short.exercises) {
            if (e.sets > (most.get(e.engineName) ?? 9)) wrong.push(`${who}, day ${d + 1}, ${min} min: ${e.engineName} ${e.sets} > ${most.get(e.engineName)}`);
          }
        }
        pick(null);
        finish(full);
      }
    }
    expect(wrong).toEqual([]);
  }, 60000);

  it.each(Object.entries(PEOPLE).filter((_, i) => i % 2 === 0))('%s: inside 30, 45, 60 and 90', async (_name, p) => {
    const full = await firstWeek(p);
    const wrong = [];
    for (const min of [30, 45, 60, 90]) {
      const off = await firstWeek({ ...p, time: min }, OFF);
      const week = await firstWeek({ ...p, time: min });
      week.forEach((w, i) => {
        const say = (what) => wrong.push(`${min} min, day ${i + 1}: ${what}`);
        if (w.estimatedDuration > min) say(`${w.estimatedDuration} minutes`);
        const plain = new Map(full[i].exercises.map((e) => [e.engineName, e]));
        for (const e of w.exercises) {
          if (e.sets < Math.min(2, plain.get(e.engineName)?.sets ?? 2)) say(`${e.engineName} ${e.sets} sets`);
        }
        // Fewer sets, never more of them on one lift than the whole day has.
        if (full[i].estimatedDuration > min) for (const e of w.exercises) {
          if (e.sets > (plain.get(e.engineName)?.sets ?? 9)) say(`${e.engineName} ${e.sets} sets, ${plain.get(e.engineName).sets} on the whole day`);
        }
        // The whole day fits: nothing changes.
        if (full[i].estimatedDuration <= min && planOf(w) !== planOf(off[i])) say('changed though it fits');
        if (w.leftForNext) for (const g of w.leftForNext) if (w.exercises.some((e) => groupOf(e) === g)) say(`${g} is said to be left out`);
      });
    }
    expect(wrong).toEqual([]);
  }, 60000);

  it('30 minutes all week: no group is left out twice in a row while it could be trained', async () => {
    const week = await firstWeek({ ...PEOPLE['intermediate man, 4 days'], time: 30 }, undefined, { log: true });
    const upper = week.filter((w) => w.sessionType === 'UPPER');
    expect(upper).toHaveLength(2);
    expect(upper[0].leftForNext.length).toBeGreaterThan(0);
    // As many as fit of those left out are in the next upper day, and first in line.
    const back = upper[1].exercises.map(groupOf).filter((g) => upper[0].leftForNext.includes(g));
    expect(back.length).toBe(Math.min(upper[0].leftForNext.length, upper[1].exercises.length));
  }, 30000);
});

describe('next to the other things that change a session', () => {
  it('a second session of the day keeps its own minutes and does not name what the first one trained', async () => {
    await seed(PEOPLE['intermediate man, 4 days']);
    vi.setSystemTime(new Date(2026, 8, 7, 9));
    pick(30);
    const morning = await getTodayWorkout({});
    finish(morning);
    vi.setSystemTime(new Date(2026, 8, 7, 19));
    invalidatePlanCache();
    const free = await getTodayWorkout({});
    pick(30);
    const evening = await getTodayWorkout({});
    expect(evening.exercises.length).toBeGreaterThan(0);
    expect(evening.estimatedDuration).toBeLessThanOrEqual(30);
    expect(free.leftForNext).toBeUndefined();
    const done = morning.exercises.map(groupOf);
    expect((evening.leftForNext ?? []).filter((g) => done.includes(g))).toEqual([]);
  }, 30000);

  it('a friend\'s plan is his, whatever minutes I had picked', async () => {
    await seed(PEOPLE['intermediate man, 4 days']);
    const host = await composeOn(0);
    const livePlan = { host: 'h', hostName: 'H', startedAt: 1, title: 'Upper', sessionType: 'UPPER', exercises: host.exercises.map((e) => ({ engineName: e.engineName, sets: e.sets })) };
    const plain = await getTodayWorkout({ livePlan });
    pick(30);
    const mine = await getTodayWorkout({ livePlan });
    expect(mine).toEqual(plain);
    expect(mine.exercises).toHaveLength(host.exercises.length);
  }, 30000);
});

describe('the pieces', () => {
  const NOW = new Date(2026, 8, 14, 18).getTime();
  const on = (daysAgo, ...names) => names.map((ex) => ({ ex, ts: NOW - daysAgo * 86400000 }));
  it('a leg day is no chance for the arms, what was really logged counts', () => {
    const rows = [...on(7, 'Cable Curl', 'Lat Pulldown'), ...on(4, 'Lat Pulldown'), ...on(3, 'Leg Press')];
    const upper = daysWithout(rows, NOW, ['spate', 'biceps', 'piept']);
    expect([upper('biceps'), upper('spate'), upper('piept')]).toEqual([1, 0, 2]);
    // On full-body days every day was a chance, for the legs too.
    const full = daysWithout(rows, NOW, ['spate', 'biceps', 'picioare-quads', 'gambe']);
    expect([full('biceps'), full('spate'), full('gambe'), full('picioare-quads')]).toEqual([2, 1, 3, 0]);
  });
  it('left out goes first, one focus group always leads, no minimum goes last', () => {
    const o = { minimums: { piept: 8, spate: 10, biceps: 8, triceps: 6 }, done: {}, isFocus: (g) => g === 'triceps', without: (g) => (g === 'biceps' ? 1 : 0) };
    expect(groupsByTurn(['piept', 'spate', 'triceps', 'core', 'biceps'], o)).toEqual(['triceps', 'biceps', 'piept', 'spate', 'core']);
  });
  it('fewer lifts with real sets, never above the planned ones, always at least one', () => {
    const day = [{ name: 'Lat Pulldown', sets: 4 }, { name: 'Flat Chest Press Machine', sets: 4 }, { name: 'Cable Curl', sets: 3 }];
    const fit = (capMin) => fitPickedTime(day, { turn: ['biceps', 'spate', 'piept'], capMin, duration: (xs) => xs.reduce((n, e) => n + e.sets, 0) }).map((e) => `${e.name} ${e.sets}`);
    expect(fit(6)).toEqual(['Lat Pulldown 3', 'Cable Curl 3']);
    expect(fit(7)).toEqual(['Lat Pulldown 4', 'Cable Curl 3']);
    expect(fit(99)).toEqual(['Lat Pulldown 4', 'Flat Chest Press Machine 4', 'Cable Curl 3']);
    expect(fit(1)).toEqual(['Cable Curl 2']);
  });
});
