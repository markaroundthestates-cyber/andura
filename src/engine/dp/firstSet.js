// ══ FIRST SET — the load of a lift he has never logged is a guess (founder 2026-12-23) ════
// dp_first_set_fit_v1. The first set says how good the guess was: the next load follows the reps
// he had to spare, never further than they cover. When they do not cover the next pin the reps go
// up instead, so a stack with far-apart pins is climbed once he earned it. Reads the effort he
// already taps and the reps he did; the set of a lift with history is not touched.

import { failRisk } from './failRisk.js';
import { hurts } from './liftBack.js';
import { isAssisted } from './assistedNames.js';
import { zeroTries } from './zeroTry.js';
import { getMetricType } from '../metricType.js';
import { getExerciseMetadata } from '../exerciseLibrary.js';
import { now as clockNow } from '../clock.js';
import { isEnabled } from '../../util/featureFlags.js';

/** Load one spare rep covers; a rep is worth about 3.3%, so some of it is kept back. */
const PER_REP = 0.025;
/** Spare reps in an "easy" at the asked reps. */
const EASY_SPARE = 3;
/** Pins one set may climb: letting go is free, or it is not. */
const MOST_PINS = 2;
/** This many times the asked reps is a mistyped number, not a light load. */
const TYPO_REPS = 3;
/** dp_first_set_go_on_v1 — told to go on while it is easy, he may do far more: counted up to
 *  GO_ON_COUNTED, a number over GO_ON_MOST is still mistyped. */
const GO_ON_COUNTED = 30;
const GO_ON_MOST = 60;
const EASY = 6.5;
const HARD = 9.5;

/** Kg x reps, the kg being the load itself. @param {string} ex */
export function fitsFirstSet(ex) {
  const type = getExerciseMetadata(ex)?.equipment_type;
  return isEnabled('dp_first_set_fit_v1') && !!type && type !== 'bodyweight' && type !== 'band' && !isAssisted(ex) && getMetricType(ex) === 'reps';
}

/** "Keep going if it feels easy" may be said before the first set: a failed rep costs nothing. @param {string} ex */
export const mayGoOn = (ex) => fitsFirstSet(ex) && failRisk(ex) === 'drops' && !hurts(ex, clockNow());

/**
 * The set after one done on a lift with no history, or null when the usual rules decide.
 * @param {string} ex
 * @param {{ kg: number, recKg: number, reps: number|null, recReps: number, planReps: number|undefined, rpes: ReadonlyArray<number>, rMax: number, strength: boolean }} s
 *   planReps = the reps planned for the lift (recReps may have been raised since); undefined = a
 *   day that is lightened or made harder, where nothing is corrected; rpes = its sets so far today
 * @param {{ next: (kg: number) => number, prev: (kg: number) => number, t: (key: string, vars: object) => string }} h
 * @returns {{ adjust: boolean, dir?: string, newKg?: number, newReps?: number, holdKg?: number, msg?: string } | null}
 */
export function firstSetTarget(ex, { kg, recKg, reps, recReps, planReps, rpes, rMax, strength }, { next, prev, t }) {
  const rpe = Number(rpes.at(-1));
  if (!planReps || !reps || !(kg > 0) || !(rpe < HARD) || Math.abs(kg - recKg) > 1e-9 || !fitsFirstSet(ex)) return null;
  const easy = rpe <= EASY;

  const short = planReps - reps;
  if (short > 0) {
    if (easy || short < Math.max(3, planReps / 4)) return null; // stopped early, or a rep or two
    let to = kg;
    for (let i = 0; i < MOST_PINS && to > kg * (1 - PER_REP * short); i++) to = prev(to);
    return to < kg ? { adjust: true, dir: 'down', newKg: to, newReps: planReps, msg: t('workout.adjust.underWeight', { kg: to }) } : null;
  }

  const free = failRisk(ex) === 'drops';
  const most = TYPO_REPS * planReps;
  const toldToGoOn = rpes.length === 1 && isEnabled('dp_first_set_go_on_v1') && mayGoOn(ex);
  const typo = reps > (toldToGoOn ? Math.max(most, GO_ON_MOST) : most);
  const did = Math.min(reps, Math.max(most, GO_ON_COUNTED));
  const failedKg = Math.min(Infinity, ...zeroTries(ex).map((z) => z.kg));
  if (!typo && (easy || (free && reps > planReps)) && !rpes.some((r) => r >= HARD) && !hurts(ex, clockNow())) {
    const top = kg * (1 + PER_REP * (did - planReps + (easy ? EASY_SPARE : 0)));
    let to = kg;
    for (let i = 0; i < (free ? MOST_PINS : 1); i++) {
      const up = next(to);
      if (!(up > to && up <= top + 1e-9 && up < failedKg)) break;
      to = up;
    }
    if (to > kg) return { adjust: true, dir: 'up', newKg: to, newReps: planReps, msg: t(`workout.adjust.${easy ? 'usorWeight' : 'overPerformWeight'}`, { kg: to }) };
    const newReps = Math.min(rMax, recReps + (free ? 2 : 1));
    if (easy && newReps > recReps) return { adjust: true, dir: 'up', newReps, holdKg: kg, msg: t('workout.adjust.usorReps', { reps: newReps }) };
  }
  return strength ? { adjust: false } : null; // its own rule would add a pin the reps do not cover
}
