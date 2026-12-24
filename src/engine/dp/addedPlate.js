// ══ ADDED PLATE — from reps to the first plate on a body lift (dp_added_plate_v1) ═══════
// 20 easy sit-ups, session after session, and nobody said to pick up a plate: a set at 0 kg is
// not a load DP can step from, and a pull-up sat at the cap of its own body weight. A dip or an
// inverted row did step, after one session, by loads no plate makes (+7, +11 kg). Now two
// sessions with every set at the top of the range and none hard bring the smallest plate, at the
// bottom of the range (three for a beginner and from 60 on). If it was too much he is back on
// the body alone, and each failed try asks for two more such sessions before the next one. A
// plate he used well the time before is asked once more first: one bad day is not a failed try,
// unless something hurts or he has gone on without it since.

import { DB } from '../../db.js';
import { now as clockNow } from '../clock.js';
import { isEnabled } from '../../util/featureFlags.js';
import { onboardingValue } from '../bodyweight.js';
import { bodyweightFraction } from '../bodyweightLoad.js';
import { storedPainReports } from '../injuredDayCap.js';
import { availableEquipmentFor } from '../schedule/scheduleAdapter/availableEquipment.js';
import { getMissingEquipment } from '../schedule/scheduleAdapter/missingEquipmentStorage.js';
import { addedOf, bodyShareKg, takesPlate, withBodyRows } from './bodyAdded.js';
import { bodyweightNextSession } from './bodyweightNextSet.js';
import { skipDeloadSets } from './deloadSets.js';
import { activeGymStepsForType } from './gymProfile.js';
import { allLoggedRows, loggedRowMatcher } from './logIdentity.js';
import { isPinnedPainful } from './painMemory.js';
import { withoutShortRest } from './shortRest.js';

const DAY_MS = 86400000;
const SESSIONS = 2;
const SESSIONS_CAREFUL = 3;
const CAREFUL_AGE = 60;
/** More sessions asked after each plate that was too much. */
const AFTER_FAIL = 2;
/** A failed plate and a session at the top speak this long. */
const FAIL_MS = 180 * DAY_MS;
const TOP_MS = 60 * DAY_MS;
/** After a break this long the first day back is no day for a first plate. */
const BREAK_MS = 21 * DAY_MS;
/** Under the smallest plate it is the scale moving, not a load. */
const PLATE_MIN = 1.25;
/** Plates made by hand on the belt or the chest: every 2.5 kg. */
const PLATE_STEP = 2.5;
/** A first plate is at most this, and so is the step to the next: with nothing lighter than a 12 kg dumbbell he adds reps. */
const STEP_MAX = 5;
/** An open pain report older than this is a lower back told at onboarding (storedPainReports). */
const PAIN_MS = 42 * DAY_MS;

const repsOf = (/** @type {any} */ l) => parseInt(String(l.reps), 10) || 0;
const isHard = (/** @type {any} */ l) => Number(l.rpe) >= 8.5;

/** Every session of the lift, newest first, with the plate of each set. @param {string} ex */
function sessionsOf(ex) {
  const mine = loggedRowMatcher(ex);
  const rows = withBodyRows(ex, (allLoggedRows() ?? /** @type {any[]} */ (DB.get('logs')) ?? [])
    .filter((/** @type {any} */ l) => l && mine(l) && repsOf(l) > 0)
    .sort((/** @type {any} */ a, /** @type {any} */ b) => Number(b.ts) - Number(a.ts)));
  /** @type {Map<unknown, any[]>} */
  const by = new Map();
  for (const l of skipDeloadSets(withoutShortRest(rows), rows.length)) {
    const key = l.session ?? new Date(Number(l.ts)).toDateString();
    (by.get(key) ?? by.set(key, []).get(key))?.push(l);
  }
  return [...by.values()].map((sets) => {
    const kg = sets.map((l) => addedOf(ex, l));
    return { sets, kg, top: Math.max(...kg), ts: Number(sets[0].ts) };
  });
}

/** `step` by `step`, from the lightest up. @param {number} step @param {number} [from] @returns {number[]} */
const everyKg = (step, from = step) => Array.from({ length: 80 }, (_, i) => from + i * step);

/** Plates: every 2.5 kg. */
const PLATES = everyKg(PLATE_STEP);

