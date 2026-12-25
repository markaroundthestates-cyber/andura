// ══ BODYWEIGHT LADDERS — no equipment, a variant he can do (dp_bodyweight_ladder_v1) ══
// With nothing to load, the variant is the load: a beginner without equipment opened with
// Pike and Diamond Push-ups, and nobody moved him either way. Each lift of these families becomes
// the variant his size, age, sex and level say he can do for a set (the same strength prior as a
// first load); every set at the top of the range moves him to the next one, a failed or very
// short one back to the easier one. The slot keeps its sets.

import { getExerciseMetadata } from '../exerciseLibrary.js';
import { getMetricType } from '../metricType.js';
import { isBodyweightExercise } from '../bodyweightLoad.js';
import { isEnabled } from '../../util/featureFlags.js';
import { bodyweightNextSession } from './bodyweightNextSet.js';
import { populationPriorE1RM } from './populationPrior.js';
import { bodyZeroAt } from './zeroTry.js';

/**
 * @typedef {{ like: string, reps: [number, number], rungs: ReadonlyArray<readonly [string, number]>, also?: ReadonlyArray<string> }} Ladder
 *   like  the barbell / machine lift whose strength prior speaks for the family
 *   reps  the range on every rung
 *   rungs easiest first, with the share of the body weight each one moves
 *   also  other lifts of the family: planned as one of the rungs (the march in a glute slot is
 *         glute work; a hamstring slot comes in as the slider curl)
 */

/** The easiest triceps version until dp_lift_access_v1; its sets count for the one that took its place. */
const CHAIR_DIP = 'Bench Dip Knees-Bent';
const CLOSE_INCLINE = 'Close-Grip Incline Push-up';
/** @type {Ladder} */
const TRICEPS = { like: 'Flat Barbell Bench', reps: [8, 15], also: ['Bench Dip', CHAIR_DIP, 'Bench Dip Feet-on-Floor'],
  rungs: [[CLOSE_INCLINE, 0.3], ['Knee Diamond Push-up', 0.55], ['Diamond Push-up', 0.75]] };
/** @type {Ladder} */
const TRICEPS_BEFORE = { ...TRICEPS, also: ['Bench Dip'], rungs: [[CHAIR_DIP, 0.3], ...TRICEPS.rungs.slice(1)] };
/** @type {ReadonlyArray<Ladder>} */
const LADDERS_NOW = [
  { like: 'Flat Barbell Bench', reps: [8, 15], also: ['Wide Push-up'],
    rungs: [['Wall Push-up', 0.2], ['Incline Push-up', 0.38], ['Knee Push-up', 0.5], ['Push-up', 0.64], ['Decline Push-up', 0.72]] },
  { like: 'Barbell Row', reps: [8, 15], rungs: [['Door Towel Row', 0.3], ['Inverted Row Table Low', 0.5]] },
  { like: 'OHP', reps: [8, 20], rungs: [['Wall Pike Push-up', 0.2], ['Pike Push-up', 0.5]] },
  TRICEPS,
  { like: 'Hip Thrust', reps: [12, 20], also: ['Glute Bridge March'],
    rungs: [['Glute Bridge Bodyweight', 0.55], ['Single-Leg Glute Bridge', 0.95]] },
  { like: 'Leg Curl', reps: [8, 15], rungs: [['Glute Bridge March', 0.3], ['Slider Hamstring Curl', 0.55]] },
  // Reps are all there is to add to a squat at home.
  { like: 'Squat', reps: [15, 20], rungs: [['Bodyweight Squat', 0.6]] },
  { like: 'Standing Calf Raise Machine', reps: [12, 20], rungs: [['Calf Raise Bodyweight', 1], ['Single-Leg Calf Raise Bodyweight', 2]] },
];
const LADDERS_BEFORE = LADDERS_NOW.map((l) => (l === TRICEPS ? TRICEPS_BEFORE : l));
const ladders = () => (isEnabled('dp_lift_access_v1') ? LADDERS_NOW : LADDERS_BEFORE);
const ROWS = 1;
const FLOOR_BACK = new Set(['Superman', 'Prone Y Raise', 'Prone T Raise']);
/** Most sets of one lift in a day, when two of a family become one. */
const MAX_SETS = 5;
const ladderOf = (/** @type {string} */ name) => ladders().find((l) => l.also?.includes(name) || l.rungs.some(([n]) => n === name));
/** One of the variants above. @param {string} name @returns {boolean} */
export const isRung = (name) => ladders().some((l) => l.rungs.some(([n]) => n === name));
/** Lifts on a bar he has: kept, unless he can do almost none; then the ladder of the same muscle. */
const ON_A_BAR = /** @type {Record<string, number>} */ ({ 'Pull-up': 1, 'Chin-up': 1, 'Inverted Row Bar': 1, Dip: 0 });

