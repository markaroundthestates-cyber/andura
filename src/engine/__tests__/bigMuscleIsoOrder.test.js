import { describe, it, expect } from 'vitest';
import { calvesCloseLegs, chestIsoAfterPress, isolationBeforeArms, rearDeltBeforeCurls, shrugAfterCurls } from '../schedule/bigMuscleIsoOrder.js';

const ex = (...names) => names.map((name) => ({ name, sets: 2 }));
const names = (list) => list.map((e) => e.name);
const LAT = 'Straight-Arm Lat Pulldown';

const latIsoBeforeCurls = (list, lead) => isolationBeforeArms(list, 'spate', lead);

describe('lat isolation before the curls (founder 2026-12-22)', () => {
  // His planned pull day of 24.12.
  const PULL = ex('Lat Pulldown', 'Chest-Supported Row', 'Bayesian Curl', 'Hammer Curl', LAT, 'Reverse Pec Deck');

  it('his pull day: back, then biceps, then rear delts; same exercises and sets', () => {
    const out = latIsoBeforeCurls(PULL, ['umeri', 'spate']);
    expect(names(out)).toEqual(['Lat Pulldown', 'Chest-Supported Row', LAT, 'Bayesian Curl', 'Hammer Curl', 'Reverse Pec Deck']);
    expect(out.every((e) => e.sets === 2)).toBe(true);
    expect(latIsoBeforeCurls(out, [])).toBe(out);
  });

  it('an arms focus keeps its curls first', () => {
    expect(latIsoBeforeCurls(PULL, ['biceps', 'triceps'])).toBe(PULL);
  });

  it('nothing to move: no curls, or no lat isolation', () => {
    const push = ex('Flat Chest Press Machine', 'DB Lateral Raise');
    expect(latIsoBeforeCurls(push, [])).toBe(push);
    const pull = ex('Lat Pulldown', 'Hammer Curl', 'Reverse Pec Deck');
    expect(latIsoBeforeCurls(pull, [])).toBe(pull);
  });
});

describe('chest fly before the triceps isolations (founder 2026-12-22)', () => {
  const FLY = 'Pec Deck / Cable Fly';
  const KICK = 'Cable Triceps Kickback Rope';
  const OVER = 'Cable Overhead Triceps Extension Rope';
  // His planned push day of 26.12.
  const PUSH = ex('Flat Chest Press Machine', 'Machine Shoulder Press', 'DB Lateral Raise', KICK, OVER, FLY);

  it('his push day: the fly moves ahead of both triceps lifts, the rest keeps its order', () => {
    expect(names(isolationBeforeArms(PUSH, 'piept', ['umeri', 'spate']))).toEqual(
      ['Flat Chest Press Machine', 'Machine Shoulder Press', 'DB Lateral Raise', FLY, KICK, OVER]);
  });

  it('an arms focus keeps its triceps first; a chest focus (chest + triceps) does not', () => {
    expect(isolationBeforeArms(PUSH, 'piept', ['biceps', 'triceps'])).toBe(PUSH);
    expect(names(isolationBeforeArms(PUSH, 'piept', ['piept', 'triceps'])).indexOf(FLY)).toBe(3);
  });

  it('a rear delt fly is shoulder work and stays', () => {
    const list = ex('Flat Chest Press Machine', KICK, 'Cable Rear Delt Fly', 'Reverse Pec Deck');
    expect(isolationBeforeArms(list, 'piept', [])).toBe(list);
  });
});

describe('chest fly right after the chest presses (founder 2026-12-22)', () => {
  const FLY = 'Pec Deck / Cable Fly';
  // His push day of 22.12.
  const PUSH = ex('Flat Chest Press Machine', 'Incline DB Press', 'Machine Shoulder Press', 'DB Lateral Raise', FLY,
    'Cable Triceps Kickback Rope', 'Cable Overhead Triceps Extension Rope');

  it('his push day: the fly is third, the shoulders follow, the rest keeps its order', () => {
    const out = chestIsoAfterPress(PUSH, ['piept', 'spate', 'umeri']);
    expect(names(out)).toEqual(['Flat Chest Press Machine', 'Incline DB Press', FLY, 'Machine Shoulder Press', 'DB Lateral Raise',
      'Cable Triceps Kickback Rope', 'Cable Overhead Triceps Extension Rope']);
    expect(chestIsoAfterPress(out, [])).toBe(out);
  });

  it('a shoulder focus keeps the shoulders first', () => {
    expect(chestIsoAfterPress(PUSH, ['umeri'])).toBe(PUSH);
  });

  it('shoulders that open the day stay first', () => {
    const list = ex('Machine Shoulder Press', 'Flat Chest Press Machine', 'DB Lateral Raise', FLY);
    expect(names(chestIsoAfterPress(list, []))).toEqual(['Machine Shoulder Press', 'Flat Chest Press Machine', FLY, 'DB Lateral Raise']);
  });

  it('nothing to move: no chest press, or no fly', () => {
    const noPress = ex('Machine Shoulder Press', 'DB Lateral Raise', FLY);
    expect(chestIsoAfterPress(noPress, [])).toBe(noPress);
    const noFly = ex('Flat Chest Press Machine', 'DB Lateral Raise', 'Reverse Pec Deck');
    expect(chestIsoAfterPress(noFly, [])).toBe(noFly);
  });
});

