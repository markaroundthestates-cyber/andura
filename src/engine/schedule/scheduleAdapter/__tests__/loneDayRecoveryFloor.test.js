// dp_lone_day_recovery_floor_v1 + dp_lone_day_mev_delivery_v1 — a group trained once a
// week ends the week at MEV. Values from the founder's real week (probe wk1221, Sunday
// 2026-12-27, focus upper, CUT, legs only on Sunday): budget after makeup quads 8 /
// hams 6 / glutes 6 / calves 8; quads 'partial' 7 days after his last leg day → plain cut
// quads 6.4; upper groups trained twice (spate partial on Monday: 10.3 → 8.24).

import { describe, it, expect } from 'vitest';
import {
  floorLoneDayRecoveryCut,
  loneDayFlooredState,
  fillLoneDayMev,
} from '../loneDayRecoveryFloor.js';
import { insideRecoveryHours } from '../../../muscleRecovery.js';
import { isEnabled } from '../../../../util/featureFlags.js';

const TRUE_FREQ = { piept: 2, umeri: 2, triceps: 2, spate: 2, biceps: 2, 'picioare-quads': 1, 'picioare-hamstrings': 1, fese: 1, gambe: 1, core: 1 };
const PRE_CUT = { quads: 8, hamstrings: 6, glutes: 6, calves: 8, back: 10.3, abs: 6.8 };
const CUT = { quads: 6.4, hamstrings: 6, glutes: 6, calves: 8, back: 8.24, abs: 6.8 };

describe('floorLoneDayRecoveryCut', () => {
  it('flags are on by default', () => {
    expect(isEnabled('dp_lone_day_recovery_floor_v1')).toBe(true);
    expect(isEnabled('dp_lone_day_mev_delivery_v1')).toBe(true);
  });

  it('a once-a-week group cut under MEV goes back to MEV (quads 6.4 → 8)', () => {
    expect(floorLoneDayRecoveryCut(PRE_CUT, CUT, TRUE_FREQ).quads).toBe(8);
  });

  it('a twice-a-week group keeps its cut (the later day makes it up)', () => {
    expect(floorLoneDayRecoveryCut(PRE_CUT, CUT, TRUE_FREQ).back).toBe(8.24);
  });

  it('never above the pre-cut budget, never touches MEV-0 groups', () => {
    const out = floorLoneDayRecoveryCut({ ...PRE_CUT, quads: 5 }, { ...CUT, quads: 4 }, TRUE_FREQ);
    expect(out.quads).toBe(5);
    expect(out.abs).toBe(6.8);
  });

  it('trained again inside its recovery hours → the cut stands (legs Sunday, legs Wednesday)', () => {
    const recent = (ro) => ro === 'picioare-quads';
    expect(floorLoneDayRecoveryCut(PRE_CUT, CUT, TRUE_FREQ, recent).quads).toBe(6.4);
    expect(floorLoneDayRecoveryCut(PRE_CUT, CUT, TRUE_FREQ, () => false).quads).toBe(8);
  });

  it('nothing cut → same object', () => {
    expect(floorLoneDayRecoveryCut(PRE_CUT, PRE_CUT, TRUE_FREQ)).toBe(PRE_CUT);
  });
});

describe('loneDayFlooredState', () => {
  const STATE = { 'picioare-quads': 'partial', 'picioare-hamstrings': 'recovered', spate: 'partial' };

  it('the floored group lands whole (no extra one-set shave): quads partial → recovered', () => {
    const floored = floorLoneDayRecoveryCut(PRE_CUT, CUT, TRUE_FREQ);
    const out = loneDayFlooredState(STATE, CUT, floored);
    expect(out['picioare-quads']).toBe('recovered');
    expect(out.spate).toBe('partial');
  });

  it('nothing floored → same state object', () => {
    expect(loneDayFlooredState(STATE, CUT, CUT)).toBe(STATE);
  });
});

describe('fillLoneDayMev', () => {
  const isoAll = () => true;

  it('calves: two isolations at 3+3 under a day budget of 8 → 4+4 (sets only)', () => {
    const exs = [{ name: 'Leg Press Calf Raise' }, { name: 'Seated Calf Raise Machine' }];
    expect(fillLoneDayMev(exs, [3, 3], 8, 'gambe', isoAll)).toEqual([4, 4]);
  });

  it('never past MEV even with a larger budget, never past 4 sets', () => {
    const exs = [{ name: 'Leg Press Calf Raise' }, { name: 'Seated Calf Raise Machine' }];
    expect(fillLoneDayMev(exs, [3, 3], 8.34, 'gambe', isoAll)).toEqual([4, 4]);
    expect(fillLoneDayMev([{ name: 'Leg Press Calf Raise' }], [3], 8, 'gambe', isoAll)).toEqual([4]);
  });

  it('compounds are not filled: quads squat 5 + Leg Extension 2 → Leg Extension 3', () => {
    const exs = [{ name: 'Barbell Back Squat (High Bar)' }, { name: 'Leg Extension' }];
    expect(fillLoneDayMev(exs, [5, 2], 8, 'picioare-quads', (i) => i === 1)).toEqual([5, 3]);
  });

  it('already at the day budget → same array', () => {
    const counts = [4, 2];
    expect(fillLoneDayMev([{ name: 'a' }, { name: 'b' }], counts, 6, 'fese', isoAll)).toBe(counts);
  });
});

describe('insideRecoveryHours', () => {
  const at = (d, h) => new Date(2026, 11, d, h).getTime();
  const logs = [{ ex: 'Leg Extension', w: 93, reps: 11, ts: at(20, 14) }];

  it('quads (96 h): Wednesday morning after Sunday = inside, the next Saturday = clear', () => {
    expect(insideRecoveryHours(logs, 'picioare-quads', at(23, 8))).toBe(true);
    expect(insideRecoveryHours(logs, 'picioare-quads', at(26, 8))).toBe(false);
  });

  it('never trained → false', () => {
    expect(insideRecoveryHours(logs, 'piept', at(23, 8))).toBe(false);
  });
});
