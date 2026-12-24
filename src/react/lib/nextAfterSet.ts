// ══ NEXT AFTER SET — what the next set opens on once a set is rated ═══════════════
// The in-session autoregulation (DP.checkInSessionAdjust) and his set shape on top of it.
// One rule for logging a set and for correcting one, on the web and native screens. The
// engine learns from the set while it answers; a caller that must not teach it twice puts
// the lesson back (setLearning.ts).

import type { PlannedExercise } from './engineWrappers';
import type { ExerciseHistoryEntry } from '../stores/workoutStore.types';
import { INSESSION_RATING_TO_RPE } from '../stores/workoutStore.logic';
import { zeroTriedSince } from '../hooks/useZeroTry';
import { resolveActivePhase } from './phaseResolution';
import { debugLog } from './debugLog';
import { DP } from '../../engine/dp.js';
import { bodyweightNextSet } from '../../engine/dp/bodyweightNextSet.js';
import { platesAtHand } from '../../engine/dp/addedPlate.js';
import { getNextWeight, getPrevWeight } from '../../config/weights.js';
import { isEnabled } from '../../util/featureFlags.js';
import { t } from '../../i18n/index.js';

type Slot = { kg: number; reps: number; hold?: true };
type Rated = Pick<ExerciseHistoryEntry, 'reps' | 'rating'>;

export interface SetDone {
  exercise: PlannedExercise;
  /** 0-based place of the set in its lift. */
  setIdx: number;
  /** Every rated set of the lift up to and including this one. */
  rated: readonly Rated[];
  /** What was recommended for it. */
  recKg: number;
  recReps: number;
  /** What he did: the load on the field (added kg for bodyweight) and the load it trains with. */
  kg: number;
  effKg: number;
  wasManualOverride: boolean;
  userConfirmed: boolean;
  slotAt: (k: number) => Slot;
  /** The lift carries a set shape today (opener, top, back-offs). */
  shaped: boolean;
  /** Neither lightened (deload, pain, "Mai usor") nor "Mai greu" today: a first set may correct its load. */
  plainDay: boolean;
  sessionStart: number | null;
  /** When it was done, if not now (a workout learned again). */
  nowMs?: number;
}

export interface NextSet {
  kg: number;
  reps: number;
  msg: string | null;
  /** The planned load of that set, for liveRec. */
  base: number;
  /** The engine or the shape named a load: it goes into the field too. */
  loadNamed: boolean;
  /** The engine moved the target up or down after this set. */
  corrected: boolean;
}

/** Did he do something else than recommended: half an equipment step, or other reps. */
export function differsFromRec(engineKey: string, kg: number, recKg: number, reps: number, recReps: number): boolean {
  if (recReps > 0 && reps !== recReps) return true;
  if (!(recKg > 0)) return false;
  try {
    const up = getNextWeight(recKg, engineKey) - recKg;
    const down = recKg - getPrevWeight(recKg, engineKey);
    const step = Math.min(up > 0 ? up : Infinity, down > 0 ? down : Infinity);
    return Number.isFinite(step) && Math.abs(kg - recKg) >= step / 2;
  } catch {
    return false;
  }
}

interface Adjust { adjust: boolean; dir?: 'down' | 'up'; newKg?: number; newReps?: number; msg?: string }

