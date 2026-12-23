// ══ MOAT "why?" (#56) — engine status → plain-RO i18n key (flag dp_moat_why_v1)
// Maps the engine's REAL per-exercise decision status — PlannedExercise.recReason
// .status (F5-W0), the machine enum getSmartRecommendation already computed — to a
// plain, jargon-free i18n KEY under `why.reason.*`. This is the moat's truth-gate:
// the "why?" the user taps is the engine's ACTUAL branch for THIS exercise this
// session, never a kg-vs-last re-guess.
//
// MINIMALISM (Daniel LOCK 2026-06-08 §5) + GIGEL rule: one sentence, ON TAP, never
// pushed. The i18n copy carries ZERO jargon (no RPE/RIR/e1RM/1RM/MEV) — a {kg}
// number is allowed (a number is not jargon) but is interpolated by the caller only
// when the key needs it. This module returns the KEY; the engine's own hardcoded
// progressionNote is NEVER printed directly (i18n-leak rule).
//
// Unmapped / absent status → null → the caller degrades to the honest fallback
// ladder (categorical summary, then why.unavailable). Never invents a reason.

import { DP } from '../../engine/dp.js';
import { t } from '../../i18n/index.js';
import { isAssisted } from '../../engine/dp/assistedLift.js';
import { liftedBefore } from '../../engine/dp/easyRun.js';
import { scaledTargetKg } from './sessionLoad';
import type { PlannedExercise, PlannedWorkoutOutput } from './engineWrappers';

/**
 * Normalize a raw engine status (e.g. 'EASE BACK', 'STAGNANT +SET') to an i18n
 * key under `why.reason.*`. Returns null for an absent / unknown status so the
 * caller can fall back honestly.
 *
 * @param status the engine's machine status enum (recReason.status)
 */
export function whyForStatus(status: string | null | undefined): string | null {
  if (typeof status !== 'string' || status.trim() === '') return null;
  const key = WHY_REASON_KEY[status.trim().toUpperCase()];
  return key ?? null;
}

// C16-METRIC-WHY: a time/carry metric exercise is prescribed in SECONDS, never
// weight × reps, so the weight-framed why.reason.* copy ("urc greutatea", "adaug o
// serie in loc de greutate") LIES on a hold/carry. This returns the seconds/hold/
// carry-framed why.reasonMetric.* key for the same engine status. Mirrors whyForStatus
// exactly (same status enum → same set of distinct reasons) but in metric language;
// absent/unknown status → null so the caller degrades to the honest fallback ladder.
export function whyForStatusMetric(status: string | null | undefined): string | null {
  const key = whyForStatus(status);
  if (key === null) return null;
  return key.replace('why.reason.', 'why.reasonMetric.');
}

// Every status the engine can emit (dp.js status enum) → one why.reason.* key.
// CATCH UP folds into INCREASE's "climbing toward your real weight" framing;
// ON TARGET / PEAK / CAP REPS / CAP share the "sweet spot, hold and build" framing
// (CAP = the over-cap clamp dp.js emits when working load hits its ceiling);
// STAGNANT +SET / TECHNIQUE keep the weight and aim at more reps (no set is added and no
// drop set is shown anywhere, so the copy promises neither).
const WHY_REASON_KEY: Readonly<Record<string, string>> = {
  INCREASE: 'why.reason.increase',
  'CATCH UP': 'why.reason.catchUp',
  'EASE BACK': 'why.reason.easeBack',
  CONSOLIDATE: 'why.reason.consolidate',
  INIT: 'why.reason.init',
  MAINTAIN: 'why.reason.maintain',
  'ON TARGET': 'why.reason.onTarget',
  PEAK: 'why.reason.onTarget',
  'CAP REPS': 'why.reason.onTarget',
  CAP: 'why.reason.onTarget',
  'STAGNANT +SET': 'why.reason.plateau',
  TECHNIQUE: 'why.reason.plateau',
  'SCALE BACK': 'why.reason.technique',
  'RETURN DELOAD': 'why.reason.returnDeload',
  'TOP REPS': 'why.reason.stackTop',
  'TOP HOLD': 'why.reason.hardSession',
  'TOP SLOW': 'why.reason.stackTopSlow',
};

/** The set of distinct why.reason.* keys (for the no-jargon ban test). */
export const WHY_REASON_KEYS: readonly string[] = Array.from(
  new Set(Object.values(WHY_REASON_KEY)),
);

