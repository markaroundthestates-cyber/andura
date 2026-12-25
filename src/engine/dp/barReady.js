// ══ BAR READY — a barbell lift waits until its empty bar is a load he can train with ═══
// (dp_bar_ready_v1, founder 2026-12-23). A barbell cannot be lighter than its bar: a beginner woman
// got the overhead press at 20 kg when her load for those reps was about 14. The slot takes a machine,
// Smith or dumbbell lift of the same movement and muscle whose own lightest load fits; what she
// lifts there says when the bar opens. A bar lift he has done, or said yes to, stays his.

import { EXERCISE_METADATA, getExerciseMetadata } from '../exerciseLibrary.js';
import { consensusScore } from '../exerciseConsensus.js';
import { suggestStartWeight } from '../coldStartGuidelines.js';
import { CAREFUL_SHARE, failRisk } from './failRisk.js';
import { easierThan, lightest } from './tooHeavyFloor.js';
import { allLoggedRows, loggedRowMatcher } from './logIdentity.js';
import { movementKey } from '../sessionBuilder.js';
import { isEnabled } from '../../util/featureFlags.js';

const WALL_PIKE = 'Wall Pike Push-up';

/** With only a bar in the gym, per muscle: a failed rep of these is a knee on the floor. @type {Record<string, string[]>} */
const NO_LOAD = {
  piept: ['Incline Push-up', 'Knee Push-up', 'Push-up'],
  umeri: ['Pike Push-up', WALL_PIKE],
  triceps: ['Diamond Push-up'],
  'picioare-quads': ['Bodyweight Squat'],
};

/**
 * `tier` is the level his lifts say today (profileTierNow), null when they say nothing; `saidTier` the one he
 * says; `kept` the lifts that stay his, `lately` what he did in the last weeks (regularLifts.js).
 * @typedef {{ bodyweightKg: number|null, sex: string|null, experience: string, age: number|null, tier?: string|null, saidTier?: string|null, kept?: ReadonlyMap<string, number>|null, lately?: ReadonlySet<string>|null }} BarProfile
 */

/**
 * The load worked out for a lift never done, before any pin or bar rounds it.
 * @param {any} DP @param {string} ex @param {number} reps @param {BarProfile} profile @returns {number}
 */
function workedOut(DP, ex, reps, profile) {
  return DP.coldStartTransfer(ex, reps, profile.sex)?.raw ?? DP.coldStartPopulationSeed(ex, reps, profile)?.raw
    ?? suggestStartWeight(ex, profile.experience, profile);
}

/**
 * May the coach pick this lift? False only for a barbell lift he never did whose empty bar is over
 * his load for `reps`, with the margin of a careful first load.
 * @param {any} DP @param {string} ex @param {number} reps @param {BarProfile} profile @returns {boolean}
 */
export function barFits(DP, ex, reps, profile) {
  if (getExerciseMetadata(ex)?.equipment_type !== 'barbell' || DP.getLogs(ex, 1).length > 0) return true;
  return workedOut(DP, ex, reps, profile) * CAREFUL_SHARE >= lightest(ex) - 1e-9;
}

const HEAD_DOWN_RE = /^(slow )?pike push|handstand/i;
const SAFE_AGE = 60;
/** Reps in a set that show he can do one. */
const DOES_IT = 8;
/** Most sets of one lift, when two become one (as dp/bodyweightLadder.js). */
const MAX_SETS = 5;

/**
 * A press head down, where a failed rep ends head first on the floor (dp_pike_careful_v1): not the
 * coach's pick for a beginner or from 60 on, until he has done a set of it.
 * @param {any} DP @param {string} ex @param {BarProfile} profile @returns {boolean}
 */
export function headDown(DP, ex, profile) {
  return HEAD_DOWN_RE.test(ex) && isEnabled('dp_pike_careful_v1')
    && (profile.experience === 'beginner' || Number(profile.age) >= SAFE_AGE)
    && !DP.getLogs(ex, 12).some((/** @type {any} */ l) => parseInt(String(l.reps), 10) >= DOES_IT);
}

const ROW_UNDER = 'Inverted Row Bar';
const ROW_UNDER_PALMS_UP = 'Inverted Row Bar Underhand';

/**
 * Lifts of his own whole body, with the easier one when nothing loaded is free. The composer counts on
 * them for the balance of a week with only a bar, so skill_level leaves them in: the slot changes here.
 * @type {Readonly<Record<string, string>>}
 */
export const OWN_BODY = Object.freeze({
  'Pull-up': ROW_UNDER, 'Chin-up': ROW_UNDER, Dip: 'Push-up', 'Diamond Push-up': 'Knee Diamond Push-up',
});

