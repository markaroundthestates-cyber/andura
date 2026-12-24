// ══ NORDIC DOSE ═ dp_lift_access_v1 (2026-12-24)
// The Nordic curl lowers the whole body on the hamstrings: five reps are a hard set. The library
// files it with the leg curls, so the plan asked for sets of 15 to 20, also right after a Romanian
// Deadlift. Its own dose: 2x5 once in the first week, 2x6 until three sessions are logged, then up to
// 3 sets of 6-8, and never beside a heavy hinge before that. The first time back after four weeks
// away is 2 sets of at most 6 again. A Glute-Ham Raise opens at 5 reps.

import { isEnabled } from '../../util/featureFlags.js';
import { getExerciseMetadata } from '../exerciseLibrary.js';
import { bodyweightNextSession } from './bodyweightNextSet.js';
import { KNEE_CURLS } from './barReady.js';
import { LONG_RETURN_DAYS } from '../schedule/returnSets.js';

const NORDIC = new Set(['Nordic Hamstring Curl', 'Eccentric Nordic Curl', 'Natural Glute-Ham Raise']);
const HINGE_RE = /deadlift|\brdl\b|good morning/i;
const DAY_MS = 86400000;
const FIRST_REPS = 5;
/** Sessions after which it is his. */
const KNOWN = 3;
/** Most sets of the lift that takes the ones left over (as dp/barReady.js). */
const MAX_SETS = 5;

/** @param {string} ex @returns {boolean} */
export const isNordic = (ex) => NORDIC.has(ex) && isEnabled('dp_lift_access_v1');

/** The days he did it, newest first. @param {ReadonlyArray<any>} rows */
function daysOf(rows) {
  const done = rows.filter((l) => l.baseline !== true && parseInt(String(l.reps), 10) > 0);
  return [...new Set(done.map((l) => new Date(Number(l.ts)).setHours(0, 0, 0, 0)))].sort((a, b) => b - a);
}

/** Not beside a heavy hinge of the day before it is his. @param {string} ex @param {ReadonlyArray<any>} rows @param {ReadonlyArray<string>} names the day's lifts @returns {boolean} */
export const besideHinge = (ex, rows, names) => isNordic(ex) && daysOf(rows).length < KNOWN && names.some((n) => HINGE_RE.test(n));

/**
 * Today's sets (at most) and reps of a lift with a dose of its own; null = the usual rules.
 * @param {string} ex @param {ReadonlyArray<any>} rows its rows, newest first @param {number} now
 * @returns {{ sets: number, ownReps?: { reps: number, last: number } }|null}
 */
export function doseOf(ex, rows, now) {
  if (ex === 'Glute-Ham Raise') {
    return isEnabled('dp_lift_access_v1') && daysOf(rows).length === 0 ? { sets: MAX_SETS, ownReps: { reps: FIRST_REPS, last: 0 } } : null;
  }
  if (!isNordic(ex)) return null;
  const days = daysOf(rows);
  if (days.length === 0) return { sets: 2, ownReps: { reps: FIRST_REPS, last: 0 } };
  const known = days.length >= KNOWN && now - Number(days[0]) < LONG_RETURN_DAYS * DAY_MS;
  // With a plate the usual steps go on, inside its range (dp/repRange.js).
  if (known && Number(rows[0]?.addedKg) > 0) return { sets: 3 };
  const next = bodyweightNextSession(rows, known ? 8 : 6);
  return { sets: known ? 3 : 2, ownReps: { reps: Math.min(known ? 10 : 6, next?.reps ?? FIRST_REPS), last: next?.last ?? 0 } };
}

/**
 * The dose on the day's lifts. A Nordic beside a hinge before he knows it, again in its first week, or
 * with sets left over (`need`: the hamstring sets the week still asks of today) that no other hamstring
 * lift of the day can take, gives its slot to a leg curl.
 * @template {{ name: string, sets?: number }} T
 * @param {ReadonlyArray<T>} exercises
 * @param {{ rowsOf: (name: string) => ReadonlyArray<any>, allowed: (name: string) => boolean, now: number, chosen?: ReadonlySet<string>, need?: number }} o
 * @returns {ReadonlyArray<T>}
 */
export function onOwnDose(exercises, { rowsOf, allowed, now, chosen, need = 0 }) {
  const hams = (/** @type {string} */ n) => getExerciseMetadata(n)?.muscle_target_primary === 'picioare-hamstrings';
  let out = exercises;
  exercises.forEach((e, i) => {
    const rows = rowsOf(e.name);
    const dose = doseOf(e.name, rows, now);
    if (!dose) return;
    const sets = Number(e.sets) || 0;
    const alone = !out.some((x, j) => j !== i && hams(x.name));
    const over = Math.max(0, (alone ? Math.max(sets, need) : sets) - dose.sets);
    const taker = over > 0 ? out.findIndex((x, j) => j !== i && hams(x.name) && !isNordic(x.name) && (Number(x.sets) || 0) + over <= MAX_SETS) : -1;
    if (isNordic(e.name) && !chosen?.has(e.name)) {
      const days = daysOf(rows);
      const early = besideHinge(e.name, rows, out.map((x) => x.name));
      const again = days.length === 1 && now - Number(days[0]) < 7 * DAY_MS;
      const curl = early || again || (days.length < KNOWN && over > 0 && taker < 0)
        ? KNEE_CURLS.find((n) => allowed(n) && !out.some((x) => x.name === n)) : undefined;
      if (curl) {
        out = out.map((x, j) => (j === i ? { ...x, name: curl } : x));
        return;
      }
    }
    out = out.map((x, j) => (j === i ? { ...x, sets: Math.min(sets, dose.sets), ...(dose.ownReps ? { ownReps: dose.ownReps } : {}) }
      : j === taker ? { ...x, sets: (Number(x.sets) || 0) + over } : x));
  });
  return out;
}