/** Strength per kg falls as the weight goes up: the priors speak for these body weights. */
const REF_KG = /** @type {Record<string, number>} */ ({ m: 82, f: 64 });
/** Asked on a first day: this share of what the prior says he can do. */
const FIRST_SHARE = 0.7;
const FIRST_MAX = 12;
/** The first time on a harder variant. */
const STEP_REPS = 5;
/** Fewer than this in the best set = the variant is too hard. */
const FEW = 5;
/** A variant that was too hard comes back after this long (as dp/tooHeavyFloor.js). */
const RETRY_MS = 45 * 86400000;
/** With no harder variant left the reps go on to here. */
const LAST_MAX = 30;

const repsOf = (/** @type {any} */ l) => parseInt(String(l?.reps), 10) || 0;

/** The sets of the last session, a deload week left out. @param {ReadonlyArray<any>} rows newest first */
function lastSets(rows) {
  const all = rows.filter((l) => l.dl !== true && repsOf(l) > 0);
  const key = (/** @type {any} */ l) => l.session ?? new Date(Number(l.ts)).toDateString();
  return all.filter((l) => key(l) === key(all[0]));
}

/** His sets on a rung, newest first; on the easiest triceps one, the chair dips it replaced too. @param {string} name @param {(name: string) => ReadonlyArray<any>} rowsOf */
function rungRows(name, rowsOf) {
  if (name !== CLOSE_INCLINE) return rowsOf(name);
  return [...rowsOf(name), ...rowsOf(CHAIR_DIP)].sort((a, b) => Number(b.ts) - Number(a.ts));
}

/** When he last found this variant too hard, else 0. @param {string} name @param {ReadonlyArray<any>} rows @param {number} now */
function tooHardAt(name, rows, now) {
  const sets = lastSets(rows);
  const done = Number(sets[0]?.ts) || 0;
  const zero = bodyZeroAt(name);
  const at = zero > done ? zero : sets.length && Math.max(...sets.map(repsOf)) < FEW ? done : 0;
  return now - at <= RETRY_MS ? at : 0;
}

/**
 * Reps the prior expects at this share of the body weight. @param {Ladder} ladder @param {number} share
 * @param {{ bodyweightKg?: number|null, sex?: string|null, experience?: string|null, age?: number|null }} who
 */
function expected(ladder, share, who) {
  const kg = Number(who.bodyweightKg);
  const max = populationPriorE1RM(ladder.like, who)?.e1rm ?? 0;
  if (!(max > 0)) return 0;
  const ref = REF_KG[String(who.sex).toLowerCase()] ?? kg;
  return 30 * ((max * Math.min(1, Math.cbrt(ref / kg))) / (kg * share) - 1);
}

/**
 * The rung for today and its reps. @param {Ladder} ladder
 * @param {{ who: Parameters<typeof expected>[2], rowsOf: (name: string) => ReadonlyArray<any>, allowed: (name: string) => boolean, now: number }} o
 * @returns {{ name: string, reps: number, last: number, easierOf?: string }|null}
 */
function rungFor(ladder, { who, rowsOf, allowed, now }) {
  const rungs = ladder.rungs.filter(([n]) => allowed(n));
  if (!rungs.length) return null;
  const [min, max] = ladder.reps;
  const seen = rungs.map(([name]) => {
    const rows = rungRows(name, rowsOf);
    return { name, rows, sets: lastSets(rows), hard: tooHardAt(name, rows, now) };
  });
  const at = (/** @type {number} */ i) => /** @type {(typeof seen)[number]} */ (seen[i]);
  const when = (/** @type {number} */ i) => Math.max(at(i).hard, Number(at(i).sets[0]?.ts) || 0);
  let cur = seen.reduce((best, _, i) => (when(i) > (best < 0 ? 0 : when(best)) ? i : best), -1);
  if (cur < 0) {
    const skill = (/** @type {string} */ n) => getExerciseMetadata(n)?.skill_level;
    rungs.forEach(([n, share], i) => { if (i === 0 || (skill(n) !== 'advanced' && expected(ladder, share, who) >= min)) cur = i; });
    const can = Math.floor(expected(ladder, /** @type {any} */ (rungs[cur])[1], who) * FIRST_SHARE);
    return { name: at(cur).name, reps: Math.max(min, Math.min(FIRST_MAX, can)), last: 0 };
  }
  if (at(cur).hard > 0 && cur > 0) {
    const down = at(cur - 1);
    const next = bodyweightNextSession(down.rows, max);
    return { name: down.name, reps: next?.reps ?? min, last: next?.last ?? 0, easierOf: at(cur).name };
  }
  const { sets, rows, name } = at(cur);
  const topped = sets.length >= 2 && sets.every((l) => repsOf(l) >= max) && !(Number(sets[0].rpe) >= 8.5);
  const free = cur + 1 < seen.length && !at(cur + 1).hard;
  if (topped && free) return { name: at(cur + 1).name, reps: STEP_REPS, last: 0 };
  const next = bodyweightNextSession(rows, free ? max : LAST_MAX);
  // Not one rep on the easiest variant: a short set is all there is to ask for.
  return next ? { name, reps: next.reps, last: next.last } : { name, reps: STEP_REPS, last: 0 };
}

