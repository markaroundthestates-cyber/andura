// ══ LIFT BACK — only the lift was away, not the person (dp_return_lift_only_v1) ══════════
// DP._returnDeload cuts to 60-70% whatever happened meanwhile: 36 days without the Romanian
// deadlift, hamstrings trained every week on the leg curl, and 90 x 9 came back as 60. When the
// lift's own muscle never stopped, what is lost is the movement, not the strength: half the
// cut, and the old load again after one or two good sessions.
//
// The muscle never stopped = no three weeks in the whole gap without it, and at least two
// sessions of it in the last four (two in three missed that very hamstring: 16 and 25 days
// before). Its leading head counts, as another lift's main work: a
// lateral raise does not keep the shoulder press.
//
// A lift that loads the lower back gives up more: leg curls keep the hamstrings, nothing there
// keeps the back that holds the bar. It starts one step (DP.RETURN_RAMP_STEP) above today's cut
// instead of at half of it. Any open pain around the lift keeps today's cut.

import { musclesForExercise } from '../muscleMap.js';
import { headToBig11 } from '../muscleGroupMap.js';
import { PAIN_REGION_GROUP_MAP } from '../muscleRecoveryConstants.js';
import { buildExclusionTokens, isExcludedMovement } from '../movementExclusion.js';
import { movementKey } from '../sessionBuilder.js';
import { getExerciseMetadata } from '../exerciseLibrary.js';
import { storedPainReports } from '../injuredDayCap.js';
import { isPinnedPainful, isHeldForPain } from './painMemory.js';
import { keepsLoaded, isCompound } from './movementLoad.js';
import { isFirstBackSet } from './firstBackSet.js';
import { LONG_RETURN_DAYS } from '../schedule/returnSets.js';
import { isEnabled } from '../../util/featureFlags.js';

const MIN_SESSIONS = 2;
const RECENT_MS = LONG_RETURN_DAYS * 86400000;
/** Working sets of the muscle that make a session of it. */
const MIN_SETS = 2;
/** What he trained earlier on the comeback day itself does not count: the load must not move mid-session. */
const SAME_DAY_MS = 12 * 3600000;
/** A pin this much over the shown load is still it; further up it is the next one. */
const ROUND_UP = 1.05;

/** Does this lift load the lower back? The engine's own list for a back injury or refusal. @param {string} ex */
export const loadsLowerBack = (ex) => isExcludedMovement(
  ex, movementKey(ex, getExerciseMetadata(ex)).split('::')[1] ?? '', buildExclusionTokens(['spate'], ['lumbar'], { patternsOnly: true }));

/** @param {string} ex @param {number} now */
export function hurts(ex, now) {
  if (isPinnedPainful(ex) || isHeldForPain(ex)) return true;
  const m = musclesForExercise(ex);
  const groups = new Set([...(m?.primary ?? []), ...(m?.secondary ?? [])].map(headToBig11));
  if (loadsLowerBack(ex)) groups.add('spate');
  return storedPainReports(now).some((p) => (/** @type {Record<string, string[]>} */ (PAIN_REGION_GROUP_MAP)[p.region] ?? []).some((g) => groups.has(g)));
}

/**
 * Did he train it all through the gap, by the sets `counts` lets in?
 * @param {number} from last session of the lift before the gap @param {number} to the comeback
 * @param {number} breakMs a hole this long is a break @param {Iterable<string>} names logged lifts
 * @param {(name: string) => ReadonlyArray<any>} rowsOf newest-first SET rows
 * @param {(name: string) => ((row: any) => boolean) | null} counts which sets of a lift count, null = none
 */
function keptThrough(from, to, breakMs, names, rowsOf, counts) {
  /** @type {Map<unknown, { ts: number, sets: number }>} */
  const sessions = new Map();
  for (const n of names) {
    const ok = counts(n);
    if (!ok) continue;
    for (const r of rowsOf(n)) {
      const ts = Number(r.ts);
      if (ts <= from) break;
      if (r.dl === true || ts > to - SAME_DAY_MS || !ok(r)) continue;
      const key = r.session ?? new Date(ts).toDateString();
      const s = sessions.get(key) ?? { ts, sets: 0 };
      s.sets += 1;
      sessions.set(key, s);
    }
  }
  const days = [...sessions.values()].filter((s) => s.sets >= MIN_SETS).map((s) => s.ts).sort((a, b) => a - b);
  return days.filter((ts) => to - ts <= RECENT_MS).length >= MIN_SESSIONS
    && [...days, to].every((ts, i) => ts - (days[i - 1] ?? from) < breakMs);
}

