// ══ BACK LOAD — the lifts a tired back or a missed rep makes dangerous (dp_session_back_load_v1) ══
// (safety review 2026-12-24). A bar squat, a heavy hinge and an unsupported row each load the lower
// back; a bar bench ends on the chest. The session rules (schedule/sessionSafety.js), the test set
// (activeProbing.js) and the strength reps (strengthBand.js) all read the kinds from here.

import { getExerciseMetadata } from '../exerciseLibrary.js';
import { isUnsupportedRow } from '../movementExclusion.js';
import { failRisk } from './failRisk.js';

const HINGE_RE = /deadlift|\brdl\b|good.?morning|rack pull/i;
const typeOf = (/** @type {string} */ n) => getExerciseMetadata(n)?.equipment_type;

/** A squat with a free bar on the back or in front. @param {string} n @returns {boolean} */
export const isBarSquat = (n) => /squat/i.test(n) && typeOf(n) === 'barbell';

/** A deadlift, Romanian deadlift or good morning with a real load. @param {string} n @returns {boolean} */
export const isHeavyHinge = (n) => HINGE_RE.test(n) && !['bodyweight', 'band'].includes(typeOf(n) ?? '');

/** A press lying under a free bar. @param {string} n @returns {boolean} */
export function isBarBench(n) {
  const lift = getExerciseMetadata(n);
  return lift?.equipment_type === 'barbell' && lift.tier === 1
    && ['piept', 'triceps'].includes(lift.muscle_target_primary) && failRisk(n) === 'trapped';
}

/** No all-out set here: a failed rep traps him under the bar, or his back pays. @param {string} n @returns {boolean} */
export const noTestSet = (n) => isHeavyHinge(n) || isUnsupportedRow(n)
  || (typeOf(n) === 'barbell' && failRisk(n) === 'trapped');
