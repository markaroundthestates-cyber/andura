// "Ce s-a schimbat fata de data trecuta?": only what matters, and only reasons the engine gave.

import { beforeEach, describe, expect, it } from 'vitest';
import { DP } from '../../../engine/dp.js';
import { DB } from '../../../db.js';
import { whatChanged, readWhatChanged, type WhatChangedInput } from '../../lib/whatChanged';
import { answerProposal } from '../../../engine/liftProposalStorage.js';
import { addMissingEquipmentExercise } from '../../../engine/schedule/scheduleAdapter.js';
import { pinPain } from '../../../engine/dp/painMemory.js';
import { useWorkoutStore } from '../../stores/workoutStore';
import type { LastSessionSummary } from '../../stores/workoutStore';
import type { PlannedExercise, PlannedWorkoutOutput } from '../../lib/engineWrappers.types';
import { setLocale } from '../../../i18n/index.js';

const NOW = new Date(2026, 11, 16, 18, 0).getTime();
const daysAgo = (n: number, hour = 18): number => new Date(2026, 11, 16 - n, hour, 0).getTime();

type Sets = ReadonlyArray<readonly [kg: number, reps: number]>;
const LEGS: Record<string, Sets> = {
  'Leg Press': [[100, 10], [120, 10], [120, 9], [100, 12]], // opener, two working sets, back-off
  'Romanian Deadlift': [[60, 10], [60, 10], [60, 9]],
  'Leg Extension': [[45, 12], [45, 12], [45, 11]],
  'Leg Curl': [[35, 12], [35, 11], [35, 10]],
  'Calf Raises': [[80, 15], [80, 14], [80, 12]],
};

function session(ts: number, lifts: Record<string, Sets>, extra: Partial<LastSessionSummary> = {}): LastSessionSummary {
  return {
    title: 'Workout', meta: '', ts,
    exercises: Object.entries(lifts).map(([name, sets], i) => ({
      exerciseId: `ex-${i}`, exerciseName: name, engineName: name, totalVolume: 0, peakOneRM: 0,
      sets: sets.map(([kg, reps], k) => ({ kg, reps, rating: 'potrivit' as const, timestamp: ts + k })),
    })),
    ...extra,
  };
}

const lift = (name: string, sets: number, targetKg: number, extra: Partial<PlannedExercise> = {}): PlannedExercise =>
  ({ id: name, name, engineName: name, sets, targetKg, targetReps: 10, restSec: 90, ...extra });

/** Today = the same session, with these lifts changed (null = gone). */
function plan(changes: Record<string, PlannedExercise | null> = {}): PlannedExercise[] {
  const same = [lift('Leg Press', 4, 120), lift('Romanian Deadlift', 3, 60), lift('Leg Extension', 3, 45), lift('Leg Curl', 3, 35), lift('Calf Raises', 3, 80)];
  return same.flatMap((e) => (e.name in changes ? changes[e.name] ?? [] : e));
}

function run(o: Partial<WhatChangedInput> = {}) {
  return whatChanged({
    exercises: plan(), sessions: [session(daysAgo(7), LEGS)], nowMs: NOW, load: null, estimatedMin: 55, timeBudgetMin: null,
    swaps: [], isExcluded: () => false, isPainful: () => false, everDone: () => true, ...o,
  });
}
const told = (o: Partial<WhatChangedInput> = {}): string[] => (run(o)?.lines ?? []).map((l) => (l.why ? `${l.text} | ${l.why}` : l.text));
const inc = (kg: number) => ({ recReason: { status: 'INCREASE', note: `Ai atins varful de reps → urcam la ${kg} kg, revenim la 8 reps.` } });

beforeEach(() => {
  localStorage.clear();
  setLocale('ro');
});

