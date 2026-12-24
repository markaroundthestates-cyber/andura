// ══ SESSION LOAD — the kg a deload / "Mai usor" / "Mai greu" day prescribes ══
// One rule for every screen that shows today's weights. The Workout screen used to
// own it alone, so on a deload week the preview and the day sheet listed the full
// weights and the session then asked for lighter ones.

import { DP } from '../../engine/dp.js';
import { roundToEquipmentWeight, getPrevWeightGym, getNextWeightGym } from '../../config/weights.js';
import { isAssisted } from '../../engine/dp/assistedLift.js';
import { topSlot } from '../../engine/dp/opener.js';
import { warmupRampFor } from '../../engine/warmupRamp.js';
import { isEnabled } from '../../util/featureFlags.js';
import { resolveIntensityFactors } from './intensityFactors';
import type { PlannedExercise, PlannedWorkoutOutput } from './engineWrappers';

export type LoadMod = PlannedWorkoutOutput['intensityMod'];
type LoadContext = Pick<PlannedWorkoutOutput, 'energyAdjustment' | 'deloadPctDecrement'>;

/**
 * Working kg for `ex` under `mod`. Bodyweight rows keep their ADDED weight, only not a
 * heavier plate than the last time on a 'minus' day (`lighterDay`). The
 * 'minus' scale is floored at ONE real ladder rung below the last LOGGED working
 * weight (deload_minus_history_floor_v1, founder 07-15: an ease never reads as the
 * coach forgetting what he lifts); no history → no floor.
 */
export function scaledTargetKg(
  ex: Pick<PlannedExercise, 'name' | 'targetKg' | 'lighterDay'> & { engineName?: string; isBodyweight?: boolean },
  mod: LoadMod,
  ctx: LoadContext,
): number {
  const raw = ex.targetKg;
  if (ex.isBodyweight) return mod === 'minus' ? Math.min(raw, ex.lighterDay?.kg ?? raw) : raw;
  if (mod === 'normal') return raw;
  const key = ex.engineName ?? ex.name;
  // The kg is help there: a lighter day is one pin more of it, a harder one a pin less.
  if (isAssisted(key)) return (mod === 'plus' ? getPrevWeightGym(raw, key) : getNextWeightGym(raw, key)) || raw;
  const { minus, plus } = resolveIntensityFactors(ctx.energyAdjustment ?? null, ctx.deloadPctDecrement);
  if (mod === 'plus') return roundToEquipmentWeight(raw * plus, key);
  const scaled = roundToEquipmentWeight(raw * minus, key);
  if (!isEnabled('deload_minus_history_floor_v1')) return scaled;
  try {
    const lastW = DP.getState(key).lastW || 0;
    if (!(lastW > 0)) return scaled;
    const floorKg = Number(getPrevWeightGym(lastW, key));
    if (!Number.isFinite(floorKg) || floorKg <= 0) return scaled;
    return Math.min(Math.max(scaled, floorKg), Math.max(raw, scaled));
  } catch {
    return scaled; // never block a screen on a ladder/state read failure
  }
}

/** The reps that go with scaledTargetKg: they change only where a body lift gives back its new plate. */
export function scaledTargetReps(ex: Pick<PlannedExercise, 'targetKg' | 'targetReps' | 'lighterDay'>, mod: LoadMod): number {
  return mod === 'minus' && ex.lighterDay && ex.lighterDay.kg < ex.targetKg ? ex.lighterDay.reps : ex.targetReps;
}

/**
 * The exercise list as the session will actually run it. An adapted day runs straight
 * sets (no lighter opener / back-offs), so the per-set shape is dropped with the scale.
 */
export function exercisesUnderLoad(
  exercises: ReadonlyArray<PlannedExercise>,
  mod: LoadMod,
  ctx: LoadContext,
): PlannedExercise[] {
  if (mod === 'normal') return [...exercises];
  return exercises.map((ex) => {
    if (ex.isBodyweight) {
      const targetKg = scaledTargetKg(ex, mod, ctx);
      if (targetKg === ex.targetKg) return ex;
      const { repsBand: _band, ...row } = ex;
      return { ...row, targetKg, targetReps: scaledTargetReps(ex, mod) };
    }
    const { setTargets: _shape, openKg: _openKg, openReps: _openReps, firstBack: _firstBack, ...rest } = ex;
    return { ...rest, targetKg: scaledTargetKg(ex, mod, ctx) };
  });
}

/**
 * The warm-up primers for the lead lift. The plan ramps toward the unscaled load, so on
 * an adapted day the last primer (90%) could be heavier than the working set itself.
 */
export function warmupUnderLoad<T extends { kg: number; reps: number; pct: number }>(
  steps: ReadonlyArray<T>,
  lead: PlannedExercise | undefined,
  mod: LoadMod,
  ctx: LoadContext,
): ReadonlyArray<T> {
  if (mod === 'normal' || !lead || steps.length === 0) return steps;
  return warmupRampFor(scaledTargetKg(lead, mod, ctx), { exerciseName: lead.engineName ?? lead.name }) as T[];
}

/**
 * Set k of sets on the shape (resampled onto the set count). One rule for the live
 * target, the rest preview of the next lift and the day sheet. Fewer sets than the shape
 * may skip its top (60/80/65 on two): one of them still does it (dp_shape_keeps_top_v1).
 */
export function shapeSlot<T extends { kg: number }>(shape: ReadonlyArray<T>, sets: number, k: number): T | undefined {
  const n = Math.max(1, sets);
  const last = shape.length - 1;
  const at = (i: number): T | undefined => shape[n <= 1 ? last : Math.min(last, Math.max(0, Math.round((i * last) / (n - 1))))];
  if (n <= last && isEnabled('dp_shape_keeps_top_v1')) {
    const top = Math.max(...shape.map((s) => s.kg));
    const skipped = !Array.from({ length: n }, (_, i) => at(i)).some((s) => s?.kg === top);
    const topIdx = shape.findIndex((s) => s.kg === top);
    if (skipped && k === topSlot(topIdx / last, n)) return shape[topIdx];
  }
  return at(k);
}

/**
 * Set `k` (0-based) as the Workout screen prescribes it on a normal day: the lighter
 * opener / back-offs when the lift carries a shape, else the straight target.
 */
export function plannedSet(ex: PlannedExercise, k: number): { kg: number; reps: number } {
  const straight = { kg: ex.targetKg, reps: ex.targetReps };
  if (ex.isBodyweight) return straight;
  const shape = ex.setTargets;
  if (Array.isArray(shape) && shape.length >= 2) {
    return shapeSlot(shape, ex.sets, k) ?? straight;
  }
  if (k === 0 && ex.sets > 1 && typeof ex.openKg === 'number' && ex.openKg > 0 && ex.openKg < ex.targetKg) {
    return { kg: ex.openKg, reps: ex.openReps ?? ex.targetReps };
  }
  return straight;
}
