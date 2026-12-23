// ══ CURL FROM A CURL — the first load of a curl worked out from another one ═══════════════
// dp_curl_transfer_careful_v1 (2026-12-23). The related curls differ more than the ratios say: an
// incline curl off the hammer curl opened too heavy for a third of the lifters in the published
// strength tables, a one-arm cable curl off a barbell or two-arm cable curl for two thirds (it took
// the load of both arms).

import { isOneArmCable } from '../exerciseMapping.js';
import { getExerciseMetadata } from '../exerciseLibrary.js';
import { classifyPattern } from './ceiling.js';
import { lightLiftTransfer } from './populationPrior.js';
import { pinUnder } from './failRisk.js';
import { isEnabled } from '../../util/featureFlags.js';

/** The margin the engine keeps between lifts of one equipment (exerciseMapping.js), once more. */
const CAREFUL = 0.9;
/** An incline curl off any other: the flatter the bench the less he lifts, and the angle is not known. */
const INCLINE = 0.85;
/** One arm of a two-arm load, as in populationPrior.js. */
const ONE_ARM = 0.55;

/** @param {string} ex @param {string} src */
const curls = (ex, src) => isEnabled('dp_curl_transfer_careful_v1') && classifyPattern(ex) === 'bicep' && classifyPattern(src) === 'bicep';

/** What of the transferred load a curl keeps. @param {string} ex new curl @param {string} src logged curl @returns {number} */
export function curlShare(ex, src) {
  if (!curls(ex, src)) return 1;
  const perHand = (/** @type {string} */ n) => isOneArmCable(n) || getExerciseMetadata(n)?.equipment_type === 'dumbbell';
  // Off one arm of a cable onto a bar or a two-arm cable: half the load already.
  if (isOneArmCable(src) && !perHand(ex)) return 1;
  if (isOneArmCable(ex)) return perHand(src) || lightLiftTransfer(ex, src) < 1 ? 1 : ONE_ARM;
  return /incline/i.test(ex) && !/incline/i.test(src) ? CAREFUL * INCLINE : CAREFUL;
}

/** Such a curl takes the lower of two pins. @param {string} ex @param {string} src @param {(kg: number) => number} round @param {(kg: number) => number} prev @returns {(kg: number) => number} */
export const curlRound = (ex, src, round, prev) => (curlShare(ex, src) < 1 ? (kg) => pinUnder(kg, round, prev) : round);
