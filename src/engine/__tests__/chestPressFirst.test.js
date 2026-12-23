// dp_chest_iso_after_all_presses_v1 (plan check 2026-12-23): with dumbbells and a refused shoulder press
// the push day opened with the fly and did the push-ups third.
import { describe, expect, it } from 'vitest';
import { chestIsoAfterPress, chestPressFirst } from '../schedule/bigMuscleIsoOrder.js';

const ex = (...names) => names.map((name) => ({ name, sets: 3 }));
const names = (list) => list.map((e) => e.name);

describe('no chest fly ahead of a chest press', () => {
  it('push-ups move ahead of the fly; same exercises and sets', () => {
    const PUSH = ex('DB Fly', 'DB Lying Triceps Extension', 'Push-up', 'Diamond Push-up', 'DB Lateral Raise');
    const out = chestPressFirst(PUSH);
    expect(names(out)).toEqual(['Push-up', 'DB Fly', 'DB Lying Triceps Extension', 'Diamond Push-up', 'DB Lateral Raise']);
    expect(chestPressFirst(out)).toBe(out);
    expect(names(chestIsoAfterPress(PUSH, []))[0]).toBe('DB Fly'); // the older rule alone
  });

  it('nothing to move: the presses already lead, or there is no fly, or no press', () => {
    for (const list of [ex('Flat Chest Press Machine', 'Pec Deck / Cable Fly', 'DB Lateral Raise'),
      ex('Push-up', 'DB Lateral Raise'), ex('DB Fly', 'DB Lateral Raise')]) expect(chestPressFirst(list)).toBe(list);
  });
});
