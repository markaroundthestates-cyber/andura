// ══ LIFTS A SORE PART DOES NOT GET (dp_pain_safer_lift_v1, 2026-12-24) ══════════════
// The movement tokens of movementExclusion.js know a pattern, not a lift: with a sore shoulder "press"
// took the chest machines out and left the bar bench; a sore wrist, hip, ankle or chest took nothing out
// and the painful lift came back as its twin. One short list per part, by name. The parts ride in the same
// exclusion set as the tokens, so the plan, the swaps and the ladders read one rule.

import { getExerciseMetadata } from '../exerciseLibrary.js';

/** @typedef {{ muscle_target_primary?: string, equipment_type?: string }} Meta */

/** @param {string} part */
const markerOf = (part) => `__pain_${part}__`;
export const BACK_PAIN_SENTINEL = markerOf('back');
/** Not today: a sore shoulder presses overhead on one day of the week (isPressDay). */
export const NO_SHOULDER_PRESS_SENTINEL = '__no_shoulder_press__';
/** The reps of that press, whatever the goal. @type {[number, number]} */
export const SORE_PRESS_REPS = [10, 15];
/** The one the coach plans. */
const SORE_PRESS = 'Landmine Shoulder Press';

/** Big-11 group of the report (PAIN_REGION_GROUP_MAP) -> the part that hurts. Knees keep their tokens.
 *  @type {Readonly<Record<string, string>>} */
const PART_OF_GROUP = Object.freeze({
  umeri: 'shoulder', triceps: 'elbow', biceps: 'elbow', spate: 'back', antebrate: 'wrist', fese: 'hip', gambe: 'ankle', piept: 'chest',
});
/** @param {string} group @returns {string|null} the marker of a painful group */
export const painMarker = (group) => (PART_OF_GROUP[group] ? markerOf(PART_OF_GROUP[group]) : null);

/** The presses a sore shoulder keeps: angled or neutral grip. */
const KIND_PRESS_RE = /landmine|neutral/;
/** @param {string} name */
export const isKindPress = (name) => KIND_PRESS_RE.test(name.toLowerCase()) && /press/i.test(name)
  && getExerciseMetadata(name)?.muscle_target_primary === 'umeri';

// Rows held by the back alone. The chest-supported ones, the machines and the cables stay.
const HELD_BY_BACK_RE = /bent.?over|pendlay|yates|^(paused |snatch.?grip )?barbell row|^(landmine )?t.?bar row$|trap bar row|meadows row|kroc row|smith machine row/;
const LOADED_CARRY_RE = /farmer|carry/;
const STILL_CORE_RE = /pallof|^(side )?plank$|^plank with|^dead bug|^bird dog/;
/** @param {Meta} m @param {string} n */
const onBar = (m, n) => m.equipment_type === 'barbell' || /smith/.test(n);