// Filed under 'glute' like the hip thrust, but they move the leg sideways.
const SIDEWAYS_RE = /abduction|adduction|clamshell|fire hydrant/i;
const everySet = () => true;

/** Lifts that train the leading muscle of `ex` as their main work. @param {string} ex */
function trainsMuscleOf(ex) {
  const lead = musclesForExercise(ex)?.primary[0];
  const strict = isEnabled('dp_return_sibling_loaded_v1');
  return (/** @type {string} */ n) => {
    if (!lead || !musclesForExercise(n)?.primary.includes(lead)) return null;
    // Bodyweight squats and wall sits do not keep a squat.
    if (strict && (SIDEWAYS_RE.test(n) || getExerciseMetadata(n)?.force_demand === 'low')) return null;
    return everySet;
  };
}

/**
 * Another lift kept this movement loaded all through the gap: no comeback at all
 * (dp_return_sibling_loaded_v1). One light or lone set of a look-alike does not.
 * @param {string} ex @param {{ preGapW: number, from: number, to: number }} gap
 * @param {ReadonlyArray<any>} logs the lift's rows, newest first
 * @param {number} breakMs @param {Iterable<string>} names @param {(name: string) => ReadonlyArray<any>} rowsOf
 */
export function movementKept(ex, { preGapW, from, to }, logs, breakMs, names, rowsOf) {
  const had = logs.find((r) => Number(r.ts) < to && Math.abs(Number(r.w) - preGapW) < 0.01) ?? { w: preGapW, reps: 0 };
  return keptThrough(from, to, breakMs, names, rowsOf, (n) => keepsLoaded(ex, n, had));
}

/** Is this still the first session back? @param {{ session: number, to: number }} gap @param {number} now */
export const firstBack = ({ session, to }, now) => session === 0 || now - to < SAME_DAY_MS;

/**
 * The first session back without a cut: never over the load before the gap.
 * @param {any} result @param {number|undefined} kg that load @param {ReadonlyArray<any>} rows the lift's rows, newest first @param {string} note
 */
export function capFirstBack(result, kg, rows, note) {
  if (!(kg !== undefined && result.kg > kg)) return;
  oldLoadAgain(result, kg, rows, note);
  delete result.activeProbe;
  delete result.mpc;
}

/**
 * The part of the pre-gap load for this session back when only the lift was away: under 1 on the
 * way, 1 on the session that offers the old load again, Infinity after it. Null = the ordinary
 * cut, also once a session back was hard, under the load asked, or done on that ordinary cut.
 * @param {string} ex
 * @param {{ gapMs: number, preGapW: number, session: number, from: number, to: number }} gap
 * @param {ReadonlyArray<any>} logs the lift's rows, newest first
 * @param {{ now: number, breakMs: number, step: number, cutAt: (gapMs: number, session: number) => number,
 *   names: () => Iterable<string>, rowsOf: (name: string) => ReadonlyArray<any> }} o
 * @returns {number|null}
 */
export function liftBackShare(ex, gap, logs, { now, breakMs, step, cutAt, names, rowsOf }) {
  if (!isEnabled('dp_return_lift_only_v1')) return null;
  const { gapMs, preGapW, session, from, to } = gap;
  if (session > 0 && cutAt(gapMs, session - 1) >= 1) return null; // the ordinary way back is over, this one too
  if (!keptThrough(from, to, breakMs, names(), rowsOf, trainsMuscleOf(ex)) || hurts(ex, now)) return null;
  const first = loadsLowerBack(ex) ? cutAt(gapMs, 0) + step : 1 - (1 - cutAt(gapMs, 0)) / 2;
  const share = first + session * step;
  if (session > 0) {
    const back = logs.filter((r) => Number(r.ts) >= to);
    if (back.some((r) => Number(r.rpe) >= 8.5 || Number(r.w) < Number(r.rk))) return null;
    const top = Math.max(...back.map((r) => Number(r.w)));
    if (top < preGapW * (first - step / 2)) return null;
    // He took the old load by himself: once more as planned, then on as usual.
    if (top >= preGapW) return session === 1 ? 1 : Infinity;
  }
  return share < 1 ? share : share - step < 1 ? 1 : Infinity;
}