/** Hamstrings bent at the knee, nothing on the lower back; the last one needs only a towel. */
export const KNEE_CURLS = Object.freeze(['Seated Leg Curl', 'Leg Curl', 'Standing Leg Curl', 'Cable Leg Curl', 'Band Leg Curl', 'Slider Hamstring Curl']);

/**
 * dp_lift_access_v1 - from SAFE_AGE on these wait too, whatever his level, with what comes instead
 * (nothing named: a loaded lift as big, as for a beginner). @type {Readonly<Record<string, ReadonlyArray<string>>>}
 */
const FROM_60 = Object.freeze({
  'Pull-up': [], 'Chin-up': [], 'Neutral-Grip Pull-up': [], 'Weighted Pull-up': [], Dip: [], 'Decline Push-up': ['Push-up'],
  'Glute-Ham Raise': KNEE_CURLS, 'Natural Glute-Ham Raise': KNEE_CURLS, 'Nordic Hamstring Curl': KNEE_CURLS, 'Eccentric Nordic Curl': KNEE_CURLS,
});
/** The same, for a beginner from SAFE_AGE on: a step without a stop. @type {Readonly<Record<string, ReadonlyArray<string>>>} */
const WALKING = Object.freeze({ 'Walking Lunge': ['Reverse Lunge', 'DB Lunge'], 'Glute Walking Lunge': ['Reverse Lunge Glute-Focus', 'DB Hip Thrust'] });

/** What comes in the place of a lift that waits, the first he may do; empty = any lift as big. @param {string} ex @returns {ReadonlyArray<string>} */
export const insteadOf = (ex) => FROM_60[ex] ?? WALKING[ex] ?? [];

/** He has done a set of it, at 0 kg too. @param {string} ex @returns {boolean} */
function hasDone(ex) {
  const mine = loggedRowMatcher(ex);
  return (allLoggedRows() ?? []).some((/** @type {any} */ l) => l && l.baseline !== true && parseInt(String(l.reps), 10) > 0 && mine(l));
}

/** Waits for his first set because of his age. @param {string} ex @param {{ experience: string, age?: number|null }} profile @returns {boolean} */
export function overHisAge(ex, profile) {
  return Number(profile.age) >= SAFE_AGE && (ex in FROM_60 || (ex in WALKING && profile.experience === 'beginner'))
    && isEnabled('dp_lift_access_v1') && !hasDone(ex);
}

const GLUTE_HAM = 'Glute-Ham Raise';
/**
 * Above his level: his whole body from the knees. The pool keeps it so that the day is built the same way
 * (sessionBuilder.js); here its slot goes to a leg curl, unless it is his or was planned at the level he says.
 * @param {string} ex @param {{ tier?: string|null, saidTier?: string|null, kept?: ReadonlyMap<string, number>|null, lately?: ReadonlySet<string>|null }} profile @returns {boolean}
 */
const aboveHim = (ex, profile) => ex === GLUTE_HAM && profile.tier !== 'T2' && isEnabled('dp_lift_access_v1')
  && !profile.kept?.has(ex) && !(profile.saidTier === 'T2' && profile.lately?.has(ex));

/** Not the coach's pick for a beginner until he has done a set of it (at 0 kg too) or his lifts say he is past that level. @param {string} ex @param {{ experience: string, age?: number|null, tier?: string|null, saidTier?: string|null, kept?: ReadonlyMap<string, number>|null, lately?: ReadonlySet<string>|null }} profile @returns {boolean} */
export function overOwnBody(ex, profile) {
  if (overHisAge(ex, profile) || aboveHim(ex, profile)) return true;
  if (profile.experience !== 'beginner' || !(ex in OWN_BODY) || !isEnabled('dp_beginner_level_v1')) return false;
  if (profile.tier === 'T1' || profile.tier === 'T2') return false;
  return !hasDone(ex);
}

/**
 * The bar benches, with the dumbbells that go first when he has both at home and nobody to lift the
 * bar off him. @type {Readonly<Record<string, ReadonlyArray<string>>>}
 */
const DUMBBELLS_FIRST = Object.freeze({
  'Flat Barbell Bench': ['Flat DB Press', 'Incline DB Press'], 'Incline Barbell Bench': ['Incline DB Press', 'Flat DB Press'],
  'Decline Barbell Bench': ['Flat DB Press', 'Incline DB Press'], 'Close-Grip Bench Press': ['DB Overhead Triceps Extension Two-Hand'],
});

/** @type {Readonly<Record<string, string>>} */
const BENCH_OF = Object.freeze({ 'Flat DB Press': 'Flat Barbell Bench', 'Incline DB Press': 'Incline Barbell Bench' });