/** @type {Readonly<Record<string, (n: string, token: string, m: Meta) => boolean>>} n = name in lower case, token = movementKey's */
const HURTS = Object.freeze({
  shoulder: (n, token, m) => {
    if (token === 'pull-up' || token === 'chin-up' || token === 'dip') return true;
    if (/overhead|\bhang|toes-to-bar|windshield|garhammer|low bar|push jerk/.test(n)) return true;
    // Filed under back or forearm, held up by the neck and the shoulders.
    if (/shrug|pullover/.test(n) || LOADED_CARRY_RE.test(n)) return true;
    if (m.muscle_target_primary === 'umeri') return token === 'press' && !KIND_PRESS_RE.test(n);
    if (m.muscle_target_primary === 'triceps') return token === 'press' || /smith/.test(n);
    if (m.muscle_target_primary !== 'piept') return false;
    if (/push-?up/.test(n)) return /decline|archer|clap|plyometric|wide|single-arm/.test(n);
    if (onBar(m, n) || /crossover|wide/.test(n)) return true;
    // Dumbbells open the shoulder at the bottom; a machine or a cable at chest height does not.
    return m.equipment_type === 'dumbbell' ? !/neutral/.test(n) : /incline|decline.*fly/.test(n);
  },
  elbow: (n, token, m) => {
    if (token === 'chin-up' || /preacher|diamond/.test(n)) return true;
    if (token === 'dip') return m.muscle_target_primary !== 'core';
    // The forearm muscles pull on the elbow itself, in a curl and in a grip.
    if (m.muscle_target_primary === 'antebrate') return true;
    return m.muscle_target_primary === 'triceps' && /lying|decline|tate/.test(n);
  },
  back: (n, token, m) => {
    if (token === 'squat') return n !== 'bodyweight squat';
    if (/shrug/.test(n) || LOADED_CARRY_RE.test(n)) return true;
    if (HELD_BY_BACK_RE.test(n) && !/chest.?supported/.test(n)) return true;
    if (/walking lunge|step-?up/.test(n) || (token === 'lunge' && m.equipment_type === 'barbell')) return true;
    if (m.muscle_target_primary === 'umeri') return /push (press|jerk)|standing db press|\bz press/.test(n) || (token === 'press' && m.equipment_type === 'barbell');
    return m.muscle_target_primary === 'core' && !STILL_CORE_RE.test(n);
  },
  wrist: (n, token, m) => m.muscle_target_primary === 'antebrate' || /wrist|sledgehammer|front squat|front rack|\bclean\b|bench dip|handstand/.test(n)
    || (/push-?up/.test(n) && !/wall|incline/.test(n))
    || (/curl/.test(n) && !/leg|hamstring|nordic/.test(n) && (m.equipment_type === 'barbell' || /ez-?bar|straight bar/.test(n))),
  // The lunge on the spot and the step-up are the walking lunge's twins.
  hip: (n, token) => (token === 'squat' && !/^bodyweight squat|calf/.test(n)) || /copenhagen|adduction|lunge|step-?up/.test(n),
  ankle: (n, token, m) => /lunge|step-?up/.test(n)
    || (m.muscle_target_primary === 'gambe' && !/tibialis/.test(n) && (/single-leg/.test(n) || !/seated|leg press/.test(n))),
  chest: (n, token, m) => {
    if (m.muscle_target_primary !== 'piept' && m.muscle_target_primary !== 'triceps') return false;
    return token === 'dip' || (onBar(m, n) && /press|bench/.test(n)) || (m.muscle_target_primary === 'piept' && /fly|crossover|pec deck/.test(n));
  },
});
const PARTS = Object.keys(HURTS);

/** Does this exclusion set hold a painful part with its own list? @param {Set<string>|null|undefined} tokens */
export const hasSorePart = (tokens) => !!tokens && PARTS.some((part) => tokens.has(markerOf(part)));

/**
 * Does one of the painful parts in this exclusion set rule the lift out?
 * @param {string} name @param {string} token movementKey token @param {Meta|null|undefined} meta @param {Set<string>} tokens
 */
export function hurtsSorePart(name, token, meta, tokens) {
  const n = String(name).toLowerCase();
  return PARTS.some((part) => tokens.has(markerOf(part)) && HURTS[part](n, token, meta ?? {}))
    || (tokens.has(NO_SHOULDER_PRESS_SENTINEL) && isKindPress(String(name)));
}

/** Lifts outside the coach's list that carry a muscle while the part hurts, when little else does.
 *  @type {Readonly<Record<string, ReadonlyArray<string>>>} */
const STAND_INS = Object.freeze({
  ankle: ['Seated DB Calf Raise', 'Seated BB Calf Raise'],
  wrist: ['Wall Pike Push-up', 'Wall Push-up'],
});
/** @param {string} name @param {Set<string>|null|undefined} tokens */
export const soreStandIn = (name, tokens) => !!tokens?.size
  && Object.entries(STAND_INS).some(([part, names]) => names.includes(name) && tokens.has(markerOf(part)));

/** What takes the sets first; his own regular lifts still lead. @type {Readonly<Record<string, ReadonlyArray<string>>>} */
const FIRST = Object.freeze({
  shoulder: ['Cable Triceps Pushdown Rope', 'Cable Triceps Pushdown Straight Bar', 'Cable Triceps Pushdown V-bar', 'Cable Triceps Pushdown Single-Arm'],
  elbow: ['Cable Triceps Pushdown Rope', 'Cable Curl', 'Hammer Curl'],
});
/** What does not take the slot a sore shoulder leaves in the back, unless it is his: it tires the hamstrings, and the
 *  leg day after it lost its leg curl. */