/**
 * What the sessions since the gap already showed, as a load for today's reps, never over the load
 * before the gap (dp_return_ramp_shown_v1). DP's own estimate over those sessions, lone typo left
 * out. 0 = nothing to add to the ramp: still the first session back, open pain, or a session
 * back with every working set failed or very hard.
 * @param {any} dp @param {string} ex @param {{ preGapW: number, session: number }} rd
 * @param {number} to the first session back @param {number} reps @param {number} now
 * @param {(kg: number) => number} prev one pin down
 */
export function shownKg(dp, ex, rd, to, reps, now, prev) {
  if (!isEnabled('dp_return_ramp_shown_v1') || firstBack({ session: rd.session, to }, now) || hurts(ex, now)) return 0;
  const asked = dp.getState(ex).failMin ?? 8;
  const rows = dp.getLogs(ex, 60, true);
  /** @type {Map<unknown, boolean>} */
  const went = new Map(); // session -> did a working set go well
  rows.forEach((/** @type {any} */ r, /** @type {number} */ i) => {
    if (Number(r.ts) < to || isFirstBackSet(rows, i)) return;
    const key = r.session ?? new Date(Number(r.ts)).toDateString();
    went.set(key, went.get(key) || (Number(r.rpe || 7) < 8.5 && parseInt(String(r.reps), 10) >= asked));
  });
  if (went.size === 0 || [...went.values()].includes(false)) return 0;
  // Counted from the fewest reps of a full set (80 x 6), then turned into today's reps.
  const shown = dp._demonstratedWorkingW_e1rm(ex, asked, true) * dp._kgFromE1RM(1, reps) / dp._kgFromE1RM(1, asked);
  let kg = shown > 0 ? dp.roundToStep(shown, ex) : 0;
  if (kg > shown * ROUND_UP) kg = prev(kg);
  return Math.min(kg, rd.preGapW);
}

/**
 * The ordinary cut of a compound never rounds up past its mildest share on the first day: 30 kg
 * dumbbells came back at 22 (73%), now 18. An isolation keeps the nearest pin, its steps are too
 * coarse (Leg Curl 64 or 46). dp_pregap_top_set_v1.
 * @param {string} ex @param {number} kg the cut, on a pin @param {{ preGapW: number, session: number }} rd @param {number} most mildest share
 * @param {(kg: number) => number} prev one pin down
 */
export function underShare(ex, kg, rd, most, prev) {
  if (rd.session !== 0 || !isCompound(ex) || kg <= rd.preGapW * most + 1e-9 || !isEnabled('dp_pregap_top_set_v1')) return kg;
  const down = prev(kg);
  return down > 0 && down < kg ? down : kg;
}

/**
 * That part as a load of his machine: under the load before the gap, never under the ordinary
 * cut, and on the first day never over what the day already asks for.
 * @param {{ multiplier: number, preGapW: number, session: number }} rd @param {number} asked today's load without the gap
 * @param {number} cutKg the ordinary cut @param {(kg: number) => number} round @param {(kg: number) => number} prev one pin down
 */
export function liftBackKg(rd, asked, cutKg, round, prev) {
  let kg = round(rd.preGapW * rd.multiplier);
  if (kg >= rd.preGapW) kg = prev(rd.preGapW);
  return Math.max(cutKg < rd.preGapW ? cutKg : 0, rd.session === 0 ? Math.min(kg, asked) : kg);
}

/**
 * The old load again at the end of the way back, no less and no more, for the reps he had there.
 * @param {any} result @param {number} kg @param {ReadonlyArray<any>} rows the lift's rows, newest first @param {string} note
 */
export function oldLoadAgain(result, kg, rows, note) {
  if (!(result.kg > 0)) return;
  const had = rows.filter((r) => Math.abs(Number(r.w) - kg) < 0.01);
  const reps = Math.max(0, ...had.filter((r) => r.session === had[0]?.session).map((r) => parseInt(String(r.reps), 10) || 0));
  if (reps > 0 && result.repsTarget > reps) result.repsTarget = reps;
  if (result.kg === kg) return;
  result.status = result.kg < kg ? 'CATCH UP' : 'ON TARGET';
  result.kg = kg;
  result.progressionNote = note;
}