describe('nothing worth telling', () => {
  it('the same session again gives nothing; the opener and the back-off are not the load', () => {
    expect(run()).toBeNull();
  });
  it('one set more, another order and a rounding step give nothing', () => {
    const list = [lift('Leg Curl', 4, 35), ...plan({ 'Leg Curl': null, 'Romanian Deadlift': lift('Romanian Deadlift', 3, 60.5), 'Leg Press': lift('Leg Press', 4, 122.5) })];
    expect(run({ exercises: list })).toBeNull();
  });
  it('no session before, only another kind, or one saved without exercises', () => {
    expect(run({ sessions: [] })).toBeNull();
    expect(run({ sessions: [session(daysAgo(2), { 'Flat DB Press': [[30, 10], [30, 10]], 'Pec Deck': [[50, 12], [50, 12]] })] })).toBeNull();
    expect(run({ sessions: [{ title: 'Workout', meta: '', ts: daysAgo(3) }] })).toBeNull();
  });
  it('no plan (a class or a rest day)', () => {
    expect(run({ exercises: [] })).toBeNull();
  });
  it('the second session of the day is the rest of it, not a shorter workout', () => {
    expect(run({ exercises: [lift('Leg Curl', 3, 30)], sessions: [session(daysAgo(7), LEGS), session(daysAgo(0, 9), LEGS)] })).toBeNull();
  });
  it('a lift from his own rotation is not a change', () => {
    const other = session(daysAgo(10), { ...LEGS, 'Hack Squat': [[60, 10], [60, 10], [60, 10]] });
    expect(run({ exercises: plan({ 'Leg Press': lift('Hack Squat', 4, 60) }), sessions: [other, session(daysAgo(7), LEGS)] })).toBeNull();
  });
});

describe('loads', () => {
  it('up and down with the reason the engine wrote', () => {
    expect(told({
      exercises: plan({
        'Leg Press': lift('Leg Press', 4, 130, inc(130)),
        'Romanian Deadlift': lift('Romanian Deadlift', 3, 55, { recReason: { status: 'EASE BACK', note: 'A fost greu · coboram la 55 kg ca sa stapanesti miscarea.' } }),
      }),
    })).toEqual([
      'Leg Press: 130 kg azi, 120 kg data trecuta. | Ti-au iesit toate repetarile data trecuta.',
      'Romanian Deadlift: 55 kg azi, 60 kg data trecuta. | Data trecuta a fost greu.',
    ]);
  });
  it('no reason when it points the other way, or was only about reps', () => {
    const reps = { recReason: { status: 'INCREASE', note: 'Usor data trecuta → urcam la 11 reps.' } };
    expect(told({ exercises: plan({ 'Leg Press': lift('Leg Press', 4, 130, reps) }) })).toEqual(['Leg Press: 130 kg azi, 120 kg data trecuta.']);
    expect(told({ exercises: plan({ 'Leg Press': lift('Leg Press', 4, 110, inc(110)) }) })).toEqual(['Leg Press: 110 kg azi, 120 kg data trecuta.']);
  });
  it('"last time" is the last time he did that lift, also on another kind of day', () => {
    const full = session(daysAgo(3), { 'Leg Press': [[130, 10], [130, 10]], 'Flat DB Press': [[30, 10], [30, 10]], 'Cable Row': [[60, 10], [60, 10]] });
    expect(run({ exercises: plan({ 'Leg Press': lift('Leg Press', 4, 130, inc(130)) }), sessions: [session(daysAgo(7), LEGS), full] })).toBeNull();
  });
  it('on an assisted lift less kg is less help; dumbbells are per hand', () => {
    const push = { 'Flat DB Press': [[30, 10], [30, 9], [30, 9]] as Sets, 'Assisted Dip Machine': [[40, 10], [40, 10], [35, 8]] as Sets, Pushdown: [[25, 12], [25, 12]] as Sets };
    const today = [
      lift('Flat DB Press', 3, 32.5, { recReason: { status: 'INCREASE', note: 'Usor data trecuta → urcam la 32.5 kg.' } }),
      lift('Assisted Dip Machine', 3, 30, { recReason: { status: 'INCREASE', note: 'Ai progresat · mai putin ajutor azi: 30 kg.' } }),
      lift('Pushdown', 2, 25),
    ];
    expect(told({ exercises: today, sessions: [session(daysAgo(6), push)] })).toEqual([
      'Assisted Dip Machine: mai putin ajutor azi, 30 kg in loc de 35 kg. | Seturile tale arata ca poti mai mult.',
      'Flat DB Press: 32.5 kg pe mana azi, 30 kg data trecuta. | Ti-a fost usor data trecuta.',
    ]);
  });
  it('an old session saved under another name is the same lift', () => {
    const { 'Leg Press': press, ...rest } = LEGS;
    const old = session(daysAgo(7), { 'Presa de picioare': press!, ...rest });
    delete old.exercises![0]!.engineName;
    expect(run({ sessions: [old] })).toBeNull();
  });
  // What DP really decides after three such sessions, 60 kg each.
  it.each([
    ['easy sets', 'Lat Pulldown', 12, 6.5, 4, 'Seturile tale arata ca poti mai mult.'],
    ['easy sets, the step resized after', 'Leg Press', 12, 6.5, 4, 'Seturile tale arata ca poti mai mult.'],
    ['hard and short of the reps', 'Lat Pulldown', 6, 8.5, 4, 'Data trecuta a fost greu.'],
    ['half the reps', 'Lat Pulldown', 3, 8.5, 4, 'Data trecuta nu ti-au iesit repetarile.'],
    ['help: enough reps', 'Assisted Dip Machine', 12, 7.5, 4, 'Seturile tale arata ca poti mai mult.'],
    ['help: too hard', 'Assisted Dip Machine', 6, 8.5, 4, 'Data trecuta a fost greu.'],
    ['a month away', 'Lat Pulldown', 10, 7.5, 30, 'Revii dupa o pauza.'],
  ])('the engine itself: %s', (_what, name, reps, rpe, gap, why) => {
    const days = [gap, gap + 7, gap + 14];
    DB.set('logs', days.flatMap((d) => [2, 1, 0].map((k) => ({ ex: name, w: 60, reps, rpe, set: k + 1, ts: daysAgo(d) + k * 180_000, session: daysAgo(d), date: new Date(daysAgo(d)).toISOString().slice(0, 10) }))));
    const rec = DP.getSmartRecommendation(name, 80, null, NOW) as { kg: number; status: string; progressionNote: string };
    const today = [lift(name, 3, rec.kg, { recReason: { status: rec.status, note: rec.progressionNote } })];
    const w = run({ exercises: today, sessions: [session(daysAgo(gap), { [name]: [[60, reps], [60, reps], [60, reps]] })] })!;
    expect(rec.kg).not.toBe(60);
    expect(w.lines.map((l) => l.why)).toEqual([why]);
  });
});

