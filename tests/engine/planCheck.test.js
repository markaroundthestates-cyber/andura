// PLAN CHECK (2026-12-23) - whole first weeks of a few synthetic people, composed the way the app
// does it with the shipped flags, against the product rules that hold for everybody. The wide grid
// (302 people, 6 weeks) found the cases; this is the part that is fast and has no exceptions.
import { afterAll, describe, expect, it, vi } from 'vitest';
import { firstWeek, groupOf, weekSets } from './plan-check/person.js';
import { getExerciseMetadata } from '../../src/engine/exerciseLibrary.js';
import { canDoExercise } from '../../src/react/lib/substitution';
import { getTodayWorkout } from '../../src/react/lib/engineWrappers';
import { invalidatePlanCache } from '../../src/react/lib/planCache';

const PEOPLE = {
  'beginner woman, 3 days': { days: 3, sex: 'f', data: { experience: 'incepator', age: 25 } },
  'beginner, 4 days, chest focus': { days: 4, sex: 'm', data: { experience: 'incepator', age: 25, focusPreset: 'chest' } },
  'intermediate man, 4 days': { days: 4, sex: 'm' },
  'intermediate woman, 5 days, lower focus, fat loss': { days: 5, sex: 'f', data: { goal: 'slabire', focusPreset: 'lower' } },
  'advanced man, 5 days, v-taper': { days: 5, sex: 'm', data: { experience: 'avansat', focusPreset: 'v-taper' } },
  'advanced man, strength, 4 days': { days: 4, sex: 'm', data: { experience: 'avansat', goal: 'forta', age: 45 } },
  'woman of 65, maintenance, 3 days': { days: 3, sex: 'f', data: { age: 65, goal: 'mentenanta' } },
  'dumbbells, no shoulder press, 5 days': { days: 5, sex: 'f', data: { age: 45, equipmentProfile: ['dumbbell'], refusedPatterns: ['overhead-press'] }, only: ['dumbbell', 'bodyweight'] },
  'no equipment, lower back pain, 3 days': { days: 3, sex: 'm', data: { age: 45, equipmentProfile: ['bodyweight'], injury: 'lombar' }, only: ['bodyweight'] },
  'beginner without equipment, 4 days': { days: 4, sex: 'm', data: { experience: 'incepator', equipmentProfile: ['bodyweight'] }, only: ['bodyweight'], hard: /^(push-up|diamond|decline|pike)/i },
  'woman of 65 without equipment, 3 days': { days: 3, sex: 'f', data: { experience: 'incepator', age: 65, equipmentProfile: ['bodyweight'] }, only: ['bodyweight'], hard: /^(push-up|knee push-up|diamond|decline|pike)/i },
};
// Nobody above who trains without a barbell, a machine or a cable has a bar to hang from.
const BAR = /pull-?up|chin-?up|^dip\b|dip weighted|parallel bars|inverted row (bar|underhand)|hanging|toes-to-bar|hyperextension|glute-ham|nordic/i;
const FLY = /\bfly\b|pec deck|crossover/i;
const MAJORS = ['piept', 'spate', 'umeri', 'picioare-quads'];
const brief = (w) => JSON.stringify(w.exercises.map((e) => [e.engineName, e.sets, e.targetReps, e.targetKg]));

afterAll(() => { vi.useRealTimers(); localStorage.clear(); });

describe('plan check: the first week', () => {
  it.each(Object.entries(PEOPLE))('%s', async (_name, p) => {
    const week = await firstWeek(p);
    expect(week.length).toBeGreaterThanOrEqual(2);
    const wrong = [];
    for (const w of week) {
      const say = (what) => wrong.push(`${w.sessionType}: ${what} | ${w.exercises.map((e) => e.engineName).join(', ')}`);
      const g = w.exercises.map(groupOf);
      const at = (test) => w.exercises.flatMap((e, i) => (test(e, i) ? [i] : []));
      if (w.exercises.length < 3) say('fewer than 3 lifts');
      if (new Set(w.exercises.map((e) => e.engineName)).size !== w.exercises.length) say('the same lift twice');
      for (const e of w.exercises) {
        const m = getExerciseMetadata(e.engineName);
        if (!canDoExercise(e.engineName)) say(`${e.engineName} is refused or painful`);
        if (p.only && !p.only.includes(m.equipment_type)) say(`${e.engineName} needs ${m.equipment_type}`);
        if (p.only && BAR.test(e.engineName)) say(`${e.engineName} needs a bar`);
        if (p.hard?.test(e.engineName)) say(`${e.engineName} is too hard to start with`);
        if (!(e.targetReps > 0 || e.targetSec > 0)) say(`${e.engineName} has no reps or seconds`);
        if (e.targetReps > 0 && !e.isBodyweight && !(e.targetKg > 0)) say(`${e.engineName} has no load`);
        if (e.sets < 2 || e.sets > 5) say(`${e.engineName} ${e.sets} sets`);
      }
      const core = g.indexOf('core');
      if (core >= 0 && g.slice(core).some((x) => x !== 'core' && x !== 'antebrate')) say('ab work is not last');
      const fly = at((e, i) => g[i] === 'piept' && FLY.test(e.engineName));
      const press = at((e, i) => g[i] === 'piept' && !FLY.test(e.engineName));
      if (fly.length && press.some((i) => i > fly[0])) say('a fly ahead of a chest press');
    }
    expect(wrong).toEqual([]);
    if (!p.only) expect(MAJORS.filter((g) => !(weekSets(week)[g] > 0))).toEqual([]);

    // The last day once more: the same plan.
    invalidatePlanCache();
    expect(brief(await getTodayWorkout({}))).toBe(brief(week.at(-1)));
  }, 30000);
});

// A focus must show: its groups get at least two sets a week more than the same person has without one,
// and no big group pays for it with everything it had.
const LEGS = ['picioare-quads', 'picioare-hamstrings', 'fese'];
const FOCUS = { chest: ['piept'], shoulders: ['umeri'], back: ['spate'], arms: ['biceps', 'triceps'], 'v-taper': ['spate', 'umeri'],
  upper: ['piept', 'spate', 'umeri'], lower: LEGS };
describe('plan check: a focus shows in the week', () => {
  it.each([
    ['beginner woman, 4 days', { days: 4, sex: 'f', data: { experience: 'incepator', age: 25 } }],
    ['intermediate man, 4 days', { days: 4, sex: 'm', data: {} }],
  ])('%s', async (_name, p) => {
    const sets = async (focusPreset) => weekSets(await firstWeek({ ...p, data: { ...p.data, focusPreset } }));
    const sum = (week, groups) => groups.reduce((n, g) => n + (week[g] ?? 0), 0);
    const plain = await sets('balanced');
    const wrong = [];
    for (const [focus, groups] of Object.entries(FOCUS)) {
      const week = await sets(focus);
      const more = sum(week, groups) - sum(plain, groups);
      if (more < 2) wrong.push(`${focus}: ${more} sets more`);
      for (const g of [...MAJORS, 'biceps', 'triceps']) if (!(week[g] > 0)) wrong.push(`${focus}: ${g} has no set`);
    }
    expect(wrong).toEqual([]);
  }, 60000);
});