const TIRES_HAMSTRINGS_RE = /hyperext|back extension/i;
/** A sore back rows with the chest on a pad or sitting at the cable, in this order; the T-bar machine is what is left without them. */
const HALF_HELD_ROW = 'T-Bar Row Machine';
const HELD_ROWS = Object.freeze(['Chest-Supported Row', 'Chest-Supported DB Row', 'Hammer Strength Row', 'Cable Row']);

/**
 * The pool of one muscle with the kinder lifts first. The same list when nothing hurts.
 * @template {{ name: string, score?: number, meta?: Meta }} T
 * @param {T[]} pool @param {Set<string>|null|undefined} tokens @param {{ has: (name: string) => boolean }|null|undefined} regular
 * @returns {T[]}
 */
export function sorePartOrder(pool, tokens, regular) {
  if (!hasSorePart(tokens)) return pool;
  const first = Object.entries(FIRST).flatMap(([part, names]) => (tokens?.has(markerOf(part)) ? names : []));
  const his = pool.findIndex((e) => !regular?.has(e.name));
  const rank = (/** @type {T} */ e, /** @type {number} */ i) => {
    if (soreStandIn(e.name, tokens)) return 3;
    if (his < 0 || i < his) return 0;
    return first.includes(e.name) ? 1 : 2;
  };
  const tiring = (/** @type {T} */ e) => !!tokens?.has(markerOf('shoulder')) && e.meta?.muscle_target_primary === 'spate' && TIRES_HAMSTRINGS_RE.test(e.name) && !regular?.has(e.name);
  const out = pool.map((e, i) => ({ e, r: rank(e, i) })).filter((x) => !tiring(x.e)).sort((a, b) => a.r - b.r).map((x) => x.e);
  const tBar = tokens?.has(BACK_PAIN_SENTINEL) ? out.findIndex((e) => e.name === HALF_HELD_ROW) : -1;
  const held = tBar < 0 ? undefined : HELD_ROWS.map((n) => out.find((e) => e.name === n)).find(Boolean);
  if (!held) return out;
  // Its place and its score: a row of a clearly better score would keep the other one out of the day.
  const lead = out.indexOf(held) < tBar ? held : { ...held, score: /** @type {any} */ (out[tBar]).score };
  return out.flatMap((e, i) => (i === tBar ? (lead === held ? [] : [lead]) : e === held && lead !== held ? [] : [e]));
}

/**
 * The lift of a swap list that goes before `name` for the sore part, as in the plan; undefined = none does.
 * @param {string} name @param {ReadonlyArray<string>} names the list, one muscle @param {Set<string>|null|undefined} tokens
 */
export function kinderThan(name, names, tokens) {
  const first = Object.entries(FIRST).flatMap(([part, lifts]) => (tokens?.has(markerOf(part)) ? lifts : []));
  return first.includes(name) ? undefined : first.find((n) => names.includes(n));
}

/**
 * Is `day` the one day of the week on which a sore shoulder still presses: the first still to come that
 * trains the shoulders, unless he pressed on another day already.
 * @param {number} day @param {ReadonlyArray<number>} week its training days @param {(day: number) => boolean} trainsShoulders
 * @param {boolean} pressed pressedOnOtherDay of this week @param {number} from today; the days before it are gone
 */
export const isPressDay = (day, week, trainsShoulders, pressed, from) => !pressed && week.find((d) => d >= from && trainsShoulders(d)) === day;

/** Did he do one of those presses this week, on another day? @param {ReadonlyArray<{ex?: string, ts?: number}>|null|undefined} rows @param {number} nowMs */
export function pressedOnOtherDay(rows, nowMs) {
  const d = new Date(nowMs);
  const today = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7)).getTime();
  return (rows ?? []).some((r) => Number(r?.ts) >= monday && Number(r.ts) < today && typeof r.ex === 'string' && isKindPress(r.ex));
}

/** @param {string} name */
export const isHipThrust = (name) => /hip.?thrust|glute drive/i.test(name);
/** Of its usual first load. */
const SORE_THRUST_SHARE = 0.5;

