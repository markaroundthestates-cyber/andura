// ══ FREE LIFT — from assisted dips / pull-ups to the free ones (dp_assisted_to_free_v1) ══
// The help only ever got smaller: at the last pin the reps rose and nobody said "try without".
// When what he does with a little help says he has a few free reps, the lift proposal asks once
// (liftProposal.js findFreeProposal). The first free sessions start from what he can do, not
// from the bottom of the usual range, with no added weight.

import { freeVersionsOf, assistedVersionsOf, isAssisted, sessionsOf } from './assistedLift.js';
import { bodyweightNextSession } from './bodyweightNextSet.js';
import { isEnabled } from '../../util/featureFlags.js';

const DAY_MS = 86400000;
/** This many sessions in a row with little help. */
const SESSIONS = 3;
/** Little help: at most this share of the body weight. */
const LITTLE_HELP = 0.2;
/** Free reps his assisted sets must promise. */
const FREE_REPS = 5;
/** Longer without the lift is a break: first back to where he was. */
const BREAK_DAYS = 21;
/** His assisted sessions speak for the free lift this long. */
const SPEAK_DAYS = 56;
const FIRST_MIN = 3;
const FIRST_MAX = 6;
/** Kept in reserve on the first free day. */
const SPARE = 2;

/** The reps he could do without help, from one assisted session. @param {{kg: number, reps: number, hard: boolean, easy: boolean}} s @param {number} body */
const freeReps = (s, body) => 30 * (((body - s.kg) * (1 + (s.reps + (s.hard ? 0 : s.easy ? 3 : 2)) / 30)) / body - 1);

/**
 * The free versions of this assisted lift when he is ready to try one, else none.
 * @param {string} ex @param {ReadonlyArray<any>} rows its newest-first SET rows
 * @param {{ now: number, body: number|null, rMin: number }} o body = his real body weight; unknown = never ready
 * @returns {string[]}
 */
export function readyForFree(ex, rows, { now, body, rMin }) {
  if (!isEnabled('dp_assisted_to_free_v1') || !isAssisted(ex) || !(Number(body) > 0)) return [];
  const last = sessionsOf(rows).slice(0, SESSIONS);
  const kg = Number(body);
  const steady = last.length === SESSIONS
    && last.every((s, i) => (i === 0 ? now : /** @type {any} */ (last[i - 1]).ts) - s.ts < BREAK_DAYS * DAY_MS)
    && last.every((s) => s.kg <= kg * LITTLE_HELP && s.reps >= rMin && !s.hard && freeReps(s, kg) >= FREE_REPS);
  return steady ? freeVersionsOf(ex) : [];
}

/**
 * The rep target of a free dip / pull-up he came to from the assisted one, while he is still
 * under the usual range. `last` 0 = never done free.
 * @param {{ getLogs: (ex: string, n: number) => any[] }} dp @param {string} ex the free lift
 * @param {ReadonlyArray<any>} freeRows its newest-first SET rows, the 0 kg ones included
 * @param {{ now: number, body: number|null, rMin: number }} o
 * @returns {{ reps: number, last: number }|null} null = the usual target
 */
export function repsAfterAssisted(dp, ex, freeRows, { now, body, rMin }) {
  if (!isEnabled('dp_assisted_to_free_v1')) return null;
  const helped = assistedVersionsOf(ex).map((n) => sessionsOf(dp.getLogs(n, 24))[0])
    .filter((s) => s !== undefined && now - s.ts < SPEAK_DAYS * DAY_MS)
    .sort((a, b) => b.ts - a.ts)[0];
  if (!helped) return null;
  const done = bodyweightNextSession(freeRows, rMin);
  if (done) return done.last < rMin ? done : null;
  const can = Number(body) > 0 ? Math.floor(freeReps(helped, Number(body))) : 0;
  return { reps: Math.max(FIRST_MIN, Math.min(FIRST_MAX, can - SPARE)), last: 0 };
}