describe('exercises', () => {
  const swapped = plan({ 'Leg Curl': lift('Seated Leg Curl', 3, 35) });
  it('replaced: why only when it is known', () => {
    expect(told({ exercises: swapped })).toEqual(['Seated Leg Curl in loc de Leg Curl.']);
    expect(told({ exercises: swapped, isExcluded: (n) => n === 'Leg Curl' })).toEqual(['Seated Leg Curl in loc de Leg Curl. | Ai scos Leg Curl din plan.']);
    expect(told({ exercises: swapped, isPainful: (n) => n === 'Leg Curl' })).toEqual(['Seated Leg Curl in loc de Leg Curl. | Ai spus ca te doare la Leg Curl.']);
    expect(told({ exercises: swapped, swaps: [{ from: 'Leg Curl', to: 'Seated Leg Curl' }] })).toEqual(['Seated Leg Curl in loc de Leg Curl. | Ai acceptat schimbul.']);
    expect(told({ exercises: plan({ 'Leg Curl': lift('Seated Leg Curl', 3, 35, { swapReason: 'Leg Curl ocupat' }) }) })).toEqual(['Seated Leg Curl in loc de Leg Curl. | Leg Curl e ocupat.']);
  });
  it('two lifts with one shown name are told apart by their setup', () => {
    const push = { 'Flat DB Press': [[30, 10], [30, 9], [30, 9]] as Sets, 'Lateral Raises': [[10, 12], [10, 12], [10, 12]] as Sets };
    expect(told({
      exercises: [lift('Flat DB Press', 3, 30), lift('Lateral Raises (cable)', 3, 10, { name: 'Lateral Raises', sub: 'La cablu' })],
      sessions: [session(daysAgo(7), push)],
    })).toEqual(['Lateral Raises (La cablu) in loc de Lateral Raises (Cu gantere).']);
  });
  it('new only when he never did it', () => {
    const more = [...plan(), lift('Hip Thrust', 2, 60)];
    expect(told({ exercises: more, everDone: () => false })).toEqual(['Hip Thrust e un exercitiu nou pentru tine.']);
    expect(run({ exercises: more })).toBeNull();
  });
});