/** The bar benches wait for a beginner and from SAFE_AGE on, until he has done one of them (dp_lift_access_v1). @param {any} DP @param {string} ex @param {BarProfile} profile @returns {boolean} */
function benchWaits(DP, ex, profile) {
  const beginner = profile.experience === 'beginner' && profile.tier !== 'T1' && profile.tier !== 'T2';
  return ex in DUMBBELLS_FIRST && isEnabled('dp_lift_access_v1') && (beginner || Number(profile.age) >= SAFE_AGE)
    && !Object.keys(DUMBBELLS_FIRST).some((n) => DP.getLogs(n, 1).length > 0);
}

/** A row bent over the weight with nothing under the chest, one hand on a bench too. @param {string} n @returns {boolean} */
export const bentOver = (n) => /\brow\b/i.test(n) && !/chest.?supported/i.test(n)
  && (/t.?bar/i.test(n) || ['barbell', 'dumbbell'].includes(EXERCISE_METADATA[n]?.equipment_type));

/**
 * The lift a beginner gets in the place of a pull-up or a dip: as big, for the same muscle, the same
 * movement first; else the easier one, else the bar at its lightest. With a sore back or a refused hinge
 * never a row bent over: the easier one, or nothing. @param {string} ex @param {(name: string) => boolean} fits @param {(name: string) => boolean} free @param {boolean} [noHinge]
 */
function insteadOfOwnBody(ex, fits, free, noHinge = false) {
  const of = getExerciseMetadata(ex);
  // A pull-up or a chin-up is a pulldown with his own weight.
  const moveOf = (/** @type {string} */ n) => movementKey(n, EXERCISE_METADATA[n], true).replace(/::(pull|chin)-up$/, '::pulldown');
  const loaded = Object.keys(EXERCISE_METADATA).filter((n) => {
    const m = EXERCISE_METADATA[n];
    return m.status === 'CORE_AUTO' && m.skill_level === 'beginner' && m.muscle_target_primary === of?.muscle_target_primary
      && m.tier === of?.tier && !['bodyweight', 'band'].includes(m.equipment_type) && !(noHinge && bentOver(n)) && free(n);
  });
  const same = (/** @type {string} */ n) => Number(moveOf(n) === moveOf(ex));
  loaded.sort((a, b) => same(b) - same(a) || consensusScore(b) - consensusScore(a) || a.localeCompare(b));
  return loaded.find(fits) ?? [OWN_BODY[ex] ?? (/pull-?up/i.test(ex) ? ROW_UNDER : undefined)].find((n) => n !== undefined && free(n)) ?? loaded[0];
}

/** The same press against the wall; undefined when the lift is not head down. @param {string} ex */
export const wallVersion = (ex) => (HEAD_DOWN_RE.test(ex) ? WALL_PIKE : undefined);

/**
 * Head down → against the wall, same sets; one lift when the wall one is in the day already.
 * The wall one refused: the harder one is no answer to that, the day goes on without it.
 * @template {{name: string}} T
 * @param {ReadonlyArray<T>} exercises @param {(name: string) => boolean} barred @param {(name: string) => boolean} allowed
 * @returns {ReadonlyArray<T>}
 */
function headUp(exercises, barred, allowed) {
  if (!allowed(WALL_PIKE)) {
    const left = exercises.filter((e) => !barred(e.name));
    return left.length && left.length < exercises.length ? left : exercises;
  }
  return exercises.filter((e) => barred(e.name)).reduce((out, e) => {
    const sets = (/** @type {any} */ x) => Number(x.sets) || 0;
    if (!out.some((x) => x.name === WALL_PIKE)) return out.map((x) => (x === e ? { ...x, name: WALL_PIKE } : x));
    return out.filter((x) => x !== e).map((x) => (x.name === WALL_PIKE ? { ...x, sets: Math.max(sets(x), Math.min(MAX_SETS, sets(x) + sets(e))) } : x));
  }, exercises);
}

/**
 * Each barbell lift whose bar is too heavy gives its slot, with its sets, to a lift that fits.
 * None fits: under a bar that would beat him, another loaded lift of the muscle, or with only a bar
 * in the gym a push-up or a squat without load; else the bar stays, at its lightest. A pull-up or a dip
 * a beginner never did gives its slot the same way, marked `mainSlot` when that was a main lift's: it takes as
 * many sets. With dumbbells at home beside the bar (`dumbbellsToo`) a bar bench waits for its dumbbell press.
 * A sore shoulder (`soreShoulder`) took the pull-up out: the row under the bar comes, not a bent-over bar over him.
 * Same array when every bar fits and no lift is over him.
 * @template {{name: string}} T
 * @param {any} DP @param {ReadonlyArray<T>} exercises
 * @param {{ profile: BarProfile, repsOf: (name: string) => number, allowed: (name: string) => boolean, chosen?: ReadonlySet<string>, noHinge?: boolean, dumbbellsToo?: boolean, soreShoulder?: boolean }} o
 * @returns {ReadonlyArray<T>}
 */
