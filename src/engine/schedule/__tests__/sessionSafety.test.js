// dp_session_back_load_v1 - the pure session rules on hand-made days (the planner: tests/engine/sessionBackLoad.test.js).
import { describe, expect, it } from 'vitest';
import { benchOffTheBar, breaksDay, hingeRests, safeOrder, twoOnTheBack } from '../sessionSafety.js';
import { pullForPush } from '../pullForPush.js';

const SQUAT = 'Barbell Back Squat (High Bar)';
const day = (...names) => names.map((name) => ({ name, sets: 3 }));
const names = (list) => list.map((e) => e.name);
const pick = (...have) => ({ allowed: (n) => have.includes(n), regular: new Map() });
const order = (list, o) => safeOrder(list, (n) => n, o);

describe('twoOnTheBack', () => {
  const heavy = day(SQUAT, 'Romanian Deadlift', 'Barbell Row');
  it('a supported row first, on the bench before a cable', () => {
    expect(names(twoOnTheBack(heavy, pick('Cable Row', 'Chest-Supported DB Row')))).toEqual([SQUAT, 'Romanian Deadlift', 'Chest-Supported DB Row']);
  });
  it('no supported row: the hinge becomes a curl', () => {
    expect(names(twoOnTheBack(heavy, pick('Slider Hamstring Curl')))).toEqual([SQUAT, 'Slider Hamstring Curl', 'Barbell Row']);
  });
  it('nothing supported: the lightest row, or the day as it is', () => {
    expect(names(twoOnTheBack(heavy, pick('DB Row')))).toEqual([SQUAT, 'Romanian Deadlift', 'DB Row']);
    expect(twoOnTheBack(heavy, pick())).toBe(heavy);
  });
  it('two of the three stay as planned', () => {
    const two = day(SQUAT, 'Barbell Row');
    expect(twoOnTheBack(two, pick('Chest-Supported DB Row'))).toBe(two);
  });
  it('his row has not had its turn this week and the hinge has: the hinge gives', () => {
    const gym = pick('Chest-Supported Row', 'Seated Leg Curl');
    expect(names(twoOnTheBack(heavy, gym))).toEqual([SQUAT, 'Romanian Deadlift', 'Chest-Supported Row']);
    expect(names(twoOnTheBack(heavy, gym, true))).toEqual([SQUAT, 'Seated Leg Curl', 'Barbell Row']);
    expect(names(twoOnTheBack(heavy, pick('Chest-Supported Row'), true))).toEqual([SQUAT, 'Romanian Deadlift', 'Chest-Supported Row']);
  });
  it('in the evening the lifts of the morning count', () => {
    const rest = day('Romanian Deadlift', 'Barbell Row');
    expect(names(twoOnTheBack(rest, { ...pick('Chest-Supported Row'), done: [SQUAT] }))).toEqual(['Romanian Deadlift', 'Chest-Supported Row']);
  });
});

describe('breaksDay - a replacement next to the other lifts of the day', () => {
  const gym = ['Flat Barbell Bench', 'Chest-Supported Row', SQUAT, 'Romanian Deadlift'];
  it('the third heavy lift, and a heavy one before the squat', () => {
    expect(breaksDay(gym, 1, 'Barbell Row', false)).toBe(true);
    expect(breaksDay(gym, 1, 'Cable Row', false)).toBe(false);
    expect(breaksDay(['Chest-Supported Row', SQUAT], 0, 'Barbell Row', false)).toBe(true);
    expect(breaksDay([SQUAT, 'Chest-Supported Row'], 1, 'Barbell Row', false)).toBe(false);
  });
  it('the bar bench after the shoulders', () => {
    expect(breaksDay(['OHP', 'Converging Chest Press'], 1, 'Flat Barbell Bench', false)).toBe(true);
    expect(breaksDay(['Converging Chest Press', 'OHP'], 0, 'Flat Barbell Bench', false)).toBe(false);
    expect(breaksDay(['OHP', 'Close-Grip Bench Press', 'Flat DB Press'], 2, 'Flat Barbell Bench', false)).toBe(true);
  });
  it('a hinge in a week that has had them; one hinge for another is fine', () => {
    expect(breaksDay(['Hip Thrust', 'Slider Hamstring Curl'], 1, 'Romanian Deadlift', true)).toBe(true);
    expect(breaksDay(['Hip Thrust', 'Slider Hamstring Curl'], 1, 'Romanian Deadlift', false)).toBe(false);
    expect(breaksDay(['Conventional Deadlift'], 0, 'Romanian Deadlift', true)).toBe(false);
  });
  it('a day that breaks the rule already is not made worse by the same kind', () => {
    expect(breaksDay(['Barbell Row', SQUAT, 'Romanian Deadlift'], 0, 'DB Row', false)).toBe(false);
  });
});

