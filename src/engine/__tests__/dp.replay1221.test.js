// Founder replay 2026-12-21 — his REAL sets from the account dump (MyGym Domnesti,
// phase CUT). Read-only replay found three weight-rec bugs; each block pins one flag
// ON vs OFF on the exact rows, so the OFF arm documents the bug and the ON arm the fix.
//   dp_cut_floor_e1rm_v1 — the cut PR-floor read a [15,20] range he never trains in
//                          (Leg Curl / Leg Extension at 8-12) → floor 0, protected nothing
//   dp_session_top_anchor_v1 — the rec anchored on the LAST logged set: a back-off after
//                          an ego jump (RDL 90x7 after 120x3) or a lighter back-off set
//   dp_note_matches_kg_v1 — the note was composed before calibration / the PR-floor moved
//                          the kg (RDL 100 shown under "90 kg × 7")

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { DP } from '../dp.js';
import { lastSessionTop } from '../dp/followRecent.js';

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
  'Romanian Deadlift': { kgFactor: 1.0165803088905903, n: 20 },
  'Reverse Pec Deck': { kgFactor: 1.0548916717160868, n: 43 },
  'Machine Shoulder Press': { kgFactor: 0.9570769471823519, n: 97 },
  'Leg Curl': { kgFactor: 1.044590398438569, n: 14 },
  'Leg Extension': { kgFactor: 1.032676583516869, n: 16 },
};
// His learned Reverse Pec Deck rungs (dp-equipment-obs / dp-equipment-ladder, dump 2026-12-21).
const OBS = { 'Reverse Pec Deck': { loads: [18, 24, 30, 32, 41, 50, 54, 59, 77] } };
const LADDER = { 'Reverse Pec Deck': { max: 77, min: 18, modalGaps: 2, n: 9, nDistinct: 9, step: 6 } };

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
  localStorage.setItem('dp-equipment-obs', JSON.stringify(OBS));
  localStorage.setItem('dp-equipment-ladder', JSON.stringify(LADDER));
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

  it('flag OFF: the legacy cut floor is 0 and Leg Extension stays at 84 (anchor off too: it lifts 93 on its own)', () => {
    flags({ dp_cut_floor_e1rm_v1: false, dp_session_top_anchor_v1: false });
    seed(legExt);
    expect(smart(LE).kg).toBe(84);
  });
});

const RDL = 'Romanian Deadlift';
const rdl = [
  set(RDL, 100, 8, P, 11, 18, 0), set(RDL, 100, 5, P, 11, 18, 1), set(RDL, 60, 8, P, 11, 18, 2),
  set(RDL, 90, 12, P, 12, 4, 0), set(RDL, 120, 3, G, 12, 4, 1), set(RDL, 90, 7, P, 12, 4, 2),
];

const MSP = 'Machine Shoulder Press';
const shoulder = [
  set(MSP, 60, 8, P, 12, 7, 0), set(MSP, 80, 3, G, 12, 7, 1), set(MSP, 60, 8, P, 12, 7, 2), set(MSP, 60, 6, P, 12, 7, 3),
  set(MSP, 50, 6, P, 12, 15, 0), set(MSP, 40, 10, P, 12, 15, 1), set(MSP, 40, 11, P, 12, 15, 2),
  set(MSP, 60, 8, P, 12, 18, 0), set(MSP, 60, 7, P, 12, 18, 1), set(MSP, 50, 8, P, 12, 18, 2),
];

const RPD = 'Reverse Pec Deck';
const rpd = [
  set(RPD, 54, 10, P, 9, 24, 0),
  set(RPD, 41, 12, P, 12, 5, 0), set(RPD, 50, 9, P, 12, 5, 1),
  set(RPD, 50, 10, P, 12, 8, 0), set(RPD, 50, 9, P, 12, 8, 1),
  set(RPD, 50, 9, P, 12, 14, 0), set(RPD, 50, 10, P, 12, 14, 1),
  set(RPD, 50, 12, P, 12, 17, 0), set(RPD, 50, 11, P, 12, 17, 1),
  set(RPD, 77, 5, G, 12, 21, 0), set(RPD, 50, 12, P, 12, 21, 1),
];