it('in English', () => {
  setLocale('en');
  expect(told({ exercises: plan({ 'Leg Press': lift('Leg Press', 4, 130, inc(130)), 'Leg Curl': lift('Seated Leg Curl', 3, 35) }), isExcluded: (n) => n === 'Leg Curl' })).toEqual([
    'Seated Leg Curl instead of Leg Curl. | You took Leg Curl out of your plan.',
    'Leg Press: 130 kg today, 120 kg last time. | You got all your reps last time.',
  ]);
});

describe('the whole session', () => {
  const short = [lift('Leg Press', 3, 120), lift('Romanian Deadlift', 3, 60), lift('Leg Curl', 3, 35)];
  it('clearly shorter; the minutes he picked are the reason only when the plan fills them', () => {
    expect(told({ exercises: short })).toEqual(['Antrenament mai scurt: 9 seturi in loc de 16.']);
    expect(told({ exercises: short, timeBudgetMin: 30, estimatedMin: 29 })).toEqual(['Antrenament mai scurt: 9 seturi in loc de 16. | Ai ales 30 min pentru azi.']);
    expect(told({ exercises: short, timeBudgetMin: 60, estimatedMin: 29 })).toEqual(['Antrenament mai scurt: 9 seturi in loc de 16.']);
  });
  it('a length his other leg day already has is not a change', () => {
    const other = session(daysAgo(10), Object.fromEntries(short.map((e) => [e.name, Array(3).fill([e.targetKg, 10])])));
    expect(run({ exercises: short, sessions: [other, session(daysAgo(7), LEGS)] })).toBeNull();
  });
  it('a session cut short is not the one to compare with', () => {
    const cut = session(daysAgo(4), { 'Leg Press': [[120, 10], [120, 10]] });
    expect(run({ sessions: [session(daysAgo(7), LEGS), cut] })).toBeNull();
    expect(run({ sessions: [cut] })).toBeNull();
  });
  it('a lighter week: one line, not one per lift', () => {
    const lighter = plan().map((e) => ({ ...e, targetKg: e.targetKg * 0.85 }));
    expect(told({ exercises: lighter, load: 'deload', deloadKind: 'scheduled' })).toEqual(['Saptamana asta e mai usoara intentionat. | Vine dupa cateva saptamani de crestere, ca sa te refaci.']);
    expect(told({ exercises: lighter, load: 'deload' })).toEqual(['Saptamana asta e mai usoara intentionat.']);
  });
  it('after a lighter week: back up, and the lighter loads are not read as progress', () => {
    const week = session(daysAgo(7), Object.fromEntries(Object.entries(LEGS).map(([n, s]) => [n, s.map(([kg, r]) => [kg * 0.85, r] as const)])), { deload: true });
    expect(told({ sessions: [session(daysAgo(14), LEGS), week] })).toEqual(['Azi ai greutati mai mari. | Data trecuta era o saptamana mai usoara.']);
    expect(run({ sessions: [week], exercises: plan().map((e) => ({ ...e, targetKg: e.targetKg * 0.85 })), load: 'deload' })).toBeNull();
  });
  it('after a lighter week, with one lift down: most weights, not all; as many down as up says nothing of all', () => {
    const week = session(daysAgo(7), Object.fromEntries(Object.entries(LEGS).map(([n, s]) => [n, s.map(([kg, r]) => [kg * 0.85, r] as const)])), { deload: true });
    const curl = lift('Leg Curl', 3, 25);
    expect(told({ sessions: [session(daysAgo(14), LEGS), week], exercises: plan({ 'Leg Curl': curl }) }))
      .toEqual(['Cele mai multe greutati sunt mai mari azi. | Data trecuta era o saptamana mai usoara.']);
    const same = (n: string) => lift(n, 3, week.exercises!.find((e) => e.engineName === n)!.sets[0]!.kg);
    expect(told({ sessions: [week], exercises: plan({ 'Leg Curl': curl, 'Leg Press': lift('Leg Press', 4, 102), 'Romanian Deadlift': same('Romanian Deadlift'), 'Calf Raises': same('Calf Raises') }) })).toEqual([]);
  });
  it('a load last done on another day: no date over the list', () => {
    const push = session(daysAgo(3), { 'Flat DB Press': [[30, 10], [30, 10], [30, 10]], 'Leg Curl': [[30, 12]] });
    const up = plan({ 'Leg Curl': lift('Leg Curl', 3, 35, inc(35)) });
    expect(run({ sessions: [push, session(daysAgo(7), LEGS)], exercises: up })?.since).toBeNull();
    expect(run({ sessions: [session(daysAgo(7), LEGS)], exercises: plan({ 'Leg Curl': lift('Leg Curl', 3, 40, inc(40)) }) })?.since).toBe(daysAgo(7));
  });
  it('back after weeks away: one line', () => {
    const back = plan().map((e) => ({ ...e, targetKg: e.targetKg * 0.8, recReason: { status: 'RETURN DELOAD', note: `Pauza de ~5 saptamani · pornim usor la ${e.targetKg * 0.8} kg si urcam treptat, fara PR azi.` } }));
    const w = run({ exercises: back, sessions: [session(daysAgo(35), LEGS)] })!;
    expect(w.since).toBe(daysAgo(35));
    expect(w.lines).toEqual([{ text: 'Azi ai greutati mai mici.', why: 'Revii dupa o pauza.' }]);
  });
  it('the second session back: one line', () => {
    const ramp = (name: string, kg: number) => lift(name, 3, kg, { recReason: { status: 'RETURN DELOAD', note: `Revenire in crestere · ${kg} kg azi, continuam sa urcam catre nivelul de dinainte.` } });
    const push = { 'Flat DB Press': [[25, 10], [25, 10], [25, 10]] as Sets, 'DB Shoulder Press': [[15, 10], [15, 10], [15, 10]] as Sets };
    expect(told({ exercises: [ramp('Flat DB Press', 27.5), ramp('DB Shoulder Press', 17.5)], sessions: [session(daysAgo(3), push)] }))
      .toEqual(['Azi ai greutati mai mari. | Revii dupa o pauza, asa ca urcam treptat.']);
  });
  it('an easier day he picked is told only when the weights really went down', () => {
    expect(told({ exercises: plan().map((e) => ({ ...e, targetKg: e.targetKg * 0.85 })), load: 'easier' })).toEqual(['Azi ai greutati mai mici. | Ai ales mai usor azi.']);
    expect(run({ load: 'easier' })).toBeNull();
  });
  it('five lines at most, exercises before weights', () => {
    const up = (n: string, sets: number, kg: number) => lift(n, sets, kg, inc(kg));
    const lines = told({ exercises: [up('Leg Press', 6, 130), up('Romanian Deadlift', 5, 65), up('Leg Extension', 5, 50), up('Calf Raises', 5, 90), lift('Seated Leg Curl', 3, 35)] });
    expect(lines).toHaveLength(5);
    expect(lines[0]).toBe('Seated Leg Curl in loc de Leg Curl.');
    expect(lines[1]).toBe('Antrenament mai lung: 24 seturi in loc de 16.');
  });
});

