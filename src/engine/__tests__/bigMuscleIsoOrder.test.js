import { describe, it, expect } from 'vitest';
import { isolationBeforeArms } from '../schedule/bigMuscleIsoOrder.js';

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
