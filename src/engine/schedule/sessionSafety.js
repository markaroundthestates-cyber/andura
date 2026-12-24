// ══ SESSION SAFETY — which heavy lifts share a session, and in what order (dp_session_back_load_v1) ══
// (safety review 2026-12-24). Regular bar lifters got a bar squat, a heavy hinge and a bent-over row in
// one session, the row first, and the bench after the shoulder and triceps work. Swaps keep the slot
// and its sets; the order is a pure reorder of the finished list.

import { EXERCISE_METADATA, getExerciseMetadata } from '../exerciseLibrary.js';
import { consensusScore } from '../exerciseConsensus.js';
import { isUnsupportedRow } from '../movementExclusion.js';
import { isBarBench, isBarSquat, isHeavyHinge } from '../dp/backLoad.js';
import { bentOver } from '../dp/barReady.js';
import { canonicalLoggedName } from '../dp/logIdentity.js';
import { chestIsoAfterPress, chestPressKind } from './bigMuscleIsoOrder.js';

const SLIDER = 'Slider Hamstring Curl';
const MAIN_SETS = 3;
const ROW_PALMS_UP = 'Inverted Row Bar Underhand';
const muscleOf = (/** @type {string} */ n) => getExerciseMetadata(n)?.muscle_target_primary;
const typeOf = (/** @type {string} */ n) => getExerciseMetadata(n)?.equipment_type;

/** @typedef {{ allowed: (name: string) => boolean, regular: ReadonlyMap<string, number>, done?: ReadonlyArray<string> }} Pick allowed = his gym has it and nothing (pain, refusal) speaks against it; done = this morning's lifts, in the evening half of a day */

/** The coach's lifts of a muscle that pass, his own first. @param {string} muscle @param {(n: string) => boolean} is @param {Pick['regular']} regular */
function choices(muscle, is, regular) {
  return Object.keys(EXERCISE_METADATA)
    .filter((n) => EXERCISE_METADATA[n].status === 'CORE_AUTO' && EXERCISE_METADATA[n].muscle_target_primary === muscle && is(n))
    .sort((a, b) => Number(regular.has(b)) - Number(regular.has(a)) || consensusScore(b) - consensusScore(a) || a.localeCompare(b));
}

/**
 * Each lift of a kind gives its slot, with its sets, to the first free choice. In the place of
 * a main lift, or with three sets, it keeps at least three through the time trims (keepsSets).
 * @template {{ name: string }} T
 * @param {ReadonlyArray<T>} exercises @param {(n: string) => boolean} is @param {(n: string) => string[]} to
 * @param {Pick['allowed']} allowed
 * @returns {ReadonlyArray<T>} the same array when there is none, or one has nowhere to go
 */
function swapAll(exercises, is, to, allowed) {
  const taken = new Set(exercises.map((e) => e.name));
  let stuck = false;
  const out = exercises.map((e) => {
    if (!is(e.name)) return e;
    const name = to(e.name).find((n) => !taken.has(n) && allowed(n));
    if (!name) { stuck = true; return e; }
    taken.add(name);
    return { ...e, name, ...(getExerciseMetadata(e.name)?.tier === 1 || Number(/** @type {any} */ (e).sets) >= MAIN_SETS ? { keepsSets: true } : {}) };
  });
  return stuck || out.every((e, i) => e === exercises[i]) ? exercises : out;
}

const legCurls = (/** @type {Pick['regular']} */ regular) => [...choices('picioare-hamstrings', (n) => /leg curl/i.test(n), regular), SLIDER];

/** @param {ReadonlyArray<string>} names */
const threeHeavy = (names) => [isBarSquat, isHeavyHinge, isUnsupportedRow].every((is) => names.some(is));

/**
 * At most two of bar squat, heavy hinge and unsupported row. The row goes first: it is the last of the
 * three, and a supported one trains the same back; with none, the hinge becomes a leg curl.
 * @template {{ name: string }} T
 * @param {ReadonlyArray<T>} exercises @param {Pick} o
 * @param {boolean} [rowsTurn] the week has had a hinge and not yet his own row: the hinge gives first
 * @returns {ReadonlyArray<T>}
 */
