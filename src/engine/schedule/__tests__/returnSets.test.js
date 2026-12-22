// dp_return_sets_v1 — a heavy lift not done for three weeks or more comes back with 2-3 sets.

import { describe, it, expect } from 'vitest';
import { easeReturns, lastDoneByLift } from '../returnSets.js';
import { getExerciseMetadata } from '../../exerciseLibrary.js';
import { movementKey } from '../../sessionBuilder.js';

const NOW = new Date('2026-11-30T18:00:00').getTime();
const SQUAT = 'Barbell Back Squat (High Bar)';
const RDL = 'Romanian Deadlift';
const HOW = {
  nowMs: NOW,
  groupOf: (n) => getExerciseMetadata(n).muscle_target_primary,
  moveOf: (n) => movementKey(n, getExerciseMetadata(n), true),
  isCompound: (n) => getExerciseMetadata(n).tier === 1,
};
const session = (daysAgo, names, extra = {}) => ({
  ts: NOW - daysAgo * 86400000, ...extra,
  exercises: names.map((engineName) => ({ engineName, sets: [{ kg: 80, reps: 8 }] })),
});
const LEG_DAY = [
  { name: SQUAT, sets: 4 }, { name: RDL, sets: 4 }, { name: 'Leg Extension', sets: 3 },
  { name: 'Leg Curl', sets: 2 }, { name: 'Seated Calf Raise Machine', sets: 3 },
];
const eased = (sessions, needs = null, day = LEG_DAY) => easeReturns(day, { ...HOW, lastDone: lastDoneByLift(sessions, NOW), needs });
const setsOf = (rows) => Object.fromEntries(rows.map((e) => [e.name, e.sets]));
const total = (rows) => rows.reduce((a, e) => a + e.sets, 0);
const ISO = ['Leg Extension', 'Leg Curl', 'Seated Calf Raise Machine'];

describe('the first session back', () => {
  it('32 days without the squat, leg press meanwhile: 2 sets, the leg extension takes what fits', () => {
    const got = eased([session(32, [SQUAT, RDL]), session(18, [RDL, 'Leg Press', ...ISO]), session(5, ['Leg Press', ...ISO])]);
    expect(setsOf(got)).toEqual({ [SQUAT]: 2, [RDL]: 4, 'Leg Extension': 4, 'Leg Curl': 2, 'Seated Calf Raise Machine': 3 });
    expect(total(got)).toBeLessThanOrEqual(total(LEG_DAY));
  });

  it('three weeks give 3 sets, four give 2', () => {
    expect(setsOf(eased([session(20, [SQUAT, RDL]), session(4, [RDL, ...ISO])]))[SQUAT]).toBe(4);
    expect(setsOf(eased([session(22, [SQUAT, RDL]), session(4, [RDL, ...ISO])]))[SQUAT]).toBe(3);
    expect(setsOf(eased([session(29, [SQUAT, RDL]), session(4, [RDL, ...ISO])]))[SQUAT]).toBe(2);
  });

  it('the next session is normal again', () => {
    expect(eased([session(37, [SQUAT, RDL]), session(5, [SQUAT, RDL, ...ISO])])).toBe(LEG_DAY);
  });

  it('nobody to take the sets and the minimum short: the third set stays', () => {
    const day = [{ name: RDL, sets: 4 }, { name: 'Leg Extension', sets: 3 }];
    expect(setsOf(eased([session(33, [RDL]), session(4, ['Leg Extension'])], { 'picioare-hamstrings': 3 }, day))[RDL]).toBe(3);
    expect(setsOf(eased([session(33, [RDL]), session(4, ['Leg Extension'])], {}, day))[RDL]).toBe(2);
  });
});

describe('two lifts of a group back on the same day (dp_return_sets_order_v1)', () => {
  const PRESS = 'Leg Press';
  const back = [session(33, [SQUAT, PRESS]), session(4, ['Leg Curl'])];
  const run = (day, cutFirst) => setsOf(easeReturns(day, { ...HOW, lastDone: lastDoneByLift(back, NOW), needs: { 'picioare-quads': 6 }, cutFirst }));
  const day = [{ name: SQUAT, sets: 4 }, { name: PRESS, sets: 4 }];

  it('four sets each and six needed: three and three, in any order', () => {
    expect(run(day, true)).toEqual({ [SQUAT]: 3, [PRESS]: 3 });
    expect(run([...day].reverse(), true)).toEqual({ [SQUAT]: 3, [PRESS]: 3 });
    expect(run(day, false)).toEqual({ [SQUAT]: 2, [PRESS]: 3 });
  });
});

describe('nobody else', () => {
  it('no history, or a lift he has never done: the same list', () => {
    expect(eased([])).toBe(LEG_DAY);
    expect(eased([session(4, [RDL, ...ISO]), session(40, ['Leg Press', ...ISO])])).toBe(LEG_DAY);
  });

  it('the same movement on another bar or machine keeps it familiar', () => {
    expect(eased([session(32, [SQUAT]), session(6, ['Smith Machine Squat', RDL, ...ISO])])).toBe(LEG_DAY);
  });

  it('a session with a friend is training too', () => {
    expect(eased([session(32, [SQUAT, RDL]), session(6, [SQUAT, RDL, ...ISO], { withFriends: true })])).toBe(LEG_DAY);
  });

  it('isolation lifts are left alone', () => {
    const day = [{ name: 'Leg Extension', sets: 3 }];
    expect(eased([session(45, ['Leg Extension'])], null, day)).toBe(day);
  });
});