/** Why today's weight is not the plan's own number (Workout's load scale), if it is not. */
export type WhyLoad = 'deload' | 'pain' | 'easier' | 'harder';

/** The scale acting on `ex` right now; undefined when its kg is the plan's own. */
export function whyLoadFor(
  ex: PlannedExercise,
  mod: PlannedWorkoutOutput['intensityMod'],
  session: { pain: boolean; userIntensity?: 'plus' | 'minus' | 'normal' | null | undefined },
  ctx: Pick<PlannedWorkoutOutput, 'energyAdjustment' | 'deloadPctDecrement'>,
): WhyLoad | undefined {
  if (scaledTargetKg(ex, mod, ctx) === ex.targetKg) return undefined;
  if (session.pain) return 'pain';
  if (session.userIntensity === 'minus') return 'easier';
  if (session.userIntensity === 'plus') return 'harder';
  return mod === 'minus' ? 'deload' : undefined;
}

/**
 * The reason line for the exercise as prescribed. One status covers several decisions
 * (CONSOLIDATE = "not recovered" but also the everyday "same weight, one more rep";
 * INCREASE raises the weight or only the reps), so the wording is picked from what the
 * weight really did against the last logged one, and the line never names a move that
 * did not happen. The engine note is only matched, never printed.
 */
export function whyForExercise(
  ex: Pick<PlannedExercise, 'name' | 'targetKg' | 'recReason' | 'firstBack'> & { engineName?: string },
  opts: { metric?: boolean; load?: WhyLoad | undefined } = {},
): string | null {
  if (isAssisted(ex.engineName ?? ex.name)) return whyAssisted(ex.recReason?.status, opts.load);
  if (opts.load) return `why.load.${opts.load}`;
  const base = whyForStatus(ex.recReason?.status);
  if (base === null) return null;
  const note = ex.recReason?.note ?? '';
  let leaf = base.replace('why.reason.', '');
  if (leaf === 'consolidate' && !/^Recuperare incompleta/.test(note)) {
    leaf = /^Ultima sesiune a fost grea/.test(note) ? 'hardSession' : 'fillReps';
  }
  if (leaf === 'maintain' && !/definire/i.test(note)) leaf = 'settle';
  if (leaf === 'returnDeload' && ex.recReason?.liftBack) leaf = 'returnLift';

  if (opts.metric) {
    const key = `why.reasonMetric.${leaf}`;
    return t(key) === key ? 'why.reasonMetric.onTarget' : key;
  }

  if (ex.firstBack && leaf === 'returnDeload') return 'why.reason.returnFirstSet';
  if (ex.firstBack && leaf === 'returnLift') return 'why.reason.returnLiftFirstSet';
  const lastKg = lastLoggedKg(ex.engineName ?? ex.name);
  if (lastKg !== null) {
    const d = Math.sign(ex.targetKg - lastKg);
    if (leaf === 'increase' || leaf === 'catchUp') {
      if (d === 0) leaf = 'increaseReps';
      else if (d < 0) leaf = 'today';
      else if (leaf === 'catchUp' && liftedBefore(DP.getLogs(ex.engineName ?? ex.name, 60, true), ex.targetKg)) leaf = 'backTo';
    } else if (leaf === 'easeBack' || leaf === 'technique') {
      if (d > 0 || (d === 0 && leaf === 'technique')) leaf = 'today';
    } else if (leaf !== 'init' && leaf !== 'returnDeload' && leaf !== 'returnLift' && d !== 0) {
      leaf = 'today';
    }
  }
  return `why.reason.${leaf}`;
}

/** On an assisted lift the kg is help, so none of the weight lines are true for it. */
function whyAssisted(status: string | undefined, load: WhyLoad | undefined): string | null {
  if (load) return load === 'harder' ? 'why.assisted.harderDay' : 'why.assisted.easierDay';
  switch (status) {
    case undefined: return null;
    case 'INIT': return 'why.reason.init';
    case 'INCREASE': return 'why.assisted.less';
    case 'EASE BACK': return 'why.assisted.more';
    case 'RETURN DELOAD': return 'why.assisted.back';
    case 'ON TARGET': return 'why.assisted.lightest';
    default: return 'why.assisted.same';
  }
}

function lastLoggedKg(engineName: string): number | null {
  try {
    const state = DP.getState(engineName);
    return state.logs.length > 0 && Number.isFinite(state.lastW) ? state.lastW : null;
  } catch {
    return null;
  }
}