export function onReadyBars(DP, exercises, { profile, repsOf, allowed, chosen, noHinge, dumbbellsToo = false, soreShoulder = false }) {
  const taken = new Set(exercises.map((e) => e.name));
  /** @type {ReadonlyArray<T>} */
  let out = exercises;
  exercises.forEach((e, i) => {
    const reps = repsOf(e.name);
    const press = dumbbellsToo && !chosen?.has(e.name) && benchWaits(DP, e.name, profile)
      ? DUMBBELLS_FIRST[e.name]?.find((n) => !taken.has(n) && allowed(n)) : undefined;
    if (press) {
      taken.add(press);
      const main = getExerciseMetadata(e.name)?.tier === 1 ? { mainSlot: true } : {};
      out = out.map((x, j) => (j === i ? { ...x, ...main, name: press } : x));
      return;
    }
    if (chosen?.has(e.name) || barFits(DP, e.name, reps, profile)) return;
    const kg = workedOut(DP, e.name, reps, profile);
    const free = (/** @type {string} */ n) => !taken.has(n) && allowed(n) && !headDown(DP, n, profile);
    const fits = (/** @type {string} */ n) => free(n) && barFits(DP, n, repsOf(n), profile);
    const lighter = easierThan(e.name, kg * (1 + reps / 30), { minReps: repsOf, allowed: fits })[0]
      ?? (failRisk(e.name) === 'trapped' && kg < lightest(e.name) ? sameMuscle(e.name, (n) => fits(n) && workedOut(DP, n, repsOf(n), profile) >= lightest(n), free) : undefined);
    const meta = getExerciseMetadata(e.name);
    const under = !lighter && soreShoulder && meta?.muscle_target_primary === 'spate' ? [ROW_UNDER, ROW_UNDER_PALMS_UP].find(free) : undefined;
    const to = lighter ?? under;
    if (!to) return;
    taken.add(to);
    const main = under && meta?.tier === 1 ? { mainSlot: true } : {};
    out = out.map((x, j) => (j === i ? { ...x, ...main, name: to } : x));
  });
  // A press in the place of a bar bench keeps the minutes of the bar bench, also once he has done it.
  if (dumbbellsToo) out = out.map((x) => (BENCH_OF[x.name] && benchWaits(DP, BENCH_OF[x.name] ?? '', profile) ? { ...x, restAs: BENCH_OF[x.name] } : x));
  out.forEach((e, i) => {
    if (chosen?.has(e.name) || !overOwnBody(e.name, profile)) return;
    const free = (/** @type {string} */ n) => !taken.has(n) && allowed(n);
    const age = overHisAge(e.name, profile);
    const named = age || e.name === GLUTE_HAM ? insteadOf(e.name).find(free) : undefined;
    // One row bent over is enough for a day at his age.
    const upright = noHinge || (age && out.some((x) => bentOver(x.name)));
    const to = named ?? insteadOfOwnBody(e.name, (n) => barFits(DP, n, repsOf(n), profile), free, upright)
      // That row is in the day already: once more, palms up.
      ?? (OWN_BODY[e.name] === ROW_UNDER && taken.has(ROW_UNDER) ? [ROW_UNDER_PALMS_UP].find(free) : undefined);
    if (!to) return;
    taken.add(to);
    const main = getExerciseMetadata(e.name)?.tier === 1 ? { mainSlot: true } : {};
    out = out.map((x, j) => (j === i ? { ...x, ...main, name: to } : x));
  });
  return headUp(out, (n) => !chosen?.has(n) && headDown(DP, n, profile), allowed);
}

/** @param {string} ex @param {(name: string) => boolean} fits @param {(name: string) => boolean} free @returns {string|undefined} */
function sameMuscle(ex, fits, free) {
  const muscle = getExerciseMetadata(ex)?.muscle_target_primary ?? '';
  const loaded = Object.keys(EXERCISE_METADATA).filter((n) => {
    const m = EXERCISE_METADATA[n];
    return m.status === 'CORE_AUTO' && m.muscle_target_primary === muscle && !['bodyweight', 'band'].includes(m.equipment_type) && fits(n);
  });
  return loaded.sort((a, b) => consensusScore(b) - consensusScore(a) || a.localeCompare(b))[0] ?? NO_LOAD[muscle]?.find(free);
}
