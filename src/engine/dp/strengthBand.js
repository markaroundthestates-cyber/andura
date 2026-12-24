// ══ STRENGTH BAND — who gets sets under five, and on which lift (dp_session_back_load_v1) ══
// (safety review 2026-12-24). The strength goal asked for triples on every main lift from day one:
// 3x3 on dumbbell lifts, on one leg, on the triceps machine, after ten months off, on the most tired
// day. Low reps stay where they build strength: bar and machine lifts he does regularly. The rest
// works at 5-8 or more, and the load comes down with the reps.

import { getExerciseMetadata } from '../exerciseLibrary.js';
import { isUnsupportedRow } from '../movementExclusion.js';
import { gentleStrengthReps } from '../goalAdaptation/trainingModifiers.js';
import { isBarBench } from './backLoad.js';
import { withoutDeload } from './deloadRows.js';

const DAY_MS = 86400000;
/** A lift not done for this long starts over. */
const BREAK_MS = 21 * DAY_MS;
/** Sessions of a lift before its first low-rep set. */
const FIRST_SESSIONS = 3;
/** Under this many reps nobody trains for strength on a dumbbell, on one side or bent over. */
const ONE_SIDE_MIN = 6;
const SMALL_MIN = 8;
const ONE_SIDE_RE = /single|one-?arm|one-?leg|b-stance|split squat|lunge|step-?up|pistol/i;

const equipmentOf = (/** @type {string} */ ex) => getExerciseMetadata(ex)?.equipment_type ?? '';
/** Lifted with both sides on a bar, a machine or a cable. @param {string} ex */
const isBigLift = (ex) => ['barbell', 'machine', 'cable'].includes(equipmentOf(ex)) && !ONE_SIDE_RE.test(ex);
/** @param {string} ex */
const isUnsteady = (ex) => equipmentOf(ex) === 'dumbbell' || ONE_SIDE_RE.test(ex) || isUnsupportedRow(ex);
/** The triceps work that is no bench press, and the curls. @param {string} ex */
const isSmall = (ex) => /curl/i.test(ex)
  || (getExerciseMetadata(ex)?.muscle_target_primary === 'triceps' && !isBarBench(ex) && !/bench/i.test(ex));

/** Sessions of the lift since its last long break; 0 when he is just back. @param {ReadonlyArray<any>} rows @param {number} now @returns {number} */
export function sessionsInARow(rows, now) {
  const days = [...new Set(rows.map((l) => Number(l?.ts)).filter((ts) => ts > 0 && ts <= now))].sort((a, b) => b - a);
  const seen = new Set();
  let last = now;
  for (const ts of days) {
    if (last - ts >= BREAK_MS) break;
    seen.add(new Date(ts).toDateString());
    last = ts;
  }
  return seen.size;
}

/**
 * Fewer reps only come with more load: he has done sets under five here, or his sets of five and more
 * already cover the next pin. @param {ReadonlyArray<any>} rows newest first @param {(kg: number) => number} next
 */
function lowRepsEarned(rows, next) {
  const real = withoutDeload(rows, 60).filter((l) => Number(l.w) > 0 && parseInt(String(l.reps), 10) > 0);
  const idOf = (/** @type {any} */ l) => l.session ?? new Date(Number(l.ts)).toDateString();
  return [...new Set(real.map(idOf))].slice(0, 3).some((id) => {
    const sets = real.filter((l) => idOf(l) === id);
    const top = Math.max(...sets.map((l) => Number(l.w)));
    const reps = sets.filter((l) => Number(l.w) === top).map((l) => parseInt(String(l.reps), 10)).sort((a, b) => a - b);
    const done = reps[Math.floor((reps.length - 1) / 2)] ?? 0;
    return done < 5 || next(top) * (1 + 4 / 30) <= top * (1 + (done + 1) / 30);
  });
}

/**
 * The rep band of one lift under the strength goal.
 * @param {string} ex
 * @param {readonly [number, number]} band the session's strength band
 * @param {{ regular: ReadonlyMap<string, number>, easyDay: boolean, rows: ReadonlyArray<any>, now: number, next: (kg: number) => number }} o
 *   easyDay = he answered the lowest energy, or something hurts
 * @returns {readonly [number, number]} `band` itself when it stands
 */
export function strengthBand(ex, band, { regular, easyDay, rows, now, next }) {
  const trained = isBigLift(ex) && !/glute-ham/i.test(ex) && !easyDay && regular.has(ex) && sessionsInARow(rows, now) >= FIRST_SESSIONS
    && (band[0] >= 5 || lowRepsEarned(rows, next));
  const reps = trained ? band : gentleStrengthReps(band, { beginner: true, age: null }) ?? band;
  const least = isSmall(ex) ? SMALL_MIN : isUnsteady(ex) ? ONE_SIDE_MIN : 0;
  return reps[0] >= least ? reps : [least, Math.max(least, reps[1])];
}

/** The heaviest pin that is not above `most`. @param {{ kg: number }} result mutated @param {number} most @param {(kg: number) => number} prev */
function downTo(result, most, prev) {
  while (result.kg > most + 1e-9) {
    const down = prev(result.kg);
    if (!(down > 0 && down < result.kg)) return;
    result.kg = down;
  }
}

/**
 * More reps than in his last sets: the load that matches them, never the one he did three with.
 * @param {{ kg: number, repsTarget?: number, returnDeload?: { preGapKg?: number } }} result mutated
 * @param {ReadonlyArray<any>} rows newest-first SET rows
 * @param {{ rMin: number, prev: (kg: number) => number }} o
 */
export function loadFollowsReps(result, rows, { rMin, prev }) {
  const back = Number(result.returnDeload?.preGapKg) || 0;
  const last = back ? rows : rows.filter((l) => (l.session ?? l.date) === (rows[0]?.session ?? rows[0]?.date));
  const top = back || Math.max(0, ...last.map((l) => Number(l.w) || 0));
  const reps = last.filter((l) => Number(l.w) === top).map((l) => parseInt(String(l.reps), 10) || 0).sort((a, b) => a - b);
  const done = reps[Math.floor((reps.length - 1) / 2)] ?? 0;
  if (!(done > 0 && done < rMin)) return;
  const share = (1 + done / 30) / (1 + rMin / 30);
  const most = back ? result.kg * share : Math.min(result.kg, top * share);
  downTo(result, most, prev);
  result.repsTarget = rMin;
}

/**
 * The last word: tired from the lifts before, or on his way up from fewer reps, he takes a lighter
 * load for the band's reps, not fewer reps. With no lighter load the reps he can do stay.
 * @param {{ kg: number, repsTarget?: number, repsRange?: string }} result mutated
 * @param {{ rMin: number, prev: (kg: number) => number }} o
 */
export function leastReps(result, { rMin, prev }) {
  const reps = Number(result.repsTarget);
  if (!(reps > 0 && reps < rMin)) return;
  const lower = prev(result.kg);
  if (!(lower > 0 && lower < result.kg)) return;
  downTo(result, result.kg * (1 + reps / 30) / (1 + rMin / 30), prev);
  result.repsTarget = rMin;
  result.repsRange = `${rMin}–${rMin + 1}`;
}
