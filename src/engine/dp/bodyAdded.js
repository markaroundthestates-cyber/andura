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

/**
 * Filed as machines until dp_station_bodyweight_v1: their older rows hold only the load on the lift.
 * A machine's set carries the offer (`rk`) from this day on; before it no row says what it is.
 */
const WAS_MACHINE = new Map([['Smith Inverted Row', Date.UTC(2026, 10, 17)], ['Glute-Ham Raise', Date.UTC(2026, 9, 1)]]);
/** The most anyone holds on them: over it the number was his own weight or the app's. */
const HELD_MAX = 20;
/** The most a row that does not say what it is may count as a plate. */
const UNSURE_MAX = 5;
/** Under this part of the body's share the number cannot hold the body. */
const NO_BODY = 0.8;

/** @param {string} ex @returns {boolean} */
export function mayHoldMachineRows(ex) {
  return WAS_MACHINE.has(ex) && isBodyweightExercise(ex) && isEnabled('dp_body_station_old_rows_v1');
}

/**
 * The plate on those rows. A machine refused 0 kg, so with the body alone the offer (44, 55 kg)
 * stayed in the field: only a load he set himself, other than the offer, was on him.
 * @param {ReadonlyArray<any>} rows
 */
function heldKg(rows) {
  return Math.max(0, ...rows.map((l) => (Number(l.rk) > 0 && Math.abs(Number(l.w) - Number(l.rk)) > 0.25 && Number(l.w) <= HELD_MAX ? Number(l.w) : 0)));
}

/**
 * dp_body_station_old_rows_v1 — a row from when the lift was a machine, with the body added, so
 * it reads like the ones after it. `rk` and `calibration` are written only on a machine's sets.
 * @template {{ w?: number, ts?: number }} T @param {string} ex @param {T} row @param {number} held @returns {T}
 */
function withBody(ex, row, held) {
  const share = loggedBodyweightAt(Number(row.ts)) * bodyweightFraction(ex);
  const l = /** @type {any} */ (row);
  if (!(Number(l.w) > 0)) return row;
  const machine = Number(l.rk) > 0 || l.calibration === true || Number(l.w) < share * NO_BODY
    || (Number(l.ts) < Number(WAS_MACHINE.get(ex)) && Number(l.w) > share + UNSURE_MAX);
  if (!machine) return row;
  const { rk: _rk, calibration: _calibration, ...rest } = l;
  return { ...rest, w: Math.round((Math.min(Number(l.w), held) + share) * 2) / 2 };
}

/** The rows of a lift, the machine ones with the body added; the same array for every other lift. @template {{ w?: number, ts?: number }} T @param {string} ex @param {T[]} rows @returns {T[]} */
export function withBodyRows(ex, rows) {
  if (!mayHoldMachineRows(ex)) return rows;
  const held = heldKg(rows);
  return rows.map((l) => withBody(ex, l, held));
}

/** What the rows of a lift are kept under: such a lift's also change with his weight. @param {string} ex @returns {string} */
export function bodyRowsKey(ex) {
  return mayHoldMachineRows(ex) ? `${ex}|${loggedBodyweightKg()}` : ex;
}

/** The plate of a logged set. @param {string} ex @param {any} row a row as DP reads it @returns {number} */
export function addedOf(ex, row) {
  return Math.max(0, Number(row.w) - loggedBodyweightAt(Number(row.ts)) * bodyweightFraction(ex)) || 0;
}
