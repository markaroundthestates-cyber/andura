// ══ STRENGTH CLIMB — easy sets at strength reps go up (dp_strength_climb_v1) ═══════════
// Strength work stays under a share of what he can lift, but that estimate came from the same
// easy sets, and those can never read above themselves: T-Bar at 25 kg, all easy, twelve
// sessions in a row, Chest Press 40 down to 30. Here the last session answers. The next pin
// opens when his own sets cover it; until then the load stays and the reps grow inside the
// range. Where a failed rep traps him only the reps count, never how easy they felt. After a
// hard or a short set the share cap decides, as before.

import { isEnabled } from '../../util/featureFlags.js';
import { withoutDeload } from './deloadRows.js';
import { failRisk } from './failRisk.js';

/** Under this ceiling the week itself is meant to be light: the cap stays. */
const FULL_WEEK = 0.85;
/** Where a rep cannot be given up, reps grow this far when the next pin is a big step. */
const TRAPPED_REPS = 12;
const EASY = 7;
/** The one set a big step opens with (dp/bigStep.js) asks this few; fewer is a miss. */
const FIRST_TRY = 3;
/** Three weeks between two sessions, the hours aside: what he lifted before is no guide any more. */
const BREAK_MS = 20 * 86400000;

const kgOf = (/** @type {any} */ l) => Number(l.w);
const repsOf = (/** @type {any} */ l) => parseInt(String(l.reps), 10) || 0;
const sessionOf = (/** @type {any} */ l) => l.session ?? new Date(Number(l.ts)).toDateString();
/** The middle one, the lower of the two when even. @param {number[]} v */
const middle = (v) => /** @type {number} */ ([...v].sort((a, b) => a - b)[Math.floor((v.length - 1) / 2)]);

/**
 * Load and reps of the next strength session, onto the recommendation.
 * @param {any} result the load every other gate agreed on @param {string} ex
 * @param {ReadonlyArray<any>} rows newest-first SET rows @param {number} capped `result.kg` under the share cap
 * @param {{ floor: number, ceiling: number, untired?: boolean, firstLow?: boolean, rMin: number, rMax: number, next: (kg: number) => number, prev: (kg: number) => number, estimate: (kg: number, reps: number, rpe: number) => number|null }} o
 * @returns {boolean} false = nothing to say, the cap decides
 */
export function strengthClimb(result, ex, rows, capped, { floor, ceiling, untired = false, firstLow = false, rMin, rMax, next, prev, estimate }) {
  if (!isEnabled('dp_strength_climb_v1') || !(ceiling >= FULL_WEEK)) return false;
  const usable = withoutDeload(rows, 24).filter((l) => kgOf(l) > 0 && repsOf(l) > 0);
  const last = usable.filter((l) => sessionOf(l) === sessionOf(usable[0]));
  const top = Math.max(0, ...last.map(kgOf));
  const sets = last.filter((l) => kgOf(l) === top);
  if (!sets.length || sets.some((l) => repsOf(l) < Math.min(rMin, FIRST_TRY))) return false;
  if (last.some((l) => Number(l.rpe) >= 8.5)) {
    // Hard, all reps done: at most one pin down, not the two the cap can take.
    if (sets.some((l) => repsOf(l) < rMin) || !(prev(top) > capped)) return false;
    settle(result, Math.min(result.kg, prev(top)), { floor, ceiling });
    return true;
  }

  const trapped = failRisk(ex) === 'trapped';
  const most = trapped ? Math.max(rMax, TRAPPED_REPS) : rMax;
  const easy = sets.filter((l) => Number(l.rpe) > 0 && Number(l.rpe) <= EASY).length * 2 >= sets.length;
  const done = middle(sets.map(repsOf));
  // His middle set of the last three sessions there: after other work on the muscle he does fewer,
  // and that day does not take the reps back.
  const been = Math.max(...recentAt(usable, top).filter((r) => !r.some((l) => Number(l.rpe) >= 8.5)).map((r) => middle(r.map(repsOf))));
  const can = middle(sets.map((l) => estimate(top, repsOf(l), Number(l.rpe)) ?? 0));
  const shown = trapped ? top * (1 + done / 30) : can;
  const step = next(top);
  const covered = step * (1 + rMin / 30) <= shown && step <= ceiling * can;
  // From fives to threes the reps he gives up buy the next pin, also when the recommendation only repeats the last day.
  const earned = firstLow && rMin < 5 && done >= 5 && result.kg >= top && !result.pressAfterPress;
  const up = done >= rMin && step > top && ((step <= result.kg && (covered || (easy && Math.max(been, ...sets.map(repsOf)) >= most))) || (earned && covered));

  // After a lighter day of his own the cap's load is the way back; one he never lifted there is not.
  const back = !trapped || usable.some((l) => kgOf(l) >= capped && repsOf(l) >= rMin) ? capped : 0;
  // A recommendation under his last load was lowered on purpose and stays.
  const hold = untired && result.kg >= top ? lastFull(usable, last, top, rMin) : Math.min(top, result.kg);
  const kg = Math.max(up ? step : 0, hold, back);
  if (kg === top && !(result.preFatigueReps > 0) && !result.pressAfterPress) {
    result.repsTarget = done < rMin ? done + 1 : Math.max(result.repsTarget, Math.min(most, easy ? been + 1 : done));
    result.repsRange = `${result.repsTarget - (result.repsTarget > rMin ? 1 : 0)}–${result.repsTarget + 1}`;
  }
  settle(result, kg, { floor, ceiling });
  result.strengthMin = rMin;
  return true;
}

/**
 * Where a tired day takes a lighter load instead of fewer reps (dp/strengthBand.js), that day is no new
 * start: the heaviest load of his last three sessions with all reps done and nothing hard, back to a
 * break or to the last hard or short one. A lighter load he chose himself stands.
 * @param {ReadonlyArray<any>} rows @param {ReadonlyArray<any>} last the last session @param {number} top its load @param {number} rMin
 */
function lastFull(rows, last, top, rMin) {
  if (last.some((l) => Number(l.rk) > kgOf(l) + 0.01)) return top;
  let best = top;
  let newer = 0;
  for (const id of [...new Set(rows.map(sessionOf))].slice(0, 3)) {
    const sets = rows.filter((l) => sessionOf(l) === id);
    const times = sets.map((l) => Number(l.ts));
    const kg = Math.max(...sets.map(kgOf));
    if (newer - Math.max(...times) >= BREAK_MS) break;
    if (sets.some((l) => Number(l.rpe) >= 8.5 || (kgOf(l) === kg && repsOf(l) < rMin))) break;
    best = Math.max(best, kg);
    newer = Math.min(...times);
  }
  return best;
}

/** The sets at `kg` in his last three sessions. @param {ReadonlyArray<any>} rows @param {number} kg @returns {any[][]} */
function recentAt(rows, kg) {
  const ids = [...new Set(rows.map(sessionOf))].slice(0, 3);
  return ids.map((id) => rows.filter((l) => sessionOf(l) === id && kgOf(l) === kg)).filter((r) => r.length > 0);
}

/** @param {any} result @param {number} kg @param {{ floor: number, ceiling: number }} band */
function settle(result, kg, band) {
  if (kg !== result.kg) result.intensityCorridorApplied = { ...band, kg };
  result.kg = kg;
}
