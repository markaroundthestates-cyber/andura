// dp_drift_strength_held_v1: hard sets at the end of a double progression are progress,
// not under-recovery, so they do not vote for a whole-body reactive deload (probe sim12w).
import { describe, it, expect, beforeEach } from 'vitest';
import { detectSubRecoveryDrift } from '../dp/subRecoveryDrift.js';
import { DP } from '../dp.js';

const DAY = 86400000;
const NOW = Date.UTC(2026, 8, 24, 18);
/** Newest-first rows from sessions given oldest-first: { ago, sets: [[w, reps, rpe], ...] }. */
const lift = (ex, sessions) => sessions.flatMap(({ ago, sets }) => sets.map(([w, reps, rpe], k) => ({
  ex, w, reps: String(reps), rpe, session: NOW - ago * DAY, ts: NOW - ago * DAY + k * 180000,
}))).sort((a, b) => b.ts - a.ts);
const verdict = (byEx, e1 = (w, r, rpe, ex) => DP.e1RMForSet(w, r, rpe, ex)) => detectSubRecoveryDrift(byEx, NOW, e1);
const flags = (o) => localStorage.setItem('_devFlags', JSON.stringify(o));
beforeEach(() => localStorage.clear());

const RDL = 'Romanian Deadlift', CALF = 'Leg Press Calf Raise';
const progressing = {
  [RDL]: lift(RDL, [
    { ago: 17, sets: [[130, 8, 6.5], [130, 9, 7.5], [130, 8, 7.5]] },
    { ago: 10, sets: [[130, 10, 7.5], [130, 10, 7.5], [130, 9, 7.5]] },
    { ago: 3, sets: [[130, 11, 8.5]] },
  ]),
  [CALF]: lift(CALF, [
    { ago: 13, sets: [[160, 11, 7.5], [160, 11, 7.5], [160, 10, 7.5]] },
    { ago: 6, sets: [[160, 12, 7.5], [160, 12, 7.5], [160, 12, 7.5]] },
    { ago: 3, sets: [[160, 12, 7.5], [160, 12, 7.5], [160, 12, 8.5]] },
  ]),
};
const declining = {
  [RDL]: lift(RDL, [
    { ago: 17, sets: [[130, 10, 7.5], [130, 10, 7.5]] },
    { ago: 10, sets: [[130, 10, 7.5], [130, 9, 8.5]] },
    { ago: 3, sets: [[130, 9, 8.5], [130, 9, 8.5]] },
  ]),
  [CALF]: lift(CALF, [
    { ago: 13, sets: [[160, 12, 7.5], [160, 12, 7.5]] },
    { ago: 6, sets: [[160, 12, 7.5], [160, 11, 8.5]] },
    { ago: 3, sets: [[160, 11, 8.5], [160, 11, 8.5]] },
  ]),
};

describe('sub-recovery drift', () => {
  it('two lifts that gained reps until the load got hard do not deload the body', () => {
    flags({ dp_drift_strength_held_v1: false });
    expect(verdict(progressing).systemic).toBe(true);
    flags({});
    expect(verdict(progressing).systemic).toBe(false);
  });
  it('harder sets with fewer reps on two lifts still do', () => {
    expect(verdict(declining).systemic).toBe(true);
  });
  it('without the e1RM read (a cut) the ratings decide alone, as before', () => {
    expect(verdict(progressing, null).systemic).toBe(true);
  });
});
