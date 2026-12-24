// ══ REST OF A LIFT — the evening half of a workout started in the morning ══
// The morning's sets were read as a finished workout, so the evening half opened one step
// heavier (95x8 in the morning, 100x8 at night). The sets still owed go on where he stopped:
// the kg he worked with, the reps the morning asked for, and after a hard or short set what
// the workout screen would have asked next. Never more than the morning.

import { DP } from '../../engine/dp.js';
import { DB } from '../../db.js';
import { t } from '../../i18n/index.js';
import { loggedRowMatcher } from '../../engine/dp/logIdentity.js';
import { sorePressReps } from '../../engine/movementExclusion.js';
import { bodyweightNextSet } from '../../engine/dp/bodyweightNextSet.js';
import { platesAtHand } from '../../engine/dp/addedPlate.js';
import { loggedToday } from '../../engine/schedule/scheduleAdapter/secondSession.js';
import { INSESSION_RATING_TO_RPE, RATING_TO_RPE } from '../stores/workoutStore.logic';
import { resolveActivePhase } from './engineWrappers.nutrition';
import { plannedSet } from './sessionLoad';
import type { PlannedExercise } from './engineWrappers';

interface Row { ex: string; ts: number; w?: number; reps?: number | string; rpe?: number; rk?: number; dl?: boolean }

/** The live rules without what they learn: the morning already taught it. */
const readOnlyDP = Object.assign(Object.create(DP) as typeof DP, {
  _recordSessionBias: () => {},
  _recordCalibration: () => {},
});

/**
 * @param compose the lift as planned from storage, for that many sets; `before` = only what was
 *   known before that moment
 * @returns null when he did not touch the lift today
 */
export function restOfLift(
  name: string,
  owed: number,
  now: Date,
  compose: (sets: number, before: number) => PlannedExercise,
): PlannedExercise | null {
  const logs = (DB.get('logs') ?? []) as Row[];
  const today = loggedToday(logs, now, () => undefined);
  if (!today || !DB.readScope) return null;
  const mine = loggedRowMatcher(name);
  const done = logs.filter((l) => l && l.ts >= today.firstTs && l.ts <= now.getTime() && mine(l)).sort((a, b) => a.ts - b.ts);
  const last = done.at(-1);
  if (!last) return null;
  // Storage as the morning found it.
  return DB.readScope(() => {
    const morning = compose(done.length + owed, today.firstTs);
    const { setTargets: _shape, openKg: _openKg, openReps: _openReps, firstBack: _firstBack, activeProbe: _probe, recTrace: _trace, ...card } = morning;
    // The shoulder hurts since the morning: its press does not go on at the morning's load.
    const most = sorePressReps(name, now.getTime()) ? morning.targetKg : Infinity;
    const rest = (kg: number, reps: number, eased: boolean): PlannedExercise => ({
      ...card, sets: owed, targetKg: Math.min(kg, most), targetReps: reps, recReason: { status: eased ? 'EASE BACK' : 'CONSOLIDATE' },
    });
    // A deload day's load is scaled by the screen; a hold has no reps to follow.
    if (last.dl === true || morning.targetSec !== undefined) return rest(morning.targetKg, morning.targetReps, false);
    const shown = plannedSet(morning, done.length - 1);
    const next = plannedSet(morning, done.length);
    const reps = parseInt(String(last.reps), 10);
    const rpe = Number(last.rpe) >= RATING_TO_RPE.greu ? INSESSION_RATING_TO_RPE.greu : Number(last.rpe) || RATING_TO_RPE.potrivit;
    if (morning.isBodyweight) {
      const step = bodyweightNextSet({ reps, recReps: shown.reps, rpe, addedKg: shown.kg, maxReps: DP.getRepsRange(name)[1] ?? 12, plates: platesAtHand() }, t);
      return step.dir === 'down' ? rest(step.newKg ?? next.kg, step.newReps ?? next.reps, true) : rest(next.kg, next.reps, false);
    }
    const kg = Number(last.w) || shown.kg;
    const recKg = Number(last.rk) || shown.kg;
    const step = readOnlyDP.checkInSessionAdjust(name, [rpe], [reps], {
      energyPhase: resolveActivePhase(), recKg, recReps: shown.reps, loggedKg: kg, wasManualOverride: kg !== recKg, userConfirmed: true, planReps: morning.targetReps,
    }) as { dir?: 'down' | 'up'; newKg?: number; newReps?: number };
    const down = step.dir === 'down';
    const onKg = down ? step.newKg ?? kg : kg;
    const eased = down && (onKg !== kg || Number(step.newReps) < shown.reps);
    // His back-off comes down as the morning planned it, his opener goes up unless it was hard.
    if (next.kg < shown.kg) return rest(Math.min(next.kg, onKg), next.reps, eased);
    if (next.kg > shown.kg && !down) return rest(Math.max(next.kg, kg), next.reps, false);
    return rest(onKg, down ? step.newReps ?? shown.reps : next.reps, eased);
  }, [['logs', JSON.stringify(logs.filter((l) => l && l.ts < today.firstTs))], ['session-bias', null]]);
}