describe('hingeRests', () => {
  const lower = [{ name: 'Romanian Deadlift', sets: 2 }, ...day(SQUAT, 'Hip Thrust')];
  it('the slider after the big leg lifts, with the sets the hamstrings need', () => {
    expect(hingeRests(lower, { days: 1, need: 3 }, pick('Slider Hamstring Curl')).map((e) => [e.name, e.sets]))
      .toEqual([[SQUAT, 3], ['Hip Thrust', 3], ['Slider Hamstring Curl', 3]]);
  });
  it('the first hinge of the week stays, and so does a second one next to a leg curl', () => {
    expect(hingeRests(lower, { days: 0, need: 3 }, pick('Slider Hamstring Curl'))).toBe(lower);
    expect(hingeRests(lower, { days: 1, need: 3 }, pick('Seated Leg Curl', 'Slider Hamstring Curl'))).toBe(lower);
    expect(names(hingeRests(lower, { days: 2, need: 3 }, pick('Seated Leg Curl', 'Slider Hamstring Curl')))).toContain('Seated Leg Curl');
  });
  it('nothing more owed (the evening half): only the sets the hinge had left', () => {
    expect(hingeRests(lower, { days: 1, need: 0 }, pick('Slider Hamstring Curl')).find((e) => e.name === 'Slider Hamstring Curl').sets).toBe(2);
  });
  it('the slider refused: the hinge stays', () => {
    expect(hingeRests(lower, { days: 1, need: 3 }, pick())).toBe(lower);
  });
});

describe('safeOrder', () => {
  it('squat, hinge, row in their own places; a supported row stays where it is', () => {
    expect(order(['Barbell Row', 'Lat Pulldown', 'Romanian Deadlift', SQUAT])).toEqual([SQUAT, 'Lat Pulldown', 'Romanian Deadlift', 'Barbell Row']);
    const fine = ['Chest-Supported Row', SQUAT, 'Romanian Deadlift'];
    expect(order(fine)).toBe(fine);
  });
  it('the bench before dips, overhead and triceps; the incline still leads and the fly still follows the presses', () => {
    expect(order(['OHP', 'Incline DB Press', 'Pec Deck / Cable Fly', 'Flat Barbell Bench', 'Cable Triceps Pushdown Rope']))
      .toEqual(['Incline DB Press', 'Flat Barbell Bench', 'Pec Deck / Cable Fly', 'OHP', 'Cable Triceps Pushdown Rope']);
  });
  it('a machine press may stay after the overhead press', () => {
    const list = ['OHP', 'Flat Chest Press Machine'];
    expect(order(list)).toBe(list);
  });
  it('the first lift of a shoulder focus stays first', () => {
    expect(order(['OHP', 'Cable Triceps Pushdown Rope', 'Flat Barbell Bench'], { keepFirst: true }))
      .toEqual(['OHP', 'Flat Barbell Bench', 'Cable Triceps Pushdown Rope']);
  });
});

it('benchOffTheBar - an incline bench becomes an incline press, and nothing changes without one', () => {
  const list = day('OHP', 'Incline Barbell Bench');
  expect(names(benchOffTheBar(list, pick('Flat DB Press', 'Incline DB Press')))).toEqual(['OHP', 'Incline DB Press']);
  expect(names(benchOffTheBar(list, pick('Flat DB Press')))).toEqual(names(list));
  // The evening after a morning that opened with the overhead press.
  expect(names(benchOffTheBar(day('Flat Barbell Bench'), { ...pick('Flat DB Press'), done: ['OHP'] }))).toEqual(['Flat DB Press']);
});

describe('pullForPush', () => {
  const upper = [['Decline Push-up', 5], ['Pike Push-up', 4], ['Diamond Push-up', 5], ['Inverted Row Table Low', 3]].map(([name, sets]) => ({ name, sets }));
  const run = (needs, focus = []) => pullForPush(upper, { needs, focus: new Set(focus), allowed: () => true });
  it('a slot nobody needs today becomes a pull with its sets', () => {
    expect(run({ piept: 4, umeri: 4, triceps: 0 }).map((e) => [e.name, e.sets])).toContainEqual(['Prone Y Raise', 5]);
  });
  it('else only the sets over the need move', () => {
    const out = run({ piept: 4, umeri: 4, triceps: 3 });
    expect(out.map((e) => e.sets)).toEqual([4, 4, 3, 5].map((s, i) => (i === 0 ? out[0].sets : s)));
    expect(out.reduce((s, e) => s + e.sets, 0)).toBe(17);
    expect(out[2].sets).toBeGreaterThanOrEqual(3);
  });
  it('a focus muscle gives nothing, nor does one at its need', () => {
    expect(run({ piept: 5, umeri: 4, triceps: 3 }, ['triceps'])).toBe(upper);
  });
});