describe('read from the app', () => {
  const workout = { intensityMod: 'normal', estimatedDuration: 55, exercises: [] } as unknown as PlannedWorkoutOutput;
  const read = () => readWhatChanged(workout, plan({ 'Leg Curl': lift('Seated Leg Curl', 3, 35) }), { pain: false }, NOW)?.lines[0]?.why;
  beforeEach(() => useWorkoutStore.setState({ sessionsHistory: [session(daysAgo(7), LEGS)], sessionTimeBudgetMin: null }));
  it('the accepted swap, the exclusion and the pain pin he really has', () => {
    expect(read()).toBeNull();
    pinPain('Leg Curl', { region: 'genunchi', intensity: 2, nowMs: NOW });
    expect(read()).toBe('Ai spus ca te doare la Leg Curl.');
    addMissingEquipmentExercise('Leg Curl');
    expect(read()).toBe('Ai scos Leg Curl din plan.');
    answerProposal({ from: 'Leg Curl', to: 'Seated Leg Curl', reason: 'better' }, 'yes', NOW);
    expect(read()).toBe('Ai acceptat schimbul.');
  });
  it('nothing with the flag off', () => {
    localStorage.setItem('_devFlags', JSON.stringify({ what_changed_v1: false }));
    expect(read()).toBeUndefined();
  });
});