/** The weights he can hold or hang, lightest first; none = not known. @returns {number[]} */
export function platesAtHand() {
  if (!isEnabled('dp_added_plate_v1')) return [];
  const profile = onboardingValue('equipmentProfile');
  const { available, noStation } = availableEquipmentFor({ equipmentProfile: profile }, getMissingEquipment());
  if (noStation) return [];
  if (['barbell', 'machine'].some((t) => available.includes(t))) {
    // His plate machines go up by a pair: steps of 10 kg are 5 kg plates.
    const steps = activeGymStepsForType('machine_plates') ?? activeGymStepsForType('barbell_plates') ?? [];
    const gaps = steps.slice(1).map((w, i) => w - /** @type {number} */ (steps[i]));
    return gaps.length && Math.min(...gaps) >= 10 ? everyKg(5) : PLATES;
  }
  if (!available.includes('dumbbell')) return [];
  return activeGymStepsForType('dumbbell')?.filter((w) => w >= PLATE_STEP) ?? everyKg(PLATE_STEP, STEP_MAX);
}

/**
 * Does anything hurt? Any open report counts: a pull-up hangs from the shoulder and a sit-up
 * pulls on the neck, and neither is among the muscles of the lift. With a plate already his
 * (`own`), an old lower back from onboarding no longer holds a lift that hangs from the arms: it
 * is never closed by itself, and his pull-up would never go up again.
 * @param {string} ex @param {number} now @param {boolean} [own]
 */
function hurts(ex, now, own = false) {
  const reports = /** @type {Array<{ ts?: number }>} */ (storedPainReports(now));
  return isPinnedPainful(ex) || reports.some((p) => !own || bodyweightFraction(ex) < 1 || now - Number(p.ts) <= PAIN_MS);
}

/**
 * Where he is while the plate is still to come. Once one is his DP goes on from it: `onPlate` is
 * then his last session with it. Null on every other lift.
 * @param {any} dp @param {string} ex @param {number} now @param {boolean} [lighterWeek]
 * @returns {{ onPlate: { kg: number, reps: number, topped: boolean, lo: number }|null, own: boolean, his?: number, due: number, again?: number, reps: number, last: number, lo: number, hi: number, back: boolean, failed: number }|null}
 *   his = the last plate he used; due = the plate for today, 0 = the body alone; again = his own plate, once more after a bad day; failed = the plate that was too much last time, 0 when he has trained without it since
 */
function beforePlate(dp, ex, now, lighterWeek = false) {
  if (!takesPlate(ex) || !isEnabled('dp_added_plate_v1')) return null;
  const sessions = sessionsOf(ex);
  if (!sessions.length) return null;
  const range = dp.getRepsRange(ex);
  const lo = range[0] ?? 8, hi = range[1] ?? 12;
  const lightest = platesAtHand()[0] ?? 0;
  const plate = lightest <= STEP_MAX ? lightest : 0;
  const first = Math.max(lightest, PLATE_STEP);
  // Too much: hard and short of the range, or hard and taken off before the end.
  const tooMuch = (/** @type {typeof sessions[number]} */ s) => s.sets.some((l, i) => /** @type {number} */ (s.kg[i]) >= PLATE_MIN
    && isHard(l) && (repsOf(l) < lo || /** @type {number} */ (s.kg[0]) < PLATE_MIN));
  const at = sessions.findIndex((s) => s.top >= PLATE_MIN);
  const [loaded, before] = sessions.filter((s) => s.top >= PLATE_MIN);
  const topped = (/** @type {typeof sessions[number]} */ s) => s.sets.length >= 2 && now - s.ts <= TOP_MS && s.sets.every((l) => repsOf(l) >= hi && !isHard(l));
  if (loaded && (loaded.top > first + 0.5 || !tooMuch(loaded))) {
    const next = bodyweightNextSession(/** @type {typeof loaded} */ (sessions[0]).sets, hi) ?? { reps: lo, last: 0 };
    const onPlate = at > 0 ? null : { kg: loaded.top, reps: next.reps, topped: topped(loaded), lo };
    return { onPlate, own: true, his: loaded.top, due: 0, ...next, lo, hi, back: false, failed: 0 };
  }
  if (loaded && before && before.top > loaded.top - PLATE_MIN && !tooMuch(before)
    && at < 2 && lightest > 0 && now - loaded.ts < BREAK_MS && !lighterWeek && !hurts(ex, now)) {
    const did = bodyweightNextSession(loaded.sets.filter((_, i) => /** @type {number} */ (loaded.kg[i]) >= PLATE_MIN), hi)?.last ?? lo;
    const again = Math.abs(loaded.top - first) < PLATE_MIN ? first : Math.round(loaded.top * 2) / 2;
    return { onPlate: null, own: false, due: 0, again, reps: Math.max(lo, did), last: did, lo, hi, back: true, failed: at === 0 ? again : 0 };
  }
  const fails = sessions.filter((s) => s.top >= PLATE_MIN && now - s.ts <= FAIL_MS && tooMuch(s)).length;
  const free = sessions.filter((s) => s.top < PLATE_MIN);
  const next = bodyweightNextSession((free.length ? free : sessions.map((s) => ({ ...s, sets: s.sets.filter((_, i) => /** @type {number} */ (s.kg[i]) < PLATE_MIN) }))).flatMap((s) => s.sets), hi)
    ?? { reps: lo, last: 0 };
  const since = at < 0 ? sessions : sessions.slice(0, at);
  const end = since.findIndex((s) => !topped(s));
  const run = end < 0 ? since.length : end;
  const careful = onboardingValue('experience') === 'incepator' || Number(onboardingValue('age')) >= CAREFUL_AGE;
  const ready = run >= (careful ? SESSIONS_CAREFUL : SESSIONS) + AFTER_FAIL * fails
    && now - /** @type {number} */ (sessions[0]?.ts) < BREAK_MS;
  return { onPlate: null, own: false, due: ready && plate > 0 && !hurts(ex, now) ? plate : 0, ...next, lo, hi, back: at >= 0, failed: at === 0 ? /** @type {any} */ (loaded).top : 0 };
}

