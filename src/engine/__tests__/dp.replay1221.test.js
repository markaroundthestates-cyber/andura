// Founder replay 2026-12-21 — his REAL sets from the account dump (MyGym Domnesti,
// phase CUT). Read-only replay found three weight-rec bugs; each block pins one flag
// ON vs OFF on the exact rows, so the OFF arm documents the bug and the ON arm the fix.
//   dp_cut_floor_e1rm_v1 — the cut PR-floor read a [15,20] range he never trains in
//                          (Leg Curl / Leg Extension at 8-12) → floor 0, protected nothing

import { describe, it, expect, beforeEach } from 'vitest';
import { DP } from '../dp.js';

const P = 7.5; // potrivit
const G = 8.5; // greu
const U = 6.5; // usor
const at = (m, d, h = 7) => Date.UTC(2026, m - 1, d, h, 0, 0);
const NOW = at(12, 23, 6);

const flags = (o) => localStorage.setItem('_devFlags', JSON.stringify(o));
const seed = (rows) => localStorage.setItem('logs', JSON.stringify(rows));
const set = (ex, w, reps, rpe, m, d, i = 0) => ({ ex, w, kg: w, reps, rpe, ts: at(m, d) + i * 180000, date: `2026-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` });

// His MyGym Domnesti stacks (dp-gyms, dump 2026-12-21).
const MYGYM = {
  activeId: 'gym_mygym_domnesti',
  gyms: {
    gym_mygym_domnesti: {
      id: 'gym_mygym_domnesti',
      name: 'MyGym Domnesti',
      stacks: {
        bailib_stack: [4.5, 11, 18, 25, 32, 39, 45, 52, 59, 66, 73, 79, 86, 93, 100, 107, 113, 120, 127, 134],
        dumbbell: [8, 9, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32, 34, 36, 38, 40, 42, 44, 46, 48, 50],
        leg_curl: [64, 73, 82, 91, 100, 109, 118, 127],
        leg_extension: [14, 20, 29, 39, 48, 57, 66, 75, 84, 93, 102, 111, 120, 129],
        matrix_cable: [4.5, 9, 14, 18, 23, 27, 32, 36, 41, 45, 50, 54, 59, 64, 68, 73, 77, 82, 86, 91],
      },
    },
  },
};
// His learned calibration factors (dp-cal-factors, dump 2026-12-21).
const CAL = {
  'Leg Curl': { kgFactor: 1.044590398438569, n: 14 },
  'Leg Extension': { kgFactor: 1.032676583516869, n: 16 },
};

const LE = 'Leg Extension';
const legExt = [
  set(LE, 93, 9, P, 11, 14, 0), set(LE, 111, 8, P, 11, 14, 1),
  set(LE, 111, 6, G, 11, 18, 0), set(LE, 93, 9, P, 11, 18, 1),
  set(LE, 84, 10, P, 12, 4, 0), set(LE, 93, 9, P, 12, 4, 1), set(LE, 93, 9, P, 12, 4, 2),
  set(LE, 84, 9, P, 12, 11, 0), set(LE, 84, 9, P, 12, 11, 1),
  set(LE, 93, 11, P, 12, 20, 0), set(LE, 93, 8, G, 12, 20, 1), set(LE, 84, 8, P, 12, 20, 2),
];

const LC = 'Leg Curl';
const legCurl = [
  set(LC, 118, 9, P, 11, 14, 0), set(LC, 118, 6, P, 11, 14, 1), set(LC, 109, 8, P, 11, 14, 2),
  set(LC, 109, 8, P, 11, 18, 0), set(LC, 100, 8, P, 11, 18, 1),
  set(LC, 91, 9, P, 11, 25, 0), set(LC, 91, 8, P, 11, 25, 1), set(LC, 91, 7, P, 11, 25, 2), set(LC, 82, 8, P, 11, 25, 3),
  set(LC, 82, 12, P, 12, 4, 0), set(LC, 91, 10, P, 12, 4, 1),
  set(LC, 82, 12, P, 12, 11, 0), set(LC, 91, 9, P, 12, 11, 1), set(LC, 82, 11, P, 12, 11, 2),
  set(LC, 73, 12, U, 12, 20, 0), set(LC, 82, 12, U, 12, 20, 1),
];

const smart = (ex) => DP.getSmartRecommendation(ex, 85, null, NOW, 'normala', [], { sex: 'm', energyPhase: 'CUT' });

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('dp-gyms', JSON.stringify(MYGYM));
  localStorage.setItem('dp-cal-factors', JSON.stringify(CAL));
  localStorage.setItem('phase-override', JSON.stringify('CUT'));
});

describe('Cut PR-floor — derived from e1RM, not from a rep range he never trains in', () => {
  it('Leg Extension: 93x11 two days ago is a floor in the cut (was 84, floor 0)', () => {
    seed(legExt);
    expect(DP.getPhaseAwareRepRange(LE, true)).toEqual([15, 20]);
    expect(DP._demonstratedWorkingW(LE, 15)).toBe(0); // the old cut floor: nothing at 15+ reps
    expect(smart(LE).kg).toBe(93);
  });

  it('Leg Curl: the floor never lifts past his last session top (82), even though e1RM says ~89', () => {
    seed(legCurl);
    expect(smart(LC).kg).toBe(82);
  });

  it('flag OFF: the legacy cut floor is 0 and Leg Extension stays at 84', () => {
    flags({ dp_cut_floor_e1rm_v1: false });
    seed(legExt);
    expect(smart(LE).kg).toBe(84);
  });
});
