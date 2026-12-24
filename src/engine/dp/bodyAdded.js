// ══ BODY ADDED — the plate on top of the body, read from a logged set ═══════════════
// A set done with the body logs body share + plate in `w` (bodyweightLoad.js). Here the plate
// is taken back out, with the weight he had that day: read with today's, two kilos lost were two
// kilos on the belt.

import { bodyweightFraction, isBodyweightExercise } from '../bodyweightLoad.js';
import { loggedBodyweightKg, loggedBodyweightAt } from '../bodyweight.js';
import { isEnabled } from '../../util/featureFlags.js';

/**
 * Lifts done with the body where a plate, a dumbbell or a belt is ordinary practice. Not here:
 * leg raises, rollouts and push-ups (nothing holds the plate), one-arm and slow variants.
 */
const TAKES_PLATE = new Set([
  'Decline Sit-up', 'Bench Sit-up', 'Roman Chair Sit-up', 'Stability Ball Crunch',
  '45° Hyperextension', 'Roman Chair Back Extension', 'GHD Back Extension', 'Weighted Hyperextension', 'Hyperextension Bodyweight',
  'Glute-Ham Raise', 'Smith Inverted Row', 'Inverted Row Bar',
  'Pull-up', 'Weighted Pull-up', 'Chin-up', 'Weighted Chin-up', 'Dip', 'Weighted Dip', 'Triceps Dip Weighted',
]);

/** @param {string} ex @returns {boolean} */
export function takesPlate(ex) {
  return TAKES_PLATE.has(ex) && isBodyweightExercise(ex);
}

/** The body's part of the load today; 0 when his weight is not known (then none was logged). @param {string} ex */
export function bodyShareKg(ex) {
  return loggedBodyweightKg() * bodyweightFraction(ex);
}

/** Filed as machines until dp_station_bodyweight_v1: their older rows hold only the load on the lift. */
const WAS_MACHINE = new Set(['Smith Inverted Row', 'Glute-Ham Raise']);
/** Under this part of the body's share the number cannot hold the body. */
const NO_BODY = 0.8;

/** @param {string} ex @returns {boolean} */
export function mayHoldMachineRows(ex) {
  return WAS_MACHINE.has(ex) && isBodyweightExercise(ex) && isEnabled('dp_body_station_old_rows_v1');
}

/**
 * dp_body_station_old_rows_v1 — a row from when the lift was a machine, with the body added, so
 * it reads like the ones after it. `rk` and `calibration` are written only on a machine's sets.
 * @template {{ w?: number, ts?: number }} T @param {string} ex @param {T} row @returns {T}
 */
function withBody(ex, row) {
  const share = loggedBodyweightAt(Number(row.ts)) * bodyweightFraction(ex);
  const l = /** @type {any} */ (row);
  if (!(Number(l.w) > 0)) return row;
  const machine = Number(l.rk) > 0 || l.calibration === true || Number(l.w) < share * NO_BODY;
  if (!(share > 0) || !machine) return row;
  const { rk: _rk, calibration: _calibration, ...rest } = l;
  return { ...rest, w: Math.round((Number(l.w) + share) * 2) / 2 };
}

/** The rows of a lift, the machine ones with the body added; the same array for every other lift. @template {{ w?: number, ts?: number }} T @param {string} ex @param {T[]} rows @returns {T[]} */
export function withBodyRows(ex, rows) {
  return mayHoldMachineRows(ex) ? rows.map((l) => withBody(ex, l)) : rows;
}

/** What the rows of a lift are kept under: such a lift's also change with his weight. @param {string} ex @returns {string} */
export function bodyRowsKey(ex) {
  return mayHoldMachineRows(ex) ? `${ex}|${loggedBodyweightKg()}` : ex;
}

/** The plate of a logged set. @param {string} ex @param {any} row a row as DP reads it @returns {number} */
export function addedOf(ex, row) {
  return Math.max(0, Number(row.w) - loggedBodyweightAt(Number(row.ts)) * bodyweightFraction(ex)) || 0;
}
