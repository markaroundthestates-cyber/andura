// A new user's first load on lifts far lighter than their movement pattern (audit 2026-12-22).
import { describe, it, expect, beforeEach } from 'vitest';
import { DP } from '../../dp.js';
import { DB } from '../../../db.js';
import { isBodyweightExercise, bodyweightFraction } from '../../bodyweightLoad.js';

const WOMAN = { bodyweightKg: 66, sex: 'f', experience: 'beginner', age: 30 };
const MAN = { bodyweightKg: 82, sex: 'm', experience: 'intermediate', age: 35 };
const seed = (ex, who) => DP.coldStartPopulationSeed(ex, 12, who).kg;
const flags = (on) => localStorage.setItem('_devFlags', JSON.stringify({ dp_coldstart_light_lifts_v1: on }));

beforeEach(() => localStorage.clear());

describe('first load on light lifts', () => {
  it.each([
    ['Y Raise', 3, 6],
    ['Cable Glute Kickback', 8.75, 17.5],
    ['Pallof Press Cable Standing', 7.5, 15],
    ['Seated Calf Raise Machine', 30, 70],
    ['Walking Lunge', 8, 20],
    // Reachable only by picking them from the library.
    ['DB Front Raise', 4, 8],
    ['Y-T-W Raise', 2, 5],
    ['Single-Arm Cable Glute Kickback', 8.75, 17.5],
    ['Standing Cable Hip Abduction', 7.5, 15],
    ['Cable Hip Extension', 9, 20],
    ['Pallof Press Half-Kneeling', 7.5, 15],
    ['DB Kickback Standing', 4, 7],
  ])('%s opens at a load a coach would give', (ex, woman, man) => {
    expect(seed(ex, WOMAN)).toBeLessThanOrEqual(woman);
    expect(seed(ex, MAN)).toBeLessThanOrEqual(man);
    expect(seed(ex, WOMAN)).toBeGreaterThan(0);
    expect(seed(ex, MAN)).toBeGreaterThan(seed(ex, WOMAN));
  });

  it('a cuff rotation opens on the first pins for everyone', () => {
    for (const ex of ['External Rotation Cable', 'Internal Rotation Cable']) {
      for (const who of [WOMAN, MAN]) expect(seed(ex, who)).toBeLessThanOrEqual(5);
    }
  });

  it('the crossover opens like the cable fly it is, not like a press', () => {
    for (const who of [WOMAN, MAN]) expect(seed('Cable Crossover High-to-Low', who)).toBeLessThanOrEqual(seed('Cable Fly', who) + 2.5);
  });

  it('one arm opens near half of two, and a dumbbell stays per hand', () => {
    expect(seed('Single-Arm Cable Row', MAN)).toBeLessThanOrEqual(seed('Cable Row', MAN) * 0.65);
    flags(false);
    const before = seed('DB Row', MAN);
    flags(true);
    expect(seed('DB Row', MAN)).toBe(before);
  });

  it('the other lifts keep their load', () => {
    const others = ['Leg Press', 'Lat Pulldown', 'Romanian Deadlift', 'DB Lateral Raise', 'Hip Thrust', 'Standing Calf Raise Machine'];
    const now = others.map((ex) => seed(ex, MAN));
    flags(false);
    expect(others.map((ex) => seed(ex, MAN))).toEqual(now);
  });

  it('also when the load comes from another lift', () => {
    const ts = Date.now() - 86_400_000;
    DB.set('logs', [{ ex: 'Standing Calf Raise Machine', w: 100, reps: 12, rpe: 7.5, set: 1, ts, date: new Date(ts).toLocaleDateString('ro-RO') }]);
    const now = DP.coldStartTransfer('Seated Calf Raise Machine', 12);
    flags(false);
    const before = DP.coldStartTransfer('Seated Calf Raise Machine', 12);
    expect(before).not.toBeNull();
    expect(now.kg).toBeLessThan(before.kg * 0.75);
  });

  it('the ab wheel and the captain chair carry no plates', () => {
    for (const ex of ['Ab Wheel Rollout', 'Captains Chair Leg Raise']) {
      expect(isBodyweightExercise(ex)).toBe(true);
      expect(bodyweightFraction(ex)).toBe(0);
    }
  });
});