/**
 * The newest row of a lift logged only at 0 kg, on the day its first plate is due: with it the
 * lift has a history and the plan takes the load from DP, not the 0 kg of a first time.
 * @param {any} dp @param {string} ex @returns {any[]}
 */
export function plateDueRow(dp, ex) {
  if (!takesPlate(ex) || bodyShareKg(ex) > 0) return [];
  return beforePlate(dp, ex, clockNow())?.due ? [{ .../** @type {any} */ (sessionsOf(ex)[0]).sets[0] }] : [];
}

/**
 * The recommendation while the plate is still to come; null = DP decides as before.
 * @param {any} dp @param {string} ex
 * @param {{ nowMs?: number|undefined, holdBack?: boolean, lighterWeek?: boolean }} o holdBack = tired or a hard last session: no new plate today
 *   With a plate of his own, a lighter week or pain allow `most`: what he had on the last time.
 */
export function firstPlateRec(dp, ex, { nowMs, holdBack, lighterWeek }) {
  const now = nowMs ?? clockNow();
  const s = beforePlate(dp, ex, now, lighterWeek);
  if (!s) return null;
  if (s.own) return { ...s, holdBack: holdBack === true, ...(lighterWeek || hurts(ex, now, true) ? { most: s.onPlate?.kg ?? 0 } : {}) };
  const share = bodyShareKg(ex);
  if (s.again) {
    return { rec: {
      kg: share + s.again, repsTarget: s.reps, rir: 2, status: 'CONSOLIDATE', statusColor: 'var(--accent)', statusLabel: '🟡 Continuam',
      progressionNote: `${s.failed > 0 ? 'Ultima sesiune a fost grea · ramanem' : 'Ramanem'} la ${s.again} kg si tintim ${s.reps} reps.`,
      progressionStage: 1, intensityLabel: dp.getIntensityLabel(2), repsRange: `${s.lo}–${s.hi}`,
    } };
  }
  const kg = holdBack || lighterWeek ? 0 : s.due;
  // At 0 kg with nothing else logged the plan already follows his reps.
  if (!s.due && !s.back) return share > 0 ? { ...s, holdBack: holdBack === true } : null;
  const more = s.reps > s.last;
  const reps = kg > 0 ? s.lo : s.reps;
  const status = kg > 0 ? 'INCREASE' : s.failed > 0 ? 'EASE BACK' : more ? 'CATCH UP' : 'ON TARGET';
  return { rec: {
    kg: share + kg, repsTarget: reps, rir: 2, status,
    statusColor: kg > 0 || status === 'ON TARGET' ? 'var(--green)' : 'var(--accent)',
    statusLabel: kg > 0 ? '🟢 Adaugam greutate' : s.failed > 0 ? '🟡 Usuram putin' : '🟢 Urcam reps',
    progressionNote: kg > 0 ? `${s.last} reps in toate seturile · azi adaugam ${kg} kg si tintim ${reps} reps.`
      : s.failed > 0 ? `Cu greutate a fost prea greu · azi doar corpul, ${reps} reps.`
        : `Ultima data: ${s.last} reps · azi ${reps}.`,
    progressionStage: 1, intensityLabel: dp.getIntensityLabel(2), repsRange: `${s.lo}–${s.hi}`,
  } };
}

