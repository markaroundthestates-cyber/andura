import { describe, it, expect } from 'vitest';
import { latIsoBeforeCurls } from '../schedule/latIsoOrder.js';

const ex = (...names) => names.map((name) => ({ name, sets: 2 }));
const names = (list) => list.map((e) => e.name);
const LAT = 'Straight-Arm Lat Pulldown';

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
