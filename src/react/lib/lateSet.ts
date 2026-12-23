// ══ LATE SET — a set done today but never logged, added afterwards (forgotten_set_v1) ══
// It goes to the lift it was done on, after that lift's last set and before whatever was
// logged next, and is marked `late`: its time is a guess, so no rest is measured from it.

import { getMetricType } from '../../engine/metricType.js';
import { effectiveLoadKg, isBodyweightExercise } from '../../engine/bodyweightLoad.js';
import { DP } from '../../engine/dp.js';
import { DB } from '../../db.js';
import { getPRDelta, type PlannedExercise } from './engineWrappers';
import { getCurrentWeightKg } from './userProfile';
import { RETIRED_SLOT_BASE } from '../stores/workoutStore';
import type { ExerciseHistoryEntry, WorkoutState } from '../stores/workoutStore.types';

type Session = Pick<WorkoutState, 'history' | 'droppedExercises' | 'sessionStart'> & { swapOrigins?: WorkoutState['swapOrigins'] | undefined };

/** A lift of today and where its sets are kept: its place in the list, or a retired slot. */
export interface TodayLift {
  engineName: string;
  name: string;
  slot: number;
  sets: readonly ExerciseHistoryEntry[];
  planned: PlannedExercise | undefined;
  metricType: 'reps' | 'time' | 'distance' | 'carry';
  isBodyweight: boolean;
}

/** One set's work (~45 s) comes on top of the rest before it. */
const SET_SEC = 45;
const REST_SEC = 90;

const lastTs = (sets: readonly ExerciseHistoryEntry[]): number => Math.max(0, ...sets.map((h) => h.timestamp ?? 0));

/** Every lift of today, the one worked on last first: in the list, swapped away, or dropped. */
export function todayLifts(s: Session, list: readonly PlannedExercise[]): TodayLift[] {
  const lifts = new Map<string, TodayLift>();
  const add = (engineName: string, name: string, slot: number, planned: PlannedExercise | undefined): void => {
    if (!engineName || lifts.has(engineName)) return;
    lifts.set(engineName, {
      engineName, name, slot, planned,
      sets: s.history[slot] ?? [],
      metricType: planned?.metricType ?? getMetricType(engineName),
      isBodyweight: planned?.isBodyweight ?? isBodyweightExercise(engineName),
    });
  };
  const swapped = s.swapOrigins?.sessionStart === s.sessionStart ? Object.values(s.swapOrigins.byId).map((o) => o.original) : [];
  const plannedOf = (engineName: string): PlannedExercise | undefined =>
    [...list, ...swapped].find((e) => (e.engineName ?? e.name) === engineName);
  list.forEach((e, i) => { if (!s.droppedExercises[i]) add(e.engineName ?? e.name, e.name, i, e); });
  let free = RETIRED_SLOT_BASE;
  for (const slot of Object.keys(s.history).map(Number).filter((k) => k >= RETIRED_SLOT_BASE).sort((a, b) => b - a)) {
    const first = s.history[slot]?.[0];
    if (first?.engineName) add(first.engineName, first.exerciseName ?? first.engineName, slot, plannedOf(first.engineName));
    free = Math.max(free, slot + 1);
  }
  list.forEach((e, i) => { if (s.droppedExercises[i]) add(e.engineName ?? e.name, e.name, free, e); });
  return [...lifts.values()].sort((a, b) => lastTs(b.sets) - lastTs(a.sets));
}

/** When a set left out of `lift` was most likely done: a rest after its last one, never past the set logged next. */
export function lateSetTime(s: Session, lift: Pick<TodayLift, 'sets' | 'planned'>, now: number): number {
  const all = Object.values(s.history).flat().map((h) => h.timestamp ?? 0);
  const prev = lastTs(lift.sets) || Math.max(s.sessionStart ?? now, ...all);
  const next = Math.min(now, ...all.filter((ts) => ts > prev));
  return Math.round(Math.min(prev + ((lift.planned?.restSec ?? REST_SEC) + SET_SEC) * 1000, (prev + next) / 2));
}

export interface LateSet {
  /** The added weight on a bodyweight lift. */
  kg: number;
  reps: number;
  durationSec: number;
  rating: ExerciseHistoryEntry['rating'];
}

/** The history entry, the same shape as a set logged on time. */
export function lateEntry(lift: TodayLift, set: LateSet, timestamp: number): ExerciseHistoryEntry {
  const { engineName } = lift;
  return {
    kg: lift.isBodyweight ? effectiveLoadKg(engineName, set.kg, getCurrentWeightKg()) : set.kg,
    reps: set.reps,
    rating: set.rating,
    timestamp,
    late: true,
    engineName,
    exerciseName: lift.name,
    ...(!lift.isBodyweight && DP.getState(engineName).lastW === 0 ? { calibration: true } : {}),
    ...(lift.isBodyweight ? { addedKg: set.kg } : {}),
    ...(lift.metricType !== 'reps' ? { durationSec: set.durationSec } : {}),
  };
}

type Row = { ex?: string; w?: number; reps?: string | number; baseline?: boolean; calibration?: boolean };

/** The record banner this set raises against today's other sets and every workout before, or nothing. */
export function recordOf(history: WorkoutState['history'], entry: ExerciseHistoryEntry): Partial<Pick<WorkoutState, 'prHit' | 'prData'>> {
  const ex = entry.engineName!;
  if (entry.durationSec || entry.calibration) return {};
  const flags = (r: Row) => ({ ...(r.baseline ? { baseline: true } : {}), ...(r.calibration ? { calibration: true } : {}) });
  const delta = getPRDelta(ex, { w: entry.kg, reps: entry.reps }, [
    ...Object.values(history).flat().filter((h) => h.engineName === ex && h !== entry).map((h) => ({ ex, w: h.kg, reps: h.reps, ...flags(h) })),
    ...((DB.getShared ? DB.getShared<Row[]>('logs') : DB.get<Row[]>('logs')) ?? []).filter((l) => l?.ex === ex).map((l) => ({ ex, w: Number(l.w), reps: Number(l.reps), ...flags(l) })),
  ]);
  if (!delta) return {};
  const { deltaKg, kg, type, deltaPct, oneRMEstimate } = delta;
  return { prHit: true, prData: { exercise: entry.exerciseName ?? ex, deltaKg, kg, type, deltaPct, oneRMEstimate } };
}
