// ══ MOVEMENT LOAD — same pattern is not the same movement ════════════════════════════════
// classifyPattern files every glute and chest lift with no better name under 'squat' and
// 'benchpress': hip abductions, kickbacks, push-ups and pullovers next to the squat and the bench.
// Whoever reads "same pattern" as "he kept doing this" or "the kg can be carried over" asks here.
//
// The library's force_demand does not tell them apart: Kettlebell Swing, Hyperextension Machine
// and Glute-Ham Raise are 'high', V-Bar Cable Row is 'medium'.

import { getExerciseMetadata } from '../exerciseLibrary.js';
import { musclesForExercise } from '../muscleMap.js';
import { headToBig11 } from '../muscleGroupMap.js';
import { getSimilarityMultiplier } from '../exerciseMapping.js';
import { classifyPattern, MOVEMENT_FAMILY } from './ceiling.js';
import { lightLiftShare, lightLiftTransfer } from './populationPrior.js';
import { isAssisted } from './assistedLift.js';
import { isEnabled } from '../../util/featureFlags.js';

const ACCESSORY_RE = /abduction|adduction|kickback|clamshell|fire hydrant|donkey kick|hip extension|frog pump|bridge (bodyweight|march)|marching|pull-through|pullover|straight-arm|crossover|push-up|swing|hyper|glute-ham|crunch|sit-up|curl|leg extension|calf|scapular|plank|\bwall\b/i;

/** A single-joint, floor or conditioning lift: its kg says nothing about a press, a row or a squat. @param {string} ex */
export const isAccessory = (ex) => ACCESSORY_RE.test(ex);

/**
 * May the first load of `target` be worked out from `src` (dp_transfer_isolation_wall_v1)? Never
 * across accessory and compound: a 24 kg pullover opened the bench at 65 kg, and a 100 kg bench
 * the pullover at 40. A light lift with its own share listed in populationPrior.js is priced already.
 * @param {string} target @param {string} src @returns {boolean}
 */
export function sharesScale(target, src) {
  if (!isEnabled('dp_transfer_isolation_wall_v1')) return true;
  if (!MOVEMENT_FAMILY[classifyPattern(target)] || !MOVEMENT_FAMILY[classifyPattern(src)]) return true;
  return isAccessory(target) === isAccessory(src) || (isAccessory(target) && lightLiftShare(target) < 1);
}

// Presses, a row and a lunge that classifyPattern files with the isolations ('tricep', 'lateral').
const MISFILED_RE = /iso-lateral|lateral lunge|close-grip bench|jm press|floor press|triceps dip/i;
/** A press, row, pull, hinge, squat or thrust, whatever pattern it is filed under. @param {string} ex */
export function isCompound(ex) {
  const p = classifyPattern(ex);
  return MISFILED_RE.test(ex) || (!!MOVEMENT_FAMILY[p] && p !== 'legiso' && !isAccessory(ex));
}

/** Part of the lift's own strength a stand-in must show to have kept it. */
const KEPT_SHARE = 0.8;

/** @param {string} ex */
const type = (ex) => getExerciseMetadata(ex)?.equipment_type;
/** Kg is the whole load, not something added to the body. @param {string} ex */
const isLoaded = (ex) => type(ex) !== 'bodyweight' && type(ex) !== 'band';

/** @param {{ w: number|string, reps: number|string }} r */
const strength = (r) => Number(r.w) * (1 + (parseInt(String(r.reps), 10) || 0) / 30);

/**
 * Which sets of `other` kept the compound `ex` loaded while it was away
 * (dp_return_sibling_loaded_v1): the same movement of the same muscle, another compound, heavy
 * enough once turned into kg of `ex`. Null = no set of it does.
 * @param {string} ex @param {string} other
 * @param {{ w: number|string, reps: number|string }} had a set of `ex` before the gap
 * @returns {((row: any) => boolean) | null}
 */
export function keepsLoaded(ex, other, had) {
  const p = classifyPattern(ex);
  if (other === ex || p === 'generic' || classifyPattern(other) !== p) return null;
  if (!isCompound(other) || isAssisted(other) || isLoaded(ex) !== isLoaded(other)) return null;
  const [a, b] = [ex, other].map((n) => musclesForExercise(n)?.primary[0]);
  if (!a || !b || headToBig11(a) !== headToBig11(b)) return null;
  const ratio = getSimilarityMultiplier(ex, other, type, classifyPattern) * lightLiftTransfer(ex, other);
  const need = strength(had) * KEPT_SHARE;
  return (row) => strength(row) * ratio >= need;
}
