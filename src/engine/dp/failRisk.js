// ══ FAIL RISK — what a rep he cannot finish does to him (founder 2026-12-23) ══════════
// Too heavy is not equally bad everywhere: a failed bench puts the bar on his chest, a failed
// curl ends with the dumbbells on the floor. Read from the library's equipment and the name; a
// lift nobody described is treated as the first class.

import { getExerciseMetadata } from '../exerciseLibrary.js';
import { isPressMachine } from './machineStart.js';
import { isEnabled } from '../../util/featureFlags.js';

/** Bar lifts he can let go of, or that end on the floor or the hips. */
const BAR_DROPS = /curl|front raise|\bhold\b/i;
const BAR_BETWEEN = /\brow\b|deadlift|\brdl\b|rack pull|hip thrust|glute bridge|shrug|landmine|farmer|rollout/i;
const DB_BETWEEN = /squat|lunge|step-?up|\brdl\b|deadlift|hip thrust|glute bridge|frog pump|swing/i;
const DB_DROPS = /curl|hammer|\brow\b|raise|lateral|rear delt|shrug|kickback|farmer|carry|\bholds?\b|21s|scaption|woodchop|slam|twist|side bend|crunch|sit-up/i;
const MACHINE_BETWEEN = /smith|leg press|squat|pendulum|deadlift|\brdl\b|good morning|hyperext|back extension|reverse hyper|glute-ham|\bdip|hip thrust|glute drive|lunge|t-bar/i;
/** Filed under machines, held over the head. */
const BELL_PRESS = /kettlebell.*press/i;

/**
 * 'trapped' = the load ends on him (a bar over the chest, neck or back, dumbbells over the face
 * or head); 'between' = he can get out, at a price (sleds, Smith, hinges, thrusts, lunges);
 * 'drops' = he lets go or the machine stops.
 * @param {string} ex @returns {'trapped'|'between'|'drops'}
 */
export function failRisk(ex) {
  const lift = getExerciseMetadata(ex);
  if (lift?.muscle_target_primary === 'unknown') return 'trapped'; // not in the library
  switch (lift?.equipment_type) {
    case 'barbell': return BAR_DROPS.test(ex) ? 'drops' : BAR_BETWEEN.test(ex) ? 'between' : 'trapped';
    case 'dumbbell': return /overhead/i.test(ex) ? 'trapped' : DB_BETWEEN.test(ex) ? 'between' : DB_DROPS.test(ex) ? 'drops' : 'trapped';
    case 'machine': return BELL_PRESS.test(ex) ? 'trapped' : MACHINE_BETWEEN.test(ex) ? 'between' : 'drops';
    case 'bodyweight': return /\bdips?\b/i.test(ex) ? 'between' : 'drops';
    case 'cable':
    case 'band': return 'drops';
    default: return 'trapped';
  }
}

/** Share of the worked-out first load such a lift opens at. */
export const CAREFUL_SHARE = 0.85;
/** A press machine's wide pins may not add more than this: 13 kg opened on the 15 pin. */
const PIN_UP = 1.1;

/**
 * The first load of a lift never done (dp_first_load_by_risk_v1): where a failed rep has a price it
 * opens lower, on the pin at or under that load. The plain leg press keeps its own: it already opened
 * light, and its stops hold the sled.
 * @param {string} ex @param {number} kg worked-out load
 * @param {(kg: number) => number} round @param {(kg: number) => number} prev one pin down
 * @returns {number}
 */
export function firstLoadByRisk(ex, kg, round, prev) {
  if (isPressMachine(ex)) return round(kg) > kg * PIN_UP ? pinUnder(kg, round, prev) : round(kg);
  if (!isEnabled('dp_first_load_by_risk_v1') || failRisk(ex) === 'drops' || /^leg press( calf raise)?$/i.test(ex)) return round(kg);
  return pinUnder(kg * CAREFUL_SHARE, round, prev);
}

/** The pin at or under `kg`; the lightest one when there is none. @param {number} kg @param {(kg: number) => number} round @param {(kg: number) => number} prev */
export function pinUnder(kg, round, prev) {
  let to = round(kg);
  while (to > kg + 1e-9) {
    const down = prev(to);
    if (!(down > 0 && down < to)) break;
    to = down;
  }
  return to;
}
