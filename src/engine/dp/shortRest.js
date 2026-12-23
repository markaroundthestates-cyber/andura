// ══ SHORT REST — a set started long before the rest was over (dp_short_rest_v1, founder 2026-12-22) ══
// 40 s instead of 2 minutes and three reps fewer is a tired muscle, not a weaker one. Such a
// set is marked when it is logged (`sr`), and a marked set that came out weaker than one he
// rested for says nothing about the next session. It still counts everywhere else, and a good
// set after a short rest counts in full.

import { isEnabled } from '../../util/featureFlags.js';
import { skipDeloadSets } from './deloadSets.js';
import { withoutOneOffTop } from './oneOffTop.js';

/** Seconds one rep takes. */
const REP_SEC = 3;
/** Under this share of the prescribed rest the rest was short. */
const SHORT_SHARE = 0.6;
/** Under this many seconds two sets were typed in together, not done one after the other. */
const MIN_REST_SEC = 20;

const repsOf = (/** @type {any} */ l) => parseInt(String(l?.reps), 10) || 0;

/**
 * Was the rest before this set short? A set is stamped when it is logged, so the time since the
 * one before holds the rest AND the set itself. A lift done in between, or a set logged late,
 * only makes that time longer.
 * @param {{ ts: number, reps: number, restSec: number, prevTs: number, beforePrevTs?: number }} o
 *   prevTs = the set before on this lift; beforePrevTs = the set logged before that one, any lift
 * @returns {boolean}
 */
export function restWasShort({ ts, reps, restSec, prevTs, beforePrevTs }) {
  if (!(restSec > 0) || !(prevTs > 0) || !(reps > 0)) return false;
  const work = REP_SEC * reps;
  const rest = (ts - prevTs) / 1000 - work;
  if (rest < MIN_REST_SEC || rest > SHORT_SHARE * restSec) return false;
  // The set before was logged long after the one before it: probably late, at the end of its own
  // rest, so the time since then is not the whole rest.
  return !(Number(beforePrevTs) > 0 && (prevTs - Number(beforePrevTs)) / 1000 > 2 * restSec + work);
}

/** One-rep estimate with the reps he said were left; on a lift logged at 0 kg the reps alone. @param {any} l */
const strength = (l) => (Number(l.w) || 1) * (1 + (repsOf(l) + Math.max(0, 10 - (Number(l.rpe) || 7.5))) / 30);

let _asBefore = false;

/** Weaker than `ref`: a lower estimate, and hard or short of its reps (a planned lighter set is neither). @param {any} l @param {any} ref */
const weaker = (l, ref) => strength(l) < strength(ref) * 0.99
  && ((Number(l.rpe) || 7) >= 8.5 || (Number(l.w) >= Number(ref.w) * 0.95 && repsOf(l) < repsOf(ref)));

/**
 * `rows` without the sets a short rest made weaker. The same array when there are none.
 * @template T @param {T[]} rows any order, any lifts @returns {T[]}
 */
export function withoutShortRest(rows) {
  if (_asBefore || !rows.some((/** @type {any} */ l) => l?.sr === true) || !isEnabled('dp_short_rest_v1')) return rows;
  return rows.filter((/** @type {any} */ l) => l?.sr !== true || !rows.some((/** @type {any} */ r) => r.sr !== true
    && r.session === l.session && r.ex === l.ex && Number(r.ts) < Number(l.ts) && weaker(l, r)));
}

/**
 * Did the newest session have a set a short rest made weaker? What is left of it shows what he
 * can do, not that he is ready for more.
 * @param {any[]} raw every row of the lift, newest first @returns {boolean}
 */
export function lastWasRushed(raw) {
  const last = raw.filter((l) => l.session === raw[0].session);
  return withoutShortRest(last).length < last.length;
}

/**
 * Only a protection: leaving the weak sets out never gives less than they would have, and never
 * asks for more than the best set he rested for. A deload week's load is not that set: the one
 * from the last session before it is. Nor is a heavier set done once by mistake.
 * @param {any} result the recommendation without the weak sets
 * @param {any[]} logged every row of the lift, newest first
 * @param {() => any} asBefore the recommendation again
 * @returns {any}
 */
export function onlyProtect(result, logged, asBefore) {
  const raw = withoutOneOffTop(logged);
  if (_asBefore || !raw.length) return result;
  const last = raw.filter((l) => l.session === raw[0].session);
  const kept = withoutShortRest(last);
  if (kept.length === last.length) return result;
  _asBefore = true;
  let before;
  try { before = asBefore(); } finally { _asBefore = false; }
  const real = skipDeloadSets(withoutShortRest(raw), raw.length);
  const top = real.filter((l) => l.session === real[0].session).reduce((a, b) => (Number(b.w) - Number(a.w) || repsOf(b) - repsOf(a)) > 0 ? b : a);
  if (before.kg >= Math.min(result.kg, Number(top.w)) - 0.01 && before.repsTarget >= Math.min(result.repsTarget, repsOf(top))) return before;
  const kg = Math.max(before.kg, Math.min(result.kg, Number(top.w)));
  const same = before.kg === kg ? Number(before.repsTarget) || 0 : 0;
  const reps = Math.max(same, Math.min(Number(result.repsTarget) || repsOf(top), repsOf(top)));
  return {
    ...before, kg, repsTarget: reps, status: 'CONSOLIDATE', statusColor: 'var(--accent)', statusLabel: '🟡 Consolidam',
    progressionNote: `Ramanem la ${kg} kg si tintim ${reps} reps.`,
  };
}
