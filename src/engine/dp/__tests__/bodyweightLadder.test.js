// dp_bodyweight_ladder_v1 — nothing to load: the variant he can do, up after the top of the range,
// down after zero or very few reps.
import { beforeEach, describe, expect, it } from 'vitest';
import { onLadders, otherRungs, ownRepsOf } from '../bodyweightLadder.js';
import { BODY_KG, recordZeroTry, zeroTries } from '../zeroTry.js';

const DAY = 86400000;
const NOW = new Date(2026, 11, 14, 18).getTime();
const MAN = { bodyweightKg: 82, sex: 'm', experience: 'beginner', age: 30 };
/** One session of `reps`, `daysAgo`. */
const did = (daysAgo, reps, rpe = 7.5) => {
  const ts = NOW - daysAgo * DAY;
  return reps.map((r, i) => ({ reps: r, rpe, ts: ts + i * 120000, session: ts, w: 53 })).reverse();
};
const plan = (names, log = {}, who = MAN, allowed = () => true) =>
  onLadders(names.map((n) => (typeof n === 'string' ? { name: n, sets: 3 } : n)), { who, rowsOf: (n) => log[n] ?? [], allowed, now: NOW });
const one = (name, log, who) => { const e = plan([name], log, who)[0]; return `${e.name} x${e.ownReps?.reps}`; };

beforeEach(() => localStorage.clear());

describe('where a beginner starts', () => {
  it.each([
    ['man of 30, 82 kg', MAN, 'Knee Push-up x8', 'Door Towel Row x12'],
    ['woman of 30, 64 kg', { bodyweightKg: 64, sex: 'f', experience: 'beginner', age: 30 }, 'Incline Push-up x8', 'Door Towel Row x11'],
    ['man of 65, 82 kg', { ...MAN, age: 65 }, 'Wall Push-up x12', 'Door Towel Row x8'],
    ['man of 30, 100 kg', { ...MAN, bodyweightKg: 100 }, 'Incline Push-up x12', 'Door Towel Row x12'],
    ['intermediate man', { ...MAN, experience: 'intermediate' }, 'Decline Push-up x8', 'Inverted Row Table Low x12'],
  ])('%s', (_n, who, push, row) => {
    expect([one('Push-up', {}, who), one('Inverted Row Table Low', {}, who)]).toEqual([push, row]);
  });

  it('nothing known about him: the easiest version', () => {
    expect(one('Push-up', {}, { bodyweightKg: null, sex: null })).toBe('Wall Push-up x8');
  });
});

describe('moving between variants', () => {
  it('one rep more each time, the harder one after every set at the top', () => {
    expect(one('Push-up', { 'Knee Push-up': did(3, [10, 10, 10]) })).toBe('Knee Push-up x11');
    expect(one('Push-up', { 'Knee Push-up': did(3, [15, 15, 14]) })).toBe('Knee Push-up x15');
    expect(one('Push-up', { 'Knee Push-up': did(3, [15, 15, 15], 9) })).toBe('Knee Push-up x15');
    expect(one('Push-up', { 'Knee Push-up': did(3, [15, 15, 15]) })).toBe('Push-up x5');
  });

  it('very few reps: the easier one, and back only after weeks', () => {
    const few = { 'Knee Push-up': did(3, [3, 2, 2], 9) };
    const e = plan(['Push-up'], few)[0];
    expect([e.name, e.ownReps.reps, e.easierOf]).toEqual(['Incline Push-up', 8, 'Knee Push-up']);
    const topped = { ...few, 'Incline Push-up': did(1, [15, 15, 15]) };
    expect(one('Push-up', topped)).toBe('Incline Push-up x16');
    expect(one('Push-up', { 'Knee Push-up': did(50, [3, 2, 2], 9), 'Incline Push-up': did(1, [15, 15, 15]) })).toBe('Knee Push-up x5');
  });

  it('zero reps moves him down too; on the easiest version the set gets short', () => {
    recordZeroTry('Knee Push-up', BODY_KG, NOW - DAY);
    expect(one('Push-up', {})).toBe('Incline Push-up x8');
    recordZeroTry('Wall Push-up', BODY_KG, NOW - DAY / 2);
    expect(one('Push-up', {})).toBe('Wall Push-up x5');
    // Never read as a load by the weighted logic.
    expect(zeroTries('Knee Push-up')).toEqual([]);
  });

  it('a deload week does not decide', () => {
    expect(one('Push-up', { 'Knee Push-up': [...did(2, [4, 4]).map((l) => ({ ...l, dl: true })), ...did(9, [12, 12, 12])] })).toBe('Knee Push-up x13');
  });
});

describe('the whole session', () => {
  it('two push-ups of one family are one lift with the sets of both', () => {
    const out = plan([{ name: 'Push-up', sets: 2 }, { name: 'Pike Push-up', sets: 4 }, { name: 'Decline Push-up', sets: 2 }]);
    expect(out.map((e) => [e.name, e.sets])).toEqual([['Knee Push-up', 4], ['Wall Pike Push-up', 4]]);
  });

  it('back work on the floor alone gets a pull', () => {
    expect(plan(['Superman', 'Prone Y Raise']).map((e) => e.name)).toEqual(['Door Towel Row', 'Prone Y Raise']);
    expect(plan(['Inverted Row Table Low', 'Superman']).map((e) => e.name)).toEqual(['Door Towel Row', 'Superman']);
  });

  it('a pull-up he does stays and grows in reps; one he can barely do becomes a row', () => {
    expect(one('Pull-up', { 'Pull-up': did(3, [8, 8, 8]) })).toBe('Pull-up x9');
    expect(one('Pull-up', { 'Pull-up': did(3, [2, 1, 1], 9) })).toBe('Door Towel Row x12');
  });

  it('a variant he refused or cannot do is stepped over', () => {
    expect(plan(['Push-up'], {}, MAN, (n) => n !== 'Knee Push-up')[0].name).toBe('Incline Push-up');
  });

  it('squats go on in reps, never in added kg', () => {
    expect(one('Bodyweight Squat', {})).toBe('Bodyweight Squat x15');
    expect(one('Bodyweight Squat', { 'Bodyweight Squat': did(3, [20, 20, 20]) })).toBe('Bodyweight Squat x21');
  });

  it('flag off: the plan as it came', () => {
    localStorage.setItem('_devFlags', JSON.stringify({ dp_bodyweight_ladder_v1: false }));
    expect(plan(['Push-up'])).toEqual([{ name: 'Push-up', sets: 3 }]);
    expect(ownRepsOf('Push-up', { who: MAN, rowsOf: () => [] })).toBeNull();
  });
});

it('a swap offers the nearest versions, the easier one first', () => {
  expect(otherRungs('Knee Push-up').slice(0, 2)).toEqual(['Incline Push-up', 'Push-up']);
  expect(otherRungs('Pull-up')[0]).toBe('Door Towel Row');
  expect(otherRungs('Bench Press')).toEqual([]);
});
