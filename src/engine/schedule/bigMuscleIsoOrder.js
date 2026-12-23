// dp_lat_iso_before_curls_v1 / dp_chest_iso_before_triceps_v1 (founder 2026-12-22) — the big
// muscle is finished before the arms: the lat isolation (straight-arm pulldown, pullover)
// comes before the first biceps curl, the chest fly before the first triceps isolation.
// All are isolations, so the tier sort left them in pick order, behind the arm work; he
// moved them forward himself. PURE reorder: same exercises, same sets.

import { getExerciseMetadata } from '../exerciseLibrary.js';

const RULES = Object.freeze({
  spate: { arm: 'biceps', re: /straight[-\s]?arm|pullover/i },
  piept: { arm: 'triceps', re: /\bfly\b|pec deck/i },
});
/** @param {string} name @param {string} group */
const isIsolationOf = (name, group) => {
  const meta = getExerciseMetadata(name);
  return (meta?.tier ?? 2) > 1 && meta?.muscle_target_primary === group;
};

/**
 * @template {{name: string}} T
 * @param {T[]} exercises
 * @param {'spate'|'piept'} group the big muscle
 * @param {Iterable<string>} leading groups the session puts first (focus / weak group)
 * @returns {T[]} the same array when nothing moves
 */
export function isolationBeforeArms(exercises, group, leading) {
  const { arm, re } = RULES[group];
  const lead = new Set(leading);
  if (lead.has(arm) && !lead.has(group)) return exercises; // an arms focus keeps its arm work first
  const first = exercises.findIndex((e) => isIsolationOf(e.name, arm));
  if (first < 0) return exercises;
  const late = exercises.filter((e, i) => i > first && re.test(e.name) && isIsolationOf(e.name, group));
  if (late.length === 0) return exercises;
  const rest = exercises.filter((e) => !late.includes(e));
  return [...rest.slice(0, first), ...late, ...rest.slice(first)];
}

/**
 * dp_chest_iso_after_press_v1 (founder 2026-12-22, his push day ran press, incline, shoulder
 * press, lateral raise, pec deck) — the chest is finished in one go: the fly comes right after
 * the last chest press when shoulder work would separate them. PURE reorder.
 * @template {{name: string}} T
 * @param {T[]} exercises
 * @param {Iterable<string>} leading groups the session puts first (focus / weak group)
 * @returns {T[]} the same array when nothing moves
 */
export function chestIsoAfterPress(exercises, leading) {
  const lead = new Set(leading);
  if (lead.has('umeri') && !lead.has('piept')) return exercises; // a shoulder focus keeps its place
  const groupOf = (/** @type {string} */ n) => getExerciseMetadata(n)?.muscle_target_primary;
  const isFly = (/** @type {string} */ n) => RULES.piept.re.test(n) && isIsolationOf(n, 'piept');
  const press = exercises.findLastIndex((e) => groupOf(e.name) === 'piept' && !isFly(e.name));
  if (press < 0) return exercises;
  const shoulder = exercises.findIndex((e, i) => i > press && groupOf(e.name) === 'umeri');
  if (shoulder < 0) return exercises;
  const late = exercises.filter((e, i) => i > shoulder && isFly(e.name));
  if (late.length === 0) return exercises;
  const rest = exercises.filter((e) => !late.includes(e));
  return [...rest.slice(0, shoulder), ...late, ...rest.slice(shoulder)];
}

/**
 * dp_chest_iso_after_all_presses_v1 (plan check 2026-12-23) - a chest press behind the first chest fly
 * (a push-up on a dumbbell day) moves right ahead of it. PURE reorder.
 * @template {{name: string}} T
 * @param {T[]} exercises
 * @returns {T[]} the same array when nothing moves
 */
export function chestPressFirst(exercises) {
  const isChest = (/** @type {T} */ e) => getExerciseMetadata(e.name)?.muscle_target_primary === 'piept';
  const isFly = (/** @type {T} */ e) => RULES.piept.re.test(e.name) && isIsolationOf(e.name, 'piept');
  const fly = exercises.findIndex(isFly);
  if (fly < 0) return exercises;
  const late = exercises.filter((e, i) => i > fly && isChest(e) && !isFly(e));
  if (late.length === 0) return exercises;
  const rest = exercises.filter((e) => !late.includes(e));
  return [...rest.slice(0, fly), ...late, ...rest.slice(fly)];
}

const INCLINE = /incline/i;
/** The two chest presses that trade places; decline presses, dips and push-ups are neither.
 *  @param {string} name @returns {'incline' | 'flat' | null} */
export function chestPressKind(name) {
  if (getExerciseMetadata(name)?.muscle_target_primary !== 'piept' || !/press|bench/i.test(name) || /decline|push-up/i.test(name)) return null;
  return INCLINE.test(name) ? 'incline' : 'flat';
}

/** The chest presses in each other's places, those of one kind first. PURE reorder.
 * @template T @param {ReadonlyArray<T>} exercises @param {(e: T) => string} nameOf @param {'incline' | 'flat'} first
 * @returns {T[]} the same array when nothing moves */
export function pressesByKind(exercises, nameOf, first) {
  const list = /** @type {T[]} */ (exercises);
  const presses = list.filter((e) => chestPressKind(nameOf(e)) !== null);
  const isFirst = (/** @type {T} */ e) => chestPressKind(nameOf(e)) === first;
  const inOrder = [...presses.filter(isFirst), ...presses.filter((e) => !isFirst(e))];
  if (inOrder.every((e, i) => e === presses[i])) return list;
  let next = 0;
  return list.map((e) => (presses.includes(e) ? /** @type {T} */ (inOrder[next++]) : e));
}