export function twoOnTheBack(exercises, { allowed, regular, done = [] }, rowsTurn = false) {
  if (!threeHeavy([...done, ...exercises.map((e) => e.name)])) return exercises;
  const rows = [...choices('spate', (n) => /\brow\b/i.test(n) && !bentOver(n), regular), ROW_PALMS_UP];
  // A cable row still asks the lower back to hold him up.
  const lying = rows.filter((n) => regular.has(n) || typeOf(n) !== 'cable');
  const row = () => swapAll(exercises, isUnsupportedRow, () => [...lying, ...rows], allowed);
  const curl = () => swapAll(exercises, isHeavyHinge, () => legCurls(regular), allowed);
  for (const swap of rowsTurn ? [curl, row] : [row, curl]) {
    const out = swap();
    if (out !== exercises) return out;
  }
  // Nothing supported: at least one hand on the bench.
  return swapAll(exercises, isUnsupportedRow, () => ['DB Row'], allowed);
}

/**
 * Days of this week, before today, with a lift of the kind.
 * @param {ReadonlyArray<{ ex?: string, ts?: number }>} rows @param {Date} now @param {(n: string) => boolean} is @returns {number}
 */
export function daysThisWeek(rows, now, is) {
  const from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7)).getTime();
  const to = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return new Set(rows.filter((l) => Number(l?.ts) >= from && Number(l.ts) < to && is(canonicalLoggedName(String(l.ex))))
    .map((l) => new Date(Number(l.ts)).toDateString())).size;
}

/**
 * Has the week had its heavy hinges? In a gym with a leg curl the builder leads with it and two hinge
 * days are fine; only a third one rests.
 * @param {number} days hinge days so far @param {Pick} o @returns {boolean}
 */
export const hingesHad = (days, { allowed, regular }) => days >= (legCurls(regular).some((n) => n !== SLIDER && allowed(n)) ? 2 : 1);

/**
 * The week has had its heavy hinges: a curl, after the big leg lifts.
 * @template {{ name: string, sets: number }} T
 * @param {ReadonlyArray<T>} exercises
 * @param {{ days: number, need: number }} week hinge days so far; hamstring sets it needs today (a repeat hinge comes with fewer)
 * @param {Pick} o @returns {ReadonlyArray<T>}
 */
export function hingeRests(exercises, { days, need }, { allowed, regular }) {
  if (!hingesHad(days, { allowed, regular })) return exercises;
  const out = swapAll(exercises, isHeavyHinge, () => legCurls(regular), allowed);
  if (out === exercises) return exercises;
  const from = out.findIndex((e, i) => e !== exercises[i]);
  const others = out.reduce((n, e, i) => n + (i !== from && muscleOf(e.name) === 'picioare-hamstrings' ? e.sets : 0), 0);
  const curl = /** @type {T} */ (out[from]);
  const own = { ...curl, sets: Math.max(curl.sets, Math.min(MAIN_SETS, Math.ceil(need) - others)) };
  const to = out.findLastIndex((e) => getExerciseMetadata(e.name)?.tier === 1 && /^picioare|^fese/.test(muscleOf(e.name) ?? ''));
  const rest = out.filter((_, i) => i !== from);
  rest.splice(Math.max(from, to), 0, own);
  return rest;
}

const isDip = (/** @type {string} */ n) => /\bdips?\b/i.test(n);
/** Overhead presses, dips and triceps work take reps off a bench done after them. @param {string} n */
const tiresTheBench = (n) => isDip(n) || muscleOf(n) === 'triceps'
  || (muscleOf(n) === 'umeri' && /press|\bohp\b|push-up|jerk/i.test(n));
/** Chest presses, then a close-grip bench, then what tires them; -1 = the rest. @param {string} n */
const pressRank = (n) => (chestPressKind(n) !== null && !isDip(n) ? 0 : !tiresTheBench(n) ? -1 : isBarBench(n) ? 1 : 2);

/**
 * Must `name` not stand before `lift`? A heavy hinge or an unsupported row before a bar squat, what tires the
 * bench before a bar bench.
 * @param {string} name @param {string} lift @returns {boolean}
 */
export const waitsFor = (name, lift) => (isBarSquat(lift) && (isHeavyHinge(name) || isUnsupportedRow(name)))
  || (isBarBench(lift) && tiresTheBench(name) && pressRank(name) > pressRank(lift));

/** A shoulder or arms focus, whose own lift opens the day. @param {Iterable<string>} leading focus groups @returns {boolean} */
export const armsOrShouldersLead = (leading) => {
  const lead = new Set(leading);
  return !lead.has('piept') && ['umeri', 'biceps', 'triceps'].some((g) => lead.has(g));
};

/**
 * Behind the first lift of a shoulder or arms focus the bench is a machine or dumbbell press, when he has one.
 * @template {{ name: string }} T
 * @param {ReadonlyArray<T>} exercises @param {Pick} o @returns {ReadonlyArray<T>}
 */