describe('rear delts before the curls on a back day (founder 2026-12-22)', () => {
  // His planned pull day of 24.12.
  const PULL = ex('Lat Pulldown', 'Chest-Supported Row', LAT, 'Hammer Curl', 'Incline DB Curl', 'Reverse Pec Deck');

  it('his pull day: the rear delts are fourth, the curls close the day', () => {
    const out = rearDeltBeforeCurls(PULL, ['piept', 'spate', 'umeri']);
    expect(names(out)).toEqual(['Lat Pulldown', 'Chest-Supported Row', LAT, 'Reverse Pec Deck', 'Hammer Curl', 'Incline DB Curl']);
    expect(rearDeltBeforeCurls(out, [])).toBe(out);
  });

  it('an arms focus keeps its curls first', () => {
    expect(rearDeltBeforeCurls(PULL, ['biceps', 'triceps', 'umeri'])).toBe(PULL);
  });

  it('a day without back work, or a lateral raise, does not move', () => {
    const arms = ex('Hammer Curl', 'Cable Triceps Kickback Rope', 'Reverse Pec Deck');
    expect(rearDeltBeforeCurls(arms, [])).toBe(arms);
    const lateral = ex('Lat Pulldown', 'Hammer Curl', 'DB Lateral Raise');
    expect(rearDeltBeforeCurls(lateral, [])).toBe(lateral);
  });
});

describe('the shrug after the curls (founder 2026-12-23: it tires the grip without straps)', () => {
  it('his pull day of 23.12: the shrug goes behind the last curl, the rest keeps its order', () => {
    const day = ex('Lat Pulldown', 'Chest-Supported Row', LAT, 'DB Shrug', 'Reverse Pec Deck', 'Hammer Curl', 'Bayesian Curl');
    const out = shrugAfterCurls(day);
    expect(names(out)).toEqual(['Lat Pulldown', 'Chest-Supported Row', LAT, 'Reverse Pec Deck', 'Hammer Curl', 'Bayesian Curl', 'DB Shrug']);
    expect(shrugAfterCurls(out)).toBe(out);
  });

  it('what follows the curls stays behind it', () => {
    const day = ex('Lat Pulldown', 'BB Shrug', 'Hammer Curl', 'Cable Crunch Kneeling');
    expect(names(shrugAfterCurls(day))).toEqual(['Lat Pulldown', 'Hammer Curl', 'BB Shrug', 'Cable Crunch Kneeling']);
  });

  it('no curls, or no shrug: nothing moves', () => {
    const noCurls = ex('Lat Pulldown', 'DB Shrug', 'Reverse Pec Deck');
    expect(shrugAfterCurls(noCurls)).toBe(noCurls);
    const noShrug = ex('Lat Pulldown', 'Hammer Curl');
    expect(shrugAfterCurls(noShrug)).toBe(noShrug);
  });
});

describe('the calves close the leg work (founder 2026-12-22)', () => {
  // His planned leg day of 28.12.
  const LEGDAY = ex('Barbell Back Squat (High Bar)', 'Romanian Deadlift', 'Leg Extension', 'Seated Calf Raise Machine',
    'Hip Abduction Machine', 'Leg Press Calf Raise');

  it('his leg day: abduction, then both calf lifts, straight knee first', () => {
    const out = calvesCloseLegs(LEGDAY, ['piept', 'spate', 'umeri']);
    expect(names(out)).toEqual(['Barbell Back Squat (High Bar)', 'Romanian Deadlift', 'Leg Extension', 'Hip Abduction Machine',
      'Leg Press Calf Raise', 'Seated Calf Raise Machine']);
    expect(calvesCloseLegs(out, [])).toBe(out);
  });

  it('core work stays after the calves', () => {
    const list = ex('Leg Press', 'Seated Calf Raise Machine', 'Leg Curl', 'Cable Crunch Kneeling');
    expect(names(calvesCloseLegs(list, []))).toEqual(['Leg Press', 'Leg Curl', 'Seated Calf Raise Machine', 'Cable Crunch Kneeling']);
  });

  it('weak calves keep their place; a legs focus still closes with them', () => {
    expect(calvesCloseLegs(LEGDAY, ['gambe'])).toBe(LEGDAY);
    expect(names(calvesCloseLegs(LEGDAY, ['fese', 'picioare-quads', 'gambe'])).at(-1)).toBe('Seated Calf Raise Machine');
  });

  it('nothing to move: no calves, or no other leg lift', () => {
    const noCalves = ex('Leg Press', 'Leg Curl');
    expect(calvesCloseLegs(noCalves, [])).toBe(noCalves);
    const push = ex('Flat Chest Press Machine', 'Seated Calf Raise Machine', 'DB Lateral Raise');
    expect(calvesCloseLegs(push, [])).toBe(push);
  });
});