/**
 * dp_incline_first_v1 (founder 2026-12-23) - on a day with a flat and an incline press the incline
 * comes first. They trade places, so what stands between them (a row on an upper day) stays there.
 * Decline presses, dips and push-ups keep theirs. PURE reorder.
 * @template T
 * @param {ReadonlyArray<T>} exercises
 * @param {(e: T) => string} nameOf the library (English) name
 * @returns {T[]} the same array when nothing moves
 */
export function inclineFirst(exercises, nameOf) {
  return pressesByKind(exercises, nameOf, 'incline');
}

const REAR_DELT =/rear delt|reverse pec deck|face pull/i;

/**
 * dp_rear_delt_before_curls_v1 (founder 2026-12-22) — on a day that trains the back, the rear
 * delts come before the curls: a tired grip or forearm then only costs the curls. PURE reorder.
 * @template {{name: string}} T
 * @param {T[]} exercises
 * @param {Iterable<string>} leading groups the session puts first (focus / weak group)
 * @returns {T[]} the same array when nothing moves
 */
export function rearDeltBeforeCurls(exercises, leading) {
  if (new Set(leading).has('biceps')) return exercises; // an arms focus keeps its curls first
  const curl = exercises.findIndex((e) => isIsolationOf(e.name, 'biceps'));
  if (curl < 0 || !exercises.some((e) => getExerciseMetadata(e.name)?.muscle_target_primary === 'spate')) return exercises;
  const late = exercises.filter((e, i) => i > curl && REAR_DELT.test(e.name) && isIsolationOf(e.name, 'umeri'));
  if (late.length === 0) return exercises;
  const rest = exercises.filter((e) => !late.includes(e));
  return [...rest.slice(0, curl), ...late, ...rest.slice(curl)];
}

/**
 * dp_shrug_after_curls_v1 (founder 2026-12-23) - a heavy shrug hangs from the fingers: before the curls
 * it tires the grip and the forearms of anyone who trains without straps. It goes right after the last
 * curl. PURE reorder.
 * @template {{name: string}} T
 * @param {T[]} exercises
 * @returns {T[]} the same array when nothing moves
 */
export function shrugAfterCurls(exercises) {
  const lastCurl = exercises.findLastIndex((e) => isIsolationOf(e.name, 'biceps'));
  const early = exercises.filter((e, i) => i < lastCurl && /\bshrug\b/i.test(e.name) && isIsolationOf(e.name, 'spate'));
  if (early.length === 0) return exercises;
  const upToCurl = exercises.slice(0, lastCurl + 1).filter((e) => !early.includes(e));
  return [...upToCurl, ...early, ...exercises.slice(lastCurl + 1)];
}

const LEGS = new Set(['picioare-quads', 'picioare-hamstrings', 'fese']);

/**
 * dp_calves_close_legs_v1 (founder 2026-12-22, his leg day split two calf lifts with the hip
 * abduction) — the calves close the leg work back to back, straight knee before seated. Core
 * work stays after them. PURE reorder.
 * @template {{name: string}} T
 * @param {T[]} exercises
 * @param {Iterable<string>} leading groups the session puts first (focus / weak group)
 * @returns {T[]} the same array when nothing moves
 */
export function calvesCloseLegs(exercises, leading) {
  const lead = new Set(leading);
  if (lead.has('gambe') && ![...LEGS].some((g) => lead.has(g))) return exercises; // weak calves keep their place
  const groupOf = (/** @type {string} */ n) => getExerciseMetadata(n)?.muscle_target_primary ?? '';
  const calves = exercises.filter((e) => groupOf(e.name) === 'gambe');
  if (calves.length === 0) return exercises;
  const rest = exercises.filter((e) => !calves.includes(e));
  const lastLeg = rest.findLastIndex((e) => LEGS.has(groupOf(e.name)));
  if (lastLeg < 0) return exercises;
  const seated = (/** @type {T} */ e) => /seated/i.test(e.name);
  const out = [...rest.slice(0, lastLeg + 1), ...calves.filter((e) => !seated(e)), ...calves.filter(seated), ...rest.slice(lastLeg + 1)];
  return out.every((e, i) => e === exercises[i]) ? exercises : out;
}

/**
 * dp_core_closes_day_v1 (plan check 2026-12-23) - the ab work closes the day, after the calves; only
 * grip work may follow it. A tired trunk ahead of a squat, hinge or row costs the bigger lift, so
 * no weak-group exception here. PURE reorder.
 * @template T
 * @param {T[]} exercises
 * @param {(e: T) => string} nameOf the library (English) name
 * @returns {T[]} the same array when nothing moves
 */
export function coreLast(exercises, nameOf) {
  const groupOf = (/** @type {T} */ e) => getExerciseMetadata(nameOf(e))?.muscle_target_primary;
  const rank = (/** @type {T} */ e) => (groupOf(e) === 'antebrate' ? 2 : groupOf(e) === 'core' ? 1 : 0);
  if (!exercises.some((e, i) => rank(e) === 1 && exercises.slice(i + 1).some((x) => rank(x) === 0))) return exercises;
  return [0, 1, 2].flatMap((r) => exercises.filter((e) => rank(e) === r));
}
