// ══ BAR READY — a barbell lift waits until its empty bar is a load he can train with ═══
// (dp_bar_ready_v1, founder 2026-12-23). A barbell cannot be lighter than its bar: a beginner woman
// got the overhead press at 20 kg when her load for those reps was about 14. The slot takes a machine,
// Smith or dumbbell lift of the same movement and muscle whose own lightest load fits; what she
// lifts there says when the bar opens. A bar lift he has done, or said yes to, stays his.

import { EXERCISE_METADATA, getExerciseMetadata } from '../exerciseLibrary.js';
import { consensusScore } from '../exerciseConsensus.js';
import { suggestStartWeight } from '../coldStartGuidelines.js';
import { CAREFUL_SHARE, failRisk } from './failRisk.js';
import { easierThan, lightest } from './tooHeavyFloor.js';

/** With only a bar in the gym, per muscle: a failed rep of these is a knee on the floor. @type {Record<string, string[]>} */
const NO_LOAD = {
  piept: ['Incline Push-up', 'Knee Push-up', 'Push-up'],
  umeri: ['Pike Push-up'],
  triceps: ['Diamond Push-up'],
  'picioare-quads': ['Bodyweight Squat'],
};

/**
 * @typedef {{ bodyweightKg: number|null, sex: string|null, experience: string, age: number|null }} BarProfile
 */

/**
 * The load worked out for a lift never done, before any pin or bar rounds it.
 * @param {any} DP @param {string} ex @param {number} reps @param {BarProfile} profile @returns {number}
 */
function workedOut(DP, ex, reps, profile) {
  return DP.coldStartTransfer(ex, reps, profile.sex)?.raw ?? DP.coldStartPopulationSeed(ex, reps, profile)?.raw
    ?? suggestStartWeight(ex, profile.experience, profile);
}

/**
 * May the coach pick this lift? False only for a barbell lift he never did whose empty bar is over
 * his load for `reps`, with the margin of a careful first load.
 * @param {any} DP @param {string} ex @param {number} reps @param {BarProfile} profile @returns {boolean}
 */
export function barFits(DP, ex, reps, profile) {
  if (getExerciseMetadata(ex)?.equipment_type !== 'barbell' || DP.getLogs(ex, 1).length > 0) return true;
  return workedOut(DP, ex, reps, profile) * CAREFUL_SHARE >= lightest(ex) - 1e-9;
}

/**
 * Each barbell lift whose bar is too heavy gives its slot, with its sets, to a lift that fits.
 * None fits: under a bar that would beat him, another loaded lift of the muscle, or with only a bar
 * in the gym a push-up or a squat without load; else the bar stays, at its lightest. Same array when every bar fits.
 * @template {{name: string}} T
 * @param {any} DP @param {ReadonlyArray<T>} exercises
 * @param {{ profile: BarProfile, repsOf: (name: string) => number, allowed: (name: string) => boolean, chosen?: ReadonlySet<string> }} o
 * @returns {ReadonlyArray<T>}
 */
export function onReadyBars(DP, exercises, { profile, repsOf, allowed, chosen }) {
  const taken = new Set(exercises.map((e) => e.name));
  /** @type {ReadonlyArray<T>} */
  let out = exercises;
  exercises.forEach((e, i) => {
    const reps = repsOf(e.name);
    if (chosen?.has(e.name) || barFits(DP, e.name, reps, profile)) return;
    const kg = workedOut(DP, e.name, reps, profile);
    const free = (/** @type {string} */ n) => !taken.has(n) && allowed(n);
    const fits = (/** @type {string} */ n) => free(n) && barFits(DP, n, repsOf(n), profile);
    const to = easierThan(e.name, kg * (1 + reps / 30), { minReps: repsOf, allowed: fits })[0]
      ?? (failRisk(e.name) === 'trapped' && kg < lightest(e.name) ? sameMuscle(e.name, (n) => fits(n) && workedOut(DP, n, repsOf(n), profile) >= lightest(n), free) : undefined);
    if (!to) return;
    taken.add(to);
    out = out.map((x, j) => (j === i ? { ...x, name: to } : x));
  });
  return out;
}

/** @param {string} ex @param {(name: string) => boolean} fits @param {(name: string) => boolean} free @returns {string|undefined} */
function sameMuscle(ex, fits, free) {
  const muscle = getExerciseMetadata(ex)?.muscle_target_primary ?? '';
  const loaded = Object.keys(EXERCISE_METADATA).filter((n) => {
    const m = EXERCISE_METADATA[n];
    return m.status === 'CORE_AUTO' && m.muscle_target_primary === muscle && !['bodyweight', 'band'].includes(m.equipment_type) && fits(n);
  });
  return loaded.sort((a, b) => consensusScore(b) - consensusScore(a) || a.localeCompare(b))[0] ?? NO_LOAD[muscle]?.find(free);
}