/** The engine's answer (it learns from the set while it gives it) and the set that follows. */
export function askNext(d: SetDone): { next: NextSet; adjust: Adjust } {
  const { exercise, setIdx, rated, recKg, recReps, kg, effKg, wasManualOverride, slotAt, sessionStart } = d;
  const engineKey = exercise.engineName ?? exercise.name;
  const { reps, rating } = rated[rated.length - 1]!;
  const curSlot = slotAt(setIdx);
  const nextSlot = slotAt(setIdx + 1);
  // dp_insession_override_follow_v1 (founder 2026-12-14) — an opener he skipped is
  // measured against the working set it leads to, not the lighter opener: 80x8 on a
  // 60x10 opener read as an ego jump "too heavy" and capped him at 70x10.
  const vsWorking = isEnabled('dp_insession_override_follow_v1') && d.shaped
    && setIdx === 0 && nextSlot.kg > curSlot.kg && wasManualOverride;
  const adjust = (exercise.isBodyweight === true ? bodyweightNextSet({
    reps, recReps, rpe: INSESSION_RATING_TO_RPE[rating], addedKg: kg,
    maxReps: DP.getRepsRange(engineKey)[1] ?? 12, plates: platesAtHand(),
  }, t) : DP.checkInSessionAdjust(engineKey, rated.map((s) => INSESSION_RATING_TO_RPE[s.rating]), rated.map((s) => s.reps), {
    energyPhase: resolveActivePhase(), // the cut test follows the resolved phase (dp_resolved_phase_v1)
    // The LIVE recommendation, not the exercise target: an earlier in-session bump is the
    // baseline for the next one.
    recKg: vsWorking ? nextSlot.kg : recKg,
    recReps: vsWorking ? nextSlot.reps : recReps,
    loggedKg: effKg,
    wasManualOverride,
    setIdx: setIdx + 1,
    // A flagged outlier he confirmed is learned from; otherwise the engine skips it.
    userConfirmed: d.userConfirmed,
    ...(d.plainDay ? { planReps: curSlot.reps } : {}),
    ...(d.nowMs === undefined ? {} : { nowMs: d.nowMs }),
  })) as Adjust;

  const engineKg = adjust.adjust && typeof adjust.newKg === 'number' ? adjust.newKg : null;
  const engineReps = adjust.adjust && typeof adjust.newReps === 'number' ? adjust.newReps : null;
  const next: NextSet = {
    kg: engineKg ?? recKg,
    reps: engineReps ?? recReps,
    msg: adjust.adjust ? adjust.msg ?? null : null,
    base: nextSlot.kg,
    loadNamed: engineKg !== null,
    corrected: adjust.adjust && (adjust.dir === 'up' || adjust.dir === 'down'),
  };

  // dp_opener_set_v1 / dp_set_shape_v1 — the next set follows his shape. Climbing: the
  // planned load (or the engine's higher climb); a hard set keeps the engine's ease.
  // Backing off: the planned back-off, or the engine's ease when that is lower. A reps-only
  // step (50x10 → 50x8) follows the shape too; an engine climb on that set still wins.
  const repsStep = nextSlot.kg === curSlot.kg && (nextSlot.reps !== curSlot.reps || nextSlot.hold) && adjust.dir !== 'up';
  const climbing = nextSlot.kg > curSlot.kg;
  if (d.shaped && !zeroTriedSince(engineKey, sessionStart) && (nextSlot.kg !== curSlot.kg || repsStep)
    && !(climbing && adjust.dir === 'down')) {
    const work = climbing
      ? Math.max(nextSlot.kg, adjust.dir === 'up' && engineKg !== null ? engineKg : 0)
      : nextSlot.hold && reps >= nextSlot.reps ? nextSlot.kg : Math.min(nextSlot.kg, engineKg ?? Infinity);
    // Backing off onto the load he already chose, the reps follow what he did there
    // (16x10 → 16x10, not the planned 16x7 back-off).
    const followed = isEnabled('dp_insession_override_follow_v1') && !climbing
      && engineKg !== null && work === engineKg && engineReps !== null;
    const workReps = followed ? Math.max(nextSlot.reps, engineReps) : nextSlot.reps;
    const key = climbing
      ? (setIdx === 0 ? 'workout.adjust.openerToWorking' : 'workout.adjust.shapeUp')
      : work === curSlot.kg ? 'workout.adjust.shapeReps' : 'workout.adjust.shapeDown';
    next.kg = work;
    next.reps = workReps;
    next.msg = followed && work === effKg ? (adjust.msg ?? null) : t(key, { kg: work, reps: workReps });
    next.loadNamed = true;
  }
  return { next, adjust };
}

export function nextAfterSet(d: SetDone): NextSet {
  const { exercise, setIdx, rated, recKg, recReps, effKg, sessionStart } = d;
  const { rating } = rated[rated.length - 1]!;
  const { next, adjust } = askNext(d);

  // D107 — "after you entered X and rated Y, Andura now recommends Z" (or that it held).
  debugLog.event(
    'adjust',
    {
      exercise: exercise.name,
      setIdx: setIdx + 1,
      fromRecKg: recKg,
      fromRecReps: recReps,
      enteredKg: effKg,
      rating,
      toRecKg: adjust.adjust ? adjust.newKg ?? recKg : recKg,
      toRecReps: adjust.adjust ? adjust.newReps ?? recReps : recReps,
      dir: adjust.adjust ? (adjust.dir ?? 'up') : 'hold',
      reason: adjust.adjust ? (adjust.msg ?? null) : 'no-adjust',
    },
    { route: '/app/antrenor/workout', exercise: exercise.name, setIdx: setIdx + 1, shownKg: recKg, shownReps: recReps },
    sessionStart ?? undefined,
    exercise.engineName ?? exercise.name,
  );
  return next;
}
