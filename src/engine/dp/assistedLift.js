// ══ ASSISTED LIFTS — the kg is HELP, not load (dp_assisted_lifts_v1, audit R4) ═════
// On an assisted dip machine or a band pull-up the pin takes weight OFF him: 40 kg is easier
// than 30. Everything read it as load: easy sets asked for more help, failed ones for less,
// and more help was a record. These lifts get their own progression here (stronger = one pin
// less help, too hard = one pin more), and their kg never counts as strength or tonnage.

import { EXERCISE_METADATA } from '../exerciseLibrary.js';
import { engineBodyweightKg } from '../bodyweight.js';
import { now as clockNow } from '../clock.js';
import { DB } from '../../db.js';
import { getNextWeightGym, getPrevWeightGym, roundToEquipmentWeight } from '../../config/weights.js';
import { isEnabled } from '../../util/featureFlags.js';
import { openZero, zeroTries } from './zeroTry.js';
import { lastWasRushed } from './shortRest.js';

/** Each lift with the same movement done without help (its logs carry the body weight). */
const ASSISTED = /** @type {Record<string, string[]>} */ ({
  'Assisted Dip Machine': ['Dip'],
  'Band-Assisted Dip': ['Dip'],
  'Band-Assisted Pull-up': ['Pull-up', 'Chin-up'],
  'Assisted Pullup Machine': ['Pull-up', 'Chin-up'],
  'Chin-Up Assisted Band': ['Chin-up', 'Pull-up'],
  'Chin-Up Assisted Machine': ['Chin-up', 'Pull-up'],
  'Nordic Hamstring Curl Assisted': [],
});
/** Old sessions carry only the Romanian name. */
const NAMES = new Set(Object.keys(ASSISTED).flatMap((n) => [n, /** @type {any} */ (EXERCISE_METADATA)[n]?.nameRo ?? n]));

/** The logged kg of this lift is help. @param {string|null|undefined} name @returns {boolean} */
export function isAssisted(name) {
  return typeof name === 'string' && NAMES.has(name) && isEnabled('dp_assisted_lifts_v1');
}

/** @param {string} ex an assisted lift @returns {string[]} the same movement without help */
export const freeVersionsOf = (ex) => ASSISTED[ex] ?? [];
/** @param {string} ex a free lift @returns {string[]} its versions with help */
export const assistedVersionsOf = (ex) => Object.keys(ASSISTED).filter((n) => ASSISTED[n]?.includes(ex));

/** The kg that counts as strength and tonnage: none of the help. @param {string|null|undefined} name @param {number} kg */
export function loadOf(name, kg) {
  return isAssisted(name) ? 0 : kg;
}

/** Help on a first day, as a share of the body weight. */
const START_SHARE = /** @type {Record<string, number>} */ ({ beginner: 0.5, intermediate: 0.35, advanced: 0.2 });
const WOMEN_EXTRA = 0.1;
const DEFAULT_BODY_KG = 70;
/** Reps kept in reserve when the start comes from his unassisted sets. */
const RESERVE_REPS = 2;

const repsOf = (/** @type {any} */ l) => parseInt(String(l?.reps), 10) || 0;
const less = (/** @type {number} */ kg, /** @type {string} */ ex) => {
  const p = getPrevWeightGym(kg, ex);
  return p > 0 && p < kg ? p : kg;
};
const more = (/** @type {number} */ kg, /** @type {string} */ ex) => Math.max(kg, getNextWeightGym(kg, ex) || kg);

/**
 * The help to open with: what his own dips / pull-ups leave out at this rep target, else a
 * share of his body weight.
 * @param {{ getLogs: (ex: string, n: number) => any[] }} dp @param {string} ex
 * @param {{ reps: number, bodyKg?: number|null, sex?: string|null, experience?: string|null }} who
 */
export function assistedStartKg(dp, ex, { reps, bodyKg, sex, experience }) {
  const body = Number(bodyKg) > 0 ? Number(bodyKg) : engineBodyweightKg() || DEFAULT_BODY_KG;
  const own = (ASSISTED[ex] ?? []).flatMap((n) => dp.getLogs(n, 6))
    // Logged before the body weight was known: the kg is only the belt.
    .filter((l) => repsOf(l) > 0 && Number(l.w) > body * 0.5)
    .map((l) => Number(l.w) * (1 + repsOf(l) / 30));
  const share = (START_SHARE[String(experience)] ?? 0.35) + (sex === 'f' ? WOMEN_EXTRA : 0);
  const help = own.length ? body - Math.max(...own) / (1 + (reps + RESERVE_REPS) / 30) : body * share;
  return roundToEquipmentWeight(Math.max(1, help), ex);
}

/**
 * The help to try right after a zero (dp/zeroTry.js): what is left of his body weight at `kg` of
 * help is over his one-rep best, so enough help for `reps` with two to spare, at least one pin more.
 * @param {string} ex @param {number} kg @param {number} reps @returns {number} `kg` itself at the most help
 */