/**
 * The end of DP's own answer on a body lift: no load before its plate is due, and after it only
 * what plates make, his own. With pain or in a lighter week never more than the last time.
 * @param {any} result @param {string} ex @param {ReturnType<typeof firstPlateRec>} state
 */
export function onRealPlates(result, ex, state) {
  if (!state || !('lo' in state)) return result;
  const share = bodyShareKg(ex);
  if (!state.own) {
    if (!(share > 0) || result.kg - share <= 0.25) return result;
    return Object.assign(result, {
      kg: share, repsTarget: state.reps, status: state.reps > state.last ? 'CATCH UP' : 'ON TARGET',
      progressionNote: `Ultima data: ${state.last} reps · azi ${state.reps}.`,
    });
  }
  const plates = platesAtHand();
  // Not plain plates: only what he has, the one he used last too, and no heavier than DP asks.
  const his = Math.round((state.his ?? 0) * 2) / 2;
  const have = plates === PLATES || !plates.length ? PLATES : [...plates, his].sort((a, b) => a - b);
  const real = (/** @type {number} */ kg) => nearest(have === PLATES ? have : have.filter((p) => p <= Math.max(his, kg) + 0.25), kg);
  ownStep(result, share, state, have, real);
  if (state.most === undefined) return result;
  const near = real(state.most);
  const kg = Math.abs(near - state.most) < 0.75 ? near : Math.round(state.most * 2) / 2;
  if (result.kg - share <= kg + 0.25) return result;
  delete result.activeProbe;
  return Object.assign(result, {
    kg: share + kg, repsTarget: state.reps, repsRange: `${state.lo}–${state.hi}`,
    status: state.reps > state.last ? 'CONSOLIDATE' : 'ON TARGET', statusColor: 'var(--accent)', statusLabel: '🟡 Continuam',
    progressionNote: `${kg > 0 ? `Ramanem la ${kg} kg` : 'Azi doar corpul'} · ${state.reps} reps.`,
  });
}

/** The weight of `have` closest to `kg`, 0 = none. Halfway goes up only between plates of 2.5 kg. @param {number[]} have @param {number} kg */
function nearest(have, kg) {
  return have.reduce((best, p) => (p - kg < kg - best || (p - kg === kg - best && p - kg <= PLATE_MIN) ? p : best), 0);
}

/**
 * Every set at the top with a plate brings the next one: DP reads the body in the load, so a
 * pull-up stood at +5 x 10, over the cap of the plate alone.
 * @param {any} result @param {number} share @param {{ onPlate: { kg: number, reps: number, topped: boolean, lo: number }|null, holdBack: boolean, most?: number }} state
 * @param {number[]} have the weights he has @param {(kg: number) => number} real the one of them for a load
 */
function ownStep(result, share, state, have, real) {
  if (!(share > 0) && have === PLATES) return; // a plate held alone: DP steps by the same 2.5 kg
  const added = result.kg - share;
  const last = state.onPlate;
  const same = (/** @type {number} */ kg) => last !== null && kg <= last.kg + 0.25;
  // DP stays at his plate, or asks for one he does not have (7.5 kg with 5 and 10).
  const stays = same(real(added)) && !(share === 0 && same(added));
  if (last?.topped && !state.holdBack && state.most === undefined && !result.returnDeload && (stays || (share > 0 && added < last.kg + PLATE_MIN))) {
    const from = real(last.kg);
    const kg = have.find((p) => p > from + 0.25 && p - from <= STEP_MAX);
    if (kg) {
      Object.assign(result, {
        kg: share + kg, repsTarget: last.lo, status: 'INCREASE', statusColor: 'var(--green)', statusLabel: '🟢 Adaugam greutate',
        progressionNote: `Toate seturile complete · azi ${kg} kg si tintim ${last.lo} reps.`,
      });
      return;
    }
  }
  if (added < PLATE_MIN) return;
  const kg = real(added);
  // A step smaller than a plate is no step: the same plate, one rep more.
  if (last && added > last.kg + 0.25 && kg <= last.kg + 0.25) result.repsTarget = Math.max(result.repsTarget, last.reps);
  result.kg = share + kg;
}