/**
 * The reps of a variant he picked himself. @param {string} name
 * @param {{ who: Parameters<typeof expected>[2], rowsOf: (name: string) => ReadonlyArray<any> }} o
 * @returns {{ reps: number, last: number }|null} null = not a variant of these families
 */
export function ownRepsOf(name, { who, rowsOf }) {
  // A chair dip he picks himself is still asked for in his own reps.
  const ladder = isEnabled('dp_bodyweight_ladder_v1') ? [...ladders(), TRICEPS_BEFORE].find((l) => l.rungs.some(([n]) => n === name)) : null;
  if (!ladder) return null;
  const next = bodyweightNextSession(rowsOf(name), LAST_MAX);
  if (next) return next;
  const share = ladder.rungs.find(([n]) => n === name)?.[1] ?? 1;
  const can = Math.floor(expected(ladder, share, who) * FIRST_SHARE);
  return { reps: Math.max(STEP_REPS, Math.min(FIRST_MAX, can)), last: 0 };
}

/**
 * dp_lift_access_v1 — a slider curl given to somebody with weights at home asks for his own reps too, not
 * the 15 to 20 of a leg curl machine. @param {string} name
 */
export const slidesOwnReps = (name) => name === 'Slider Hamstring Curl' && isEnabled('dp_lift_access_v1');

/**
 * What is left for a muscle at home when none of his weights will do (a sore part, a bar over him): the floor, a wall,
 * a towel, the bar he already has. @type {Readonly<Record<string, ReadonlyArray<string>>>}
 */
const FLOOR_LIFTS = Object.freeze({
  umeri: ['Wall Pike Push-up'], triceps: [CLOSE_INCLINE, 'Knee Diamond Push-up'],
  'picioare-hamstrings': ['Slider Hamstring Curl'], spate: ['Inverted Row Bar', 'Inverted Row Bar Underhand'],
});
/** @param {string} name a lift @returns {ReadonlyArray<string>} the ones for its muscle */
export const floorLiftsFor = (name) => FLOOR_LIFTS[getExerciseMetadata(name)?.muscle_target_primary ?? ''] ?? [];

/** The other variants of a lift's family, the nearest first. @param {string} name @returns {string[]} */
export function otherRungs(name) {
  const ladder = ladderOf(name) ?? ladders()[ON_A_BAR[name] ?? -1];
  if (!ladder) return [];
  const i = ladder.rungs.findIndex(([n]) => n === name);
  return ladder.rungs.map(([n], k) => ({ n, far: i < 0 ? k : Math.abs(k - i) + (k > i ? 0.5 : 0) }))
    .filter((r) => r.n !== name).sort((a, b) => a.far - b.far).map((r) => r.n);
}

/**
 * Each lift of a session without equipment as the variant he can do, with its reps. Two lifts of
 * one family are one lift, with the sets of both; back work on the floor alone gets a pull.
 * @template {{ name: string, sets: number }} T @param {ReadonlyArray<T>} exercises
 * @param {{ who: Parameters<typeof expected>[2], rowsOf: (name: string) => ReadonlyArray<any>, allowed: (name: string) => boolean, now: number }} o
 * @returns {ReadonlyArray<T & { ownReps?: { reps: number, last: number }, easierOf?: string }>}
 */
export function onLadders(exercises, o) {
  if (!isEnabled('dp_bodyweight_ladder_v1')) return exercises;
  const pulls = exercises.some((e) => /\brow\b|pull-up|chin-up/i.test(e.name));
  const floorBack = pulls ? -1 : exercises.findIndex((e) => FLOOR_BACK.has(e.name));
  /** @type {Array<T & { ownReps?: { reps: number, last: number }, easierOf?: string }>} */
  const out = [];
  /** @type {Map<Ladder, number>} */
  const at = new Map();
  exercises.forEach((e, i) => {
    const bar = ON_A_BAR[e.name];
    const keep = bar !== undefined && !(tooHardAt(e.name, o.rowsOf(e.name), o.now) > 0);
    const ladder = keep ? undefined : i === floorBack ? ladders()[ROWS] : bar !== undefined ? ladders()[bar] : ladderOf(e.name);
    const first = ladder ? at.get(ladder) : undefined;
    if (first !== undefined) {
      const same = /** @type {T} */ (out[first]);
      out[first] = { ...same, sets: Math.max(same.sets, Math.min(MAX_SETS, same.sets + e.sets)) };
      return;
    }
    const fit = ladder ? rungFor(ladder, o) : null;
    if (!ladder || !fit) {
      // Nothing to hang from him: a lift of his own body goes on in reps.
      const own = getMetricType(e.name) === 'reps' && isBodyweightExercise(e.name) ? bodyweightNextSession(o.rowsOf(e.name), LAST_MAX) : null;
      out.push(own ? { ...e, ownReps: own } : e);
      return;
    }
    at.set(ladder, out.length);
    const { name, reps, last, easierOf = bar !== undefined ? e.name : undefined } = fit;
    out.push({ ...e, name, ownReps: { reps, last }, ...(easierOf ? { easierOf } : {}) });
  });
  return out;
}