export function helpAfterZero(ex, kg, reps) {
  const body = engineBodyweightKg() || DEFAULT_BODY_KG;
  const need = body - Math.max(0, body - kg) / (1 + (Math.max(1, reps) + RESERVE_REPS) / 30);
  let to = kg;
  do {
    const up = more(to, ex);
    if (!(up > to)) break;
    to = up;
  } while (to < need);
  return to;
}

/** The most help there is, when even that gave no rep; 0 otherwise. @param {string} ex @param {ReadonlyArray<any>} rows @param {number} now */
export function zeroAtMostHelp(ex, rows, now) {
  const kg = openZero(rows, zeroTries(ex), now, true)?.kg ?? 0;
  return kg > 0 && !(more(kg, ex) > kg) ? kg : 0;
}

/**
 * The help for the next session after a zero he has not answered: `kg` as planned, unless it is
 * as little help as the one that failed. All his reps at more help earn that pin again.
 * @param {string} ex @param {number} kg @param {number} reps @param {ReadonlyArray<any>} rows SET rows @param {number} now
 * @param {number} [hi] top of the rep range
 */
export function helpAboveZero(ex, kg, reps, rows, now, hi = Infinity) {
  const zero = openZero(rows, zeroTries(ex), now, true);
  if (!zero || kg > zero.kg + 0.25) return kg;
  const since = rows.filter((l) => Number(l.ts) > zero.ts && Number(l.w) > zero.kg + 0.25 && repsOf(l) > 0);
  if (!since.length) return Math.max(kg, helpAfterZero(ex, zero.kg, reps));
  const least = Math.min(...since.map((l) => Number(l.w)));
  return since.some((l) => Number(l.w) === least && repsOf(l) >= hi) ? kg : least;
}

/**
 * His sessions on the lift, newest first: the help he ended on, the middle set and how the
 * last one felt. @param {ReadonlyArray<any>} rows newest-first SET rows
 */
export function sessionsOf(rows) {
  /** @type {Map<unknown, any[]>} */
  const by = new Map();
  for (const l of rows) {
    if (!(repsOf(l) > 0)) continue;
    const key = l.session ?? new Date(Number(l.ts)).toDateString();
    (by.get(key) ?? by.set(key, []).get(key))?.push(l);
  }
  return [...by.values()].map((sets) => {
    const kg = Number(sets[0].w);
    const reps = sets.filter((l) => Number(l.w) === kg).map(repsOf).sort((a, b) => a - b);
    const rpe = Number(sets[0].rpe) || 7.5;
    return { kg, reps: /** @type {number} */ (reps[Math.floor((reps.length - 1) / 2)]), hard: rpe >= 8.5, easy: rpe <= 6.5, ts: Number(sets[0].ts) };
  });
}

/**
 * The next session on an assisted lift, in the shape of a DP recommendation.
 * @param {any} dp @param {string} ex
 * @param {{ nowMs?: number, phase?: string|null, holdBack?: boolean, sex?: string|null }} o
 *   holdBack = tired or a hard last session: no step to less help today
 */
export function assistedRec(dp, ex, { nowMs, phase, holdBack, sex }) {
  const today = nowMs ?? clockNow();
  const plan = assistedPlan(dp, ex, { today, nowMs, phase, holdBack, sex });
  const [lo, hi] = plan.range;
  const kg = helpAboveZero(ex, plan.rec.kg, lo, dp.getLogs(ex, 60), today, hi);
  return kg > plan.rec.kg
    ? { ...plan.rec, kg, repsTarget: lo, status: 'EASE BACK', statusColor: 'var(--accent)', statusLabel: '🟡 Usuram putin', progressionNote: `A fost greu · mai mult ajutor azi: ${kg} kg.`, progressionStage: 1 }
    : plan.rec;
}