/**
 * Load of a hip thrust he never did before his hip began to hurt: half of the usual first load, then the load
 * of that first day for as long as it hurts. Null for one he did before.
 * @param {any} DP @param {string} ex @param {{ kg: number, reps: number }} asked what the plan would give
 * @param {(kg: number) => number} under the pin at or under a load @param {number} since when the hip began to hurt
 * @returns {{ kg: number, reps: number }|null}
 */
export function soreThrustTarget(DP, ex, asked, under, since) {
  const rows = DP.getLogs(ex, Infinity, true);
  if (rows.some((/** @type {any} */ l) => Number(l.ts) < since)) return null;
  const dayOf = (/** @type {any} */ l) => l.session ?? l.date;
  const first = rows.filter((/** @type {any} */ l) => dayOf(l) === dayOf(rows.at(-1))).map((/** @type {any} */ l) => Number(l.w));
  return { kg: Math.min(asked.kg, first.length > 0 ? Math.max(...first) : under(asked.kg * SORE_THRUST_SHARE)), reps: asked.reps };
}

/** Left in hand on every set of that press: what the app calls easy. */
const EASY_LEFT = 3;
const HARD_RPE = 8.5;
const repsDone = (/** @type {any} */ l) => parseInt(String(l?.reps), 10) || 0;
/** His last session of the lift. @param {any} DP @param {string} ex @returns {any[]} */
function lastSets(DP, ex) {
  const rows = DP.getLogs(ex, 12);
  const dayOf = (/** @type {any} */ l) => l.session ?? l.date;
  return rows.filter((/** @type {any} */ l) => dayOf(l) === dayOf(rows[0]) && Number(l.w) > 0 && repsDone(l) > 0);
}
const doneForTen = (/** @type {any} */ l) => repsDone(l) >= SORE_PRESS_REPS[0] && !(Number(l.rpe) >= HARD_RPE);
const strengthIn = (/** @type {any} */ DP, /** @type {string} */ ex, /** @type {any[]} */ sets) => (
  Math.max(0, ...sets.map((l) => DP.e1RMForSet(l.w, repsDone(l), l.rpe, ex))));

/**
 * Even the lightest load is too much for ten reps with one left: then that press rests as well.
 * @param {any} DP @param {(ex: string) => number} lightest
 */
export function pressTooHeavy(DP, lightest) {
  const sets = lastSets(DP, SORE_PRESS);
  return sets.length > 0 && !sets.some(doneForTen)
    && strengthIn(DP, SORE_PRESS, sets) < lightest(SORE_PRESS) * (1 + (SORE_PRESS_REPS[0] + 1) / 30);
}

/**
 * Load and reps of that press while the shoulder hurts. A load he last did for these reps, not hard, stays
 * and only the reps climb; from fewer reps or a hard session it comes down to easy reps by his own estimate.
 * Never over his last load.
 * @param {any} DP @param {string} ex @param {{ kg: number, reps: number }} asked what the plan would give
 * @param {(kg: number) => number} under the pin at or under a load
 * @returns {{ kg: number, reps: number }}
 */
export function sorePressTarget(DP, ex, asked, under) {
  const [lo, hi] = SORE_PRESS_REPS;
  const reps = Math.min(hi, Math.max(lo, asked.reps));
  const last = lastSets(DP, ex);
  const fine = last.filter(doneForTen);
  if (fine.length > 0) {
    const kg = Math.max(...fine.map((/** @type {any} */ l) => Number(l.w)));
    if (asked.kg <= kg) return { kg: asked.kg, reps };
    return { kg, reps: Math.min(hi, Math.min(...fine.filter((/** @type {any} */ l) => Number(l.w) === kg).map(repsDone)) + 1) };
  }
  // Never done: by the lifts closest to it, whatever reps he does there.
  const strength = strengthIn(DP, ex, last.length > 0 ? last : [{ w: DP.coldStartTransfer(ex, 1)?.raw, reps: 1 }]);
  const kg = Math.min(asked.kg, last.length > 0 ? Math.max(...last.map((/** @type {any} */ l) => Number(l.w))) : asked.kg);
  return { kg: strength > 0 ? Math.min(kg, under(strength / (1 + (lo + EASY_LEFT) / 30))) : kg, reps: lo };
}
