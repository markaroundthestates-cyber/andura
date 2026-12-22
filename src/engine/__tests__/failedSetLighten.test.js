// dp_failed_set_lighten_v1 (2026-12-22, probe edge1222) — a set that failed (3 of 8, greu)
// kept its kg for the next set, while a set that only felt hard was lightened.
import { describe, it, expect, beforeEach } from 'vitest';
import { DEV_FLAGS_KEY } from '../../util/featureFlags.js';
import { DP } from '../dp.js';
import { upsertGym, setActiveGym } from '../dp/gymProfile.js';

const EX = 'Hack Squat Machine';
/** @param {number} kg @param {number} target @param {number} did */
const after = (kg, target, did) => DP.checkInSessionAdjust(EX, [10], [did], {
  recKg: kg, recReps: target, loggedKg: kg, setIdx: 1, wasManualOverride: did !== target,
});

describe('dp_failed_set_lighten_v1', () => {
  beforeEach(() => {
    localStorage.clear();
    upsertGym({ id: 'home', name: 'home', stacks: { leg_machine_heavy: [35, 45, 55, 65, 75, 85] } });
    setActiveGym('home');
  });

  it('a failed set is followed by a lighter one', () => {
    expect(after(75, 8, 3)).toMatchObject({ adjust: true, dir: 'down', newKg: 65 });
  });

  it('on the lightest pin the next set asks for the reps he did', () => {
    expect(after(35, 8, 2)).toMatchObject({ adjust: true, dir: 'down', newReps: 2, holdKg: 35 });
  });

  it('flag off: same kg after a failure, more reps than he did on the lightest pin', () => {
    localStorage.setItem(DEV_FLAGS_KEY, JSON.stringify({ dp_failed_set_lighten_v1: false }));
    expect(after(75, 10, 3).newKg).toBeUndefined();
    expect(after(35, 8, 2).newReps).toBe(6);
  });
});