/** The step his logged sets ask for. @param {any} dp @param {string} ex @param {any} o @returns {{ rec: any, range: [number, number] }} */
function assistedPlan(dp, ex, { today, nowMs, phase, holdBack, sex }) {
  const range = dp.getPhaseAwareRepRange(ex, dp._isInCut(DB.get('phase-override') || 'AUTO', nowMs, phase));
  const lo = range[0] ?? 8, hi = range[1] ?? 12;
  const bounds = /** @type {[number, number]} */ ([lo, hi]);
  const rec = (/** @type {number} */ kg, /** @type {number} */ repsTarget, /** @type {number} */ rir, /** @type {string} */ status,
    /** @type {string} */ statusLabel, /** @type {string} */ progressionNote, /** @type {number} */ progressionStage) => ({ range: bounds, rec: {
    kg, repsTarget, rir, status, statusLabel, progressionNote, progressionStage,
    statusColor: status === 'INCREASE' || status === 'ON TARGET' ? 'var(--green)' : status === 'INIT' ? 'var(--text2)' : 'var(--accent)',
    intensityLabel: dp.getIntensityLabel(rir), repsRange: `${lo}–${hi}`,
  } });
  const [last, before] = sessionsOf(dp.getLogs(ex, 24));
  if (!last) {
    return rec(assistedStartKg(dp, ex, { reps: lo, sex: sex ?? null }), lo, 3, 'INIT', '🟡 Pornim conservator', 'Ajutor de pornire. Il recalibram dupa primul set.', 0);
  }
  const { kg, reps } = last;
  holdBack = holdBack || lastWasRushed(dp.getLogs(ex, 24, true));
  const easier = more(kg, ex), harder = less(kg, ex);
  // Free ones in between are no break (dp_assisted_to_free_v1): he goes on with the help he had.
  const lately = isEnabled('dp_assisted_to_free_v1') ? Math.max(last.ts, ...freeVersionsOf(ex).map((n) => Number(dp.getLogs(n, 1)[0]?.ts) || 0)) : last.ts;
  if (today - lately >= dp.RETURN_GAP_MIN_WEEKS * dp._WEEK_MS) {
    return rec(easier, lo, 3, 'RETURN DELOAD', '🟡 Revenire dupa pauza', `Revenire dupa pauza · ${easier} kg ajutor azi, apoi il scadem treptat.`, 0);
  }
  const missed = reps < lo;
  // Hard twice in a row on the same help without a rep gained: too hard, even inside the range.
  const stuck = last.hard && !!before?.hard && before.kg === kg && reps <= before.reps;
  if ((missed && !last.easy) || stuck) {
    return easier > kg
      ? rec(easier, lo, 2, 'EASE BACK', '🟡 Usuram putin', `A fost greu · mai mult ajutor azi: ${easier} kg.`, 1)
      : rec(kg, Math.max(1, Math.min(reps, lo)), 2, 'CONSOLIDATE', '🟡 Consolidam reps', `A fost greu · esti la ajutorul maxim, tintim ${Math.max(1, Math.min(reps, lo))} reps.`, 1);
  }
  if (!missed && !last.hard && !holdBack && (last.easy || reps >= hi)) {
    return harder < kg
      ? rec(harder, lo, 2, 'INCREASE', '🟢 Mai putin ajutor', `Ai progresat · mai putin ajutor azi: ${harder} kg.`, 1)
      : rec(kg, Math.max(reps, Math.min(hi, reps + 1)), 2, 'ON TARGET', '🟢 Urcam reps', `Esti la cel mai mic ajutor (${kg} kg) · crestem repetarile.`, 1);
  }
  const target = missed ? lo : last.hard || holdBack ? Math.min(reps, hi) : Math.min(hi, reps + 1);
  return rec(kg, target, 2, 'CONSOLIDATE', '🟡 Consolidam reps', `Acelasi ajutor: ${kg} kg · tintim ${target} reps.`, 0);
}

/**
 * The next set after the one he just rated (the shape of DP.checkInSessionAdjust): too hard or
 * under the range = one pin more help, easy = one pin less.
 * @param {string} ex
 * @param {{ kg: number, reps: number, rpe: number, recKg?: number, recReps?: number, range: ReadonlyArray<number> }} s kg = the help he used
 * @param {(key: string, vars?: Record<string, number>) => string} t
 */
export function assistedNextSet(ex, { kg, reps, rpe, recKg, recReps, range }, t) {
  if (!(kg > 0) || !(reps > 0)) return { adjust: false };
  const lo = range[0] ?? 8, hi = range[1] ?? 12;
  const asked = Number(recReps) > 0 ? Number(recReps) : lo;
  if (rpe >= 9.5 || (reps < lo && reps < asked && rpe > 6.5)) {
    const newKg = more(kg, ex);
    if (newKg > kg) return { adjust: true, dir: 'down', newKg, newReps: asked, msg: t('workout.adjust.assistMore', { kg: newKg }) };
    const newReps = Math.max(1, reps - 1);
    return { adjust: true, dir: 'down', newKg: kg, newReps, msg: t('workout.adjust.greuReps', { reps: newReps }) };
  }
  if (rpe <= 6.5 && reps >= asked) {
    const newKg = less(kg, ex);
    if (newKg < kg) return { adjust: true, dir: 'up', newKg, newReps: asked >= hi ? lo : asked, msg: t('workout.adjust.assistLess', { kg: newKg }) };
    const newReps = Math.max(reps, Math.min(hi, reps + 1));
    return newReps === asked ? { adjust: false } : { adjust: true, dir: 'up', newKg: kg, newReps, msg: t('workout.adjust.usorReps', { reps: newReps }) };
  }
  if (reps < asked && rpe > 6.5) return { adjust: true, dir: 'down', newKg: kg, newReps: reps, msg: t('workout.adjust.taperReps', { reps }) };
  // He chose another pin and it went fine: the next set stays on his.
  if (Number(recKg) > 0 && kg !== Number(recKg)) return { adjust: true, newKg: kg, newReps: asked, msg: t('workout.adjust.assistKeep', { kg }) };
  return { adjust: false };
}