export function benchOffTheBar(exercises, { allowed, regular, done = [] }) {
  const first = done[0] ?? exercises[0]?.name;
  if (!first || !tiresTheBench(first)) return exercises;
  return exercises.map((e, i) => ((i === 0 && !done.length) || !isBarBench(e.name) ? e
    : swapAll([e], () => true, (n) => choices(muscleOf(n) ?? '', (x) => ['machine', 'dumbbell'].includes(typeOf(x) ?? '')
      && getExerciseMetadata(x)?.tier === 1 && chestPressKind(x) === chestPressKind(n), regular)
      .sort((a, b) => Number(/smith/i.test(a)) - Number(/smith/i.test(b)) || Number(regular.has(b)) - Number(regular.has(a))),
    (x) => !exercises.some((y) => y.name === x) && allowed(x))[0] ?? e));
}

/** The ranked lifts in each other's places. @template T @param {T[]} list @param {(e: T) => number} rank -1 = keeps its place @returns {T[]} */
function byRank(list, rank) {
  const inOrder = list.filter((e) => rank(e) >= 0).sort((a, b) => rank(a) - rank(b));
  let next = 0;
  return list.map((e) => (rank(e) >= 0 ? /** @type {T} */ (inOrder[next++]) : e));
}

/** The bar squat, the heavy hinge, the unsupported row. @template T @param {T[]} list @param {(e: T) => string} nameOf @returns {T[]} */
const heavyInOrder = (list, nameOf) => (!list.some((e) => isBarSquat(nameOf(e))) ? list
  : byRank(list, (e) => (isBarSquat(nameOf(e)) ? 0 : isHeavyHinge(nameOf(e)) ? 1 : isUnsupportedRow(nameOf(e)) ? 2 : -1)));

/** The bar bench before what tires it. @template T @param {T[]} list @param {(e: T) => string} nameOf @param {number} from places kept at the front @returns {T[]} */
function benchInOrder(list, nameOf, from) {
  const bench = list.findLastIndex((e, i) => i >= from && isBarBench(nameOf(e)));
  const upTo = new Set(list.slice(from, bench + 1));
  return byRank(list, (e) => (upTo.has(e) ? pressRank(nameOf(e)) : -1));
}

const moved = (/** @type {ReadonlyArray<unknown>} */ a, /** @type {ReadonlyArray<unknown>} */ b) => a.some((e, i) => e !== b[i]);

/**
 * The bar squat before the heavy hinge, both before an unsupported row; the bar bench before the lifts
 * that tire it. They trade places, so what stands between them stays there. PURE reorder.
 * @template T
 * @param {ReadonlyArray<T>} exercises @param {(e: T) => string} nameOf the library (English) name
 * @param {{ leading?: Iterable<string>, keepFirst?: boolean }} [o] keepFirst = the first lift is the focus's own
 * @returns {T[]} the same array when nothing moves
 */
export function safeOrder(exercises, nameOf, { leading = [], keepFirst = false } = {}) {
  let list = heavyInOrder(/** @type {T[]} */ (exercises), nameOf);
  const pressed = benchInOrder(list, nameOf, keepFirst ? 1 : 0);
  if (moved(pressed, list)) {
    // A shoulder press may now stand before the fly.
    list = chestIsoAfterPress(pressed.map((e) => ({ name: nameOf(e), e })), leading).map((x) => x.e);
  }
  return moved(list, exercises) ? list : /** @type {T[]} */ (exercises);
}

/** The rules a day breaks: a third heavy kind, the heavy lifts out of order, the bench after what tires it. @param {string[]} names @returns {boolean[]} */
const faults = (names) => {
  const itself = (/** @type {string} */ n) => n;
  return [threeHeavy(names), moved(heavyInOrder(names, itself), names), moved(benchInOrder(names, itself, 0), names)];
};

/**
 * A replacement for one lift of the day: does it break a rule that the lift there now keeps?
 * @param {ReadonlyArray<string>} session the day's lifts in order @param {number} at @param {string} name
 * @param {boolean} hingesRest the week has had its heavy hinges (hingesHad) @returns {boolean}
 */
export function breaksDay(session, at, name, hingesRest) {
  if (hingesRest && !isHeavyHinge(session[at] ?? '') && isHeavyHinge(name)) return true;
  // One late bench in the day already does not make room for a second.
  if (isBarBench(name) && !isBarBench(session[at] ?? '') && session.slice(0, at).some(tiresTheBench)) return true;
  const was = faults([...session]);
  return faults(session.map((n, i) => (i === at ? name : n))).some((f, i) => f && !was[i]);
}