describe('Anchor — the last session top working set, not the last logged set', () => {
  it('RDL 12-04 (90x12, 120x3 greu, 90x7): anchors on 90x12, not the 90x7 back-off', () => {
    seed(rdl);
    const s = DP.getState(RDL);
    expect([s.lastW, s.lastReps]).toEqual([90, 12]);
  });

  it('Machine Shoulder Press 12-18 (60x8, 60x7, 50x8): anchors on 60x8, not the 50 back-off', () => {
    seed(shoulder);
    const s = DP.getState(MSP);
    expect([s.lastW, s.lastReps]).toEqual([60, 8]);
  });

  it('Machine Shoulder Press 12-07: the failed 80x3 ego set is never the anchor', () => {
    seed(shoulder.slice(0, 4));
    expect(DP.getState(MSP).lastW).toBe(60);
  });

  it('Reverse Pec Deck 12-21: the failed 77x5 does not lift the cut calibration cap (50, not 54)', () => {
    seed(rpd);
    expect(DP.getState(RPD).lastW).toBe(50);
    expect(lastSessionTop([...rpd].reverse(), 12)).toBe(50); // the cap calibration may lift to (was 77 → rec 54)
  });

  it('flag OFF: the legacy anchor is the last logged set (RDL 90x7, shoulder 50x8)', () => {
    flags({ dp_session_top_anchor_v1: false });
    seed(rdl);
    expect([DP.getState(RDL).lastW, DP.getState(RDL).lastReps]).toEqual([90, 7]);
    seed(shoulder);
    expect(DP.getState(MSP).lastW).toBe(50);
  });
});

const SC = 'Seated Calf Raise Machine';
const calf = [
  set(SC, 100, 9, P, 10, 23, 0), set(SC, 100, 9, P, 10, 23, 1), set(SC, 100, 9, P, 10, 23, 2),
  set(SC, 95, 9, P, 11, 8, 0), set(SC, 100, 8, P, 11, 8, 1),
  set(SC, 90, 10, P, 11, 14, 0), set(SC, 120, 7, P, 11, 14, 1),
  set(SC, 70, 10, P, 11, 18, 0), set(SC, 90, 9, P, 11, 18, 1),
  set(SC, 95, 9, P, 11, 25, 0), set(SC, 75, 10, P, 11, 25, 1), set(SC, 100, 8, P, 11, 25, 2),
  set(SC, 100, 8, P, 12, 4, 0), set(SC, 50, 17, P, 12, 4, 1),
];
/** the last "N kg" the note names — the load it tells him to lift */
const noteKg = (r) => Number([...String(r.progressionNote).matchAll(/([\d.]+) kg/g)].pop()?.[1]);

describe('Note — its numbers match the final kg', () => {
  it('Seated Calf 12-11: calibration (x0.963) moved 100 to 95 after the note said 100', () => {
    localStorage.setItem('dp-cal-factors', JSON.stringify({ [SC]: { kgFactor: 0.9626984854317997, n: 13 } }));
    seed(calf);
    const r = DP.getSmartRecommendation(SC, 85, null, at(12, 11, 7), 'normala', [], { sex: 'm', energyPhase: 'CUT' });
    expect(r.kg).toBe(95);
    expect(noteKg(r)).toBe(95);
    expect(r.progressionNote).toBe('Ultima data: 100 kg × 8 reps · azi 95 kg × 9.');
  });

  it('RDL 12-20 (anchor fix off): 100 kg shown with "Ultima data: 90 kg × 7" now names 100', () => {
    flags({ dp_session_top_anchor_v1: false });
    seed(rdl);
    const r = DP.getSmartRecommendation(RDL, 85, null, at(12, 20, 7), 'normala', [], { sex: 'm', energyPhase: 'CUT' });
    expect(r.kg).toBe(100);
    expect(noteKg(r)).toBe(100);
  });

  it('the reason survives the rewrite: whyReason.ts picks its copy from it', () => {
    seed(legCurl);
    const spy = vi.spyOn(DP, 'recommend').mockReturnValue({ kg: 91, repsTarget: 10, status: 'MAINTAIN', progressionNote: 'In definire mentinem 82 kg la nivelul tau · nu fortam un PR nou acum.' });
    const r = smart(LC);
    spy.mockRestore();
    expect(noteKg(r)).toBe(r.kg);
    expect(r.progressionNote).toMatch(/^In definire · Ultima data: 82 kg × 12 reps · azi 91 kg/);
  });

  it('flag OFF: the stale note stays (documents the bug)', () => {
    flags({ dp_session_top_anchor_v1: false, dp_note_matches_kg_v1: false });
    seed(rdl);
    const r = DP.getSmartRecommendation(RDL, 85, null, at(12, 20, 7), 'normala', [], { sex: 'm', energyPhase: 'CUT' });
    expect([r.kg, r.progressionNote]).toEqual([100, 'Ultima data: 90 kg × 7 reps · tintim 8 astazi.']);
  });
});
