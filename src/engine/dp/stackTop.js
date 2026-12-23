// ══ STACK TOP — the heaviest load of the machine is reached (dp_stack_top_v1) ═══════════
// With no pin left, "all reps done, next load" had no next load: Cable Row stayed at 80 x 12
// for good and was called stagnant after three sessions. From there the reps are the
// progression. Only the stack he entered for his gym says where the top is
// (config/weights.js enteredStackTop); "never lifted more" says nothing.

import { enteredStackTop } from '../../config/weights.js';
import { getExerciseMetadata } from '../exerciseLibrary.js';
import { isEnabled } from '../../util/featureFlags.js';

/** Where more reps stop being the answer: a big compound, any other lift. */
const MOST_REPS = { main: 20, other: 30 };
/** Statuses that hold or protect: the reps he does stay, nothing climbs. */
const HOLDS = new Set(['CONSOLIDATE', 'MAINTAIN']);
const LOWERS = new Set(['EASE BACK', 'SCALE BACK', 'RETURN DELOAD', 'CAP']);

const repsOf = (/** @type {any} */ l) => parseInt(String(l?.reps), 10) || 0;
const sessionOf = (/** @type {any} */ l) => l.session ?? new Date(Number(l.ts)).toDateString();

/**
 * The newest of his last three sessions with a set at `top`, and the middle set he did there.
 * @param {ReadonlyArray<any>} rows newest-first SET rows @param {number} top
 * @returns {{ago: number, reps: number, hard: boolean}|null}
 */
function workAtTop(rows, top) {
  const sessions = [...new Set(rows.map(sessionOf))].slice(0, 3);
  for (const [ago, id] of sessions.entries()) {
    const sets = rows.filter((l) => sessionOf(l) === id && Math.abs(Number(l.w) - top) <= 0.25 && repsOf(l) > 0);
    if (!sets.length) continue;
    const reps = sets.map(repsOf).sort((a, b) => a - b);
    return { ago, reps: /** @type {number} */ (reps[Math.floor((reps.length - 1) / 2)]), hard: Number(sets[0].rpe) >= 8.5 };
  }
  return null;
}

/** @param {string} ex */
const mostReps = (ex) => (Number(getExerciseMetadata(ex)?.tier) === 1 ? MOST_REPS.main : MOST_REPS.other);

/** At the top of the stack and out of useful reps: only another lift moves him on. @param {string} ex @param {ReadonlyArray<any>} rows */
export function stackMaxedOut(ex, rows) {
  const top = isEnabled('dp_stack_top_v1') ? enteredStackTop(ex) : 0;
  const work = top > 0 ? workAtTop(rows, top) : null;
  return work !== null && work.reps >= mostReps(ex);
}

/**
 * The rep target at the top of the stack, onto the recommendation: one more than the middle
 * set once the range is full there, the same after a hard session.
 * @param {any} result @param {string} ex @param {ReadonlyArray<any>} rows newest-first SET rows @param {number} rMax
 * @returns {boolean} the target may stand over the rep range
 */
export function repsPastTop(result, ex, rows, rMax) {
  if (!isEnabled('dp_stack_top_v1') || result.returnDeload || !(result.kg > 0) || LOWERS.has(result.status)) return false;
  const top = enteredStackTop(ex);
  if (!(top > 0) || Math.abs(result.kg - top) > 0.25) return false;
  const work = workAtTop(rows, top);
  if (!work || work.reps < rMax) return false;
  if (work.ago > 0) { // back up after a lighter session: near where he was, not at the bottom of the range
    result.repsTarget = Math.max(rMax, work.reps - 1);
    return true;
  }
  const most = mostReps(ex);
  const hold = work.hard || HOLDS.has(result.status) || work.reps >= most;
  result.repsTarget = hold ? work.reps : work.reps + 1;
  if (!HOLDS.has(result.status)) {
    result.status = work.hard ? 'TOP HOLD' : work.reps >= most ? 'TOP SLOW' : 'TOP REPS';
    result.statusColor = 'var(--accent)';
    result.progressionNote = `${result.kg} kg x ${result.repsTarget}`;
    delete result.statusLabel;
  }
  return true;
}
