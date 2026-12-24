// ══ MOVE A SET — logged on the wrong lift, moved to the one it was done on (move_set_v1) ══
// The session ends up as if the set had been logged there from the start: its place among that
// lift's sets, the record, what the engine learned from the workout, and what both lifts ask
// for next. Nothing of a workout under way is in the log or on its way to the account yet, so
// there is nothing to take back there.

import { DB } from '../../db.js';
import { DP } from '../../engine/dp.js';
import { effectiveLoadKg } from '../../engine/bodyweightLoad.js';
import { zeroTriedSince } from '../hooks/useZeroTry';
import { isEnabled } from '../../util/featureFlags.js';
import type { PlannedExercise } from './engineWrappers';
import { recordOf, todayLifts, type TodayLift } from './lateSet';
import { askNext, differsFromRec, type NextSet, type SetDone } from './nextAfterSet';
import { plannedSet, scaledTargetKg, scaledTargetReps } from './sessionLoad';
import { learningAtStart, readSetLearning, SET_LEARNING_KEYS } from './setLearning';
import { getCurrentWeightKg } from './userProfile';
import { debugLog } from './debugLog';
import { RETIRED_SLOT_BASE, useWorkoutStore } from '../stores/workoutStore';
import { cameTooSoon } from '../stores/workoutStore.logic';
import type { ExerciseHistoryEntry, WorkoutState } from '../stores/workoutStore.types';

type History = WorkoutState['history'];
type Sets = readonly ExerciseHistoryEntry[];

/** The lifts of today a set of `from` could belong to: measured the same way. */
export function moveTargets(lifts: readonly TodayLift[], from: TodayLift | undefined): TodayLift[] {
  if (!from) return [];
  return lifts.filter((l) => l.engineName !== from.engineName && l.metricType === from.metricType && l.isBodyweight === from.isBodyweight);
}

/** What the workout screen plans for set `k` of a lift today (the day's intensity included). */
function slotsOf(ex: PlannedExercise, s: WorkoutState): Pick<SetDone, 'slotAt' | 'shaped' | 'plainDay'> {
  const load = s.sessionExercises?.sessionStart === s.sessionStart ? s.sessionExercises?.load : undefined;
  const mod = s.sessionContext?.painContext != null ? 'minus' : s.sessionContext?.userIntensity ?? load?.intensityMod ?? 'normal';
  if (mod === 'minus' || mod === 'plus') {
    const kg = scaledTargetKg(ex, mod, { energyAdjustment: load?.energyAdjustment ?? null, deloadPctDecrement: load?.deloadPctDecrement ?? null });
    return { slotAt: () => ({ kg, reps: scaledTargetReps(ex, mod) }), shaped: false, plainDay: false };
  }
  const shaped = !ex.isBodyweight && ((ex.setTargets?.length ?? 0) >= 2 || (Number(ex.openKg) > 0 && Number(ex.openKg) < ex.targetKg));
  return { slotAt: (k) => plannedSet(ex, k), shaped, plainDay: true };
}

/** The question the engine was asked after set `i` of a lift. */
function ask(lift: TodayLift, planned: PlannedExercise, sets: Sets, i: number, s: WorkoutState, nowMs?: number): NextSet {
  const slots = slotsOf(planned, s);
  const set = sets[i]!;
  const slot = slots.slotAt(i);
  const recKg = set.recKg ?? slot.kg;
  const recReps = set.recReps ?? slot.reps;
  return askNext({
    ...slots, exercise: planned, setIdx: i, rated: sets.slice(0, i + 1), recKg, recReps,
    kg: lift.isBodyweight ? set.addedKg ?? 0 : set.kg, effKg: set.kg,
    wasManualOverride: differsFromRec(lift.engineName, set.kg, lift.isBodyweight ? 0 : recKg, set.reps, recReps),
    userConfirmed: set.confirmed === true, sessionStart: s.sessionStart,
    ...(nowMs === undefined ? {} : { nowMs }),
  }).next;
}

/** The set after the ones in `sets`, when the lift still has one and it is not simply the planned one. */
export function nextOn(lift: TodayLift, sets: Sets, s: WorkoutState, removedLast?: ExerciseHistoryEntry): NextSet | null {
  const { planned, slot } = lift;
  const last = sets.at(-1);
  if (!planned || slot >= RETIRED_SLOT_BASE || lift.metricType !== 'reps' || sets.length >= planned.sets) return null;
  const base = slotsOf(planned, s).slotAt(sets.length);
  if (removedLast?.recKg !== undefined) {
    return { kg: removedLast.recKg, reps: removedLast.recReps ?? base.reps, msg: null, base: base.kg, loadNamed: true, corrected: false };
  }
  if (!last || zeroTriedSince(lift.engineName, last.timestamp ?? null)) return null;
  return DB.rehearse(() => ask(lift, planned, sets, sets.length - 1, s));
}

type Rec = NonNullable<WorkoutState['liveRec']>;

/** The recommendation waiting on a lift he is not on now, for when he gets to it. */
export function keepRec(recs: readonly Rec[], lift: TodayLift, setIdx: number, n: NextSet | null, sessionStart: number | null): Rec[] {
  const others = recs.filter((r) => r.sessionStart === sessionStart && r.ex !== lift.engineName);
  if (n === null || sessionStart === null) return others;
  return [...others, { sessionStart, exIdx: lift.slot, ex: lift.engineName, setIdx, base: n.base, kg: n.kg, reps: n.reps, msg: n.msg }];
}

/** What was recommended for this very set: after the last one logged, or after one was moved or added here. */
export function recFor(s: Pick<WorkoutState, 'liveRec' | 'nextRecs' | 'sessionStart'>, exIdx: number, ex: string, setIdx: number, base: number): Rec | null {
  const fits = (r: Rec): boolean => r.sessionStart === s.sessionStart && r.ex === ex && r.setIdx === setIdx && r.base === base;
  if (s.liveRec && s.liveRec.exIdx === exIdx && fits(s.liveRec)) return s.liveRec;
  return s.nextRecs?.find(fits) ?? null;
}

/** The engine's notes on the two lifts, learned again from the workout as it now stands. */
function relearnLifts(lifts: readonly TodayLift[], names: readonly string[], s: WorkoutState): void {
  const base = learningAtStart(s.sessionStart);
  if (!base) return; // a workout begun before the notes were kept: they stay as they are
  const asked = lifts.flatMap((lift) => {
    const { planned, sets } = lift;
    if (!planned || lift.isBodyweight || lift.metricType !== 'reps') return [];
    // Asked only when another set of the lift followed; a set added later never was.
    return sets.flatMap((set, i) => (i + 1 < planned.sets && !set.late ? [{ lift, planned, i, ts: set.timestamp ?? 0 }] : []));
  }).sort((a, b) => a.ts - b.ts);
  const learned = DB.rehearse(() => {
    for (const { lift, planned, i, ts } of asked) ask(lift, planned, lift.sets, i, s, ts);
    return readSetLearning();
  }, SET_LEARNING_KEYS.map((k) => [k, JSON.stringify(base[k] ?? null)]));
  const mine = [...names, ...names.map((n) => DP._exerciseBucket(n))];
  for (const k of SET_LEARNING_KEYS) {
    const now = DB.get<Record<string, unknown>>(k) ?? {};
    const next = { ...now };
    for (const e of mine) {
      const v = learned[k]?.[e];
      if (v === undefined) delete next[e];
      else next[e] = v;
    }
    if (JSON.stringify(next) !== JSON.stringify(now)) DB.set(k, next);
  }
}

/** Move set `idx` of `from` to `to`. Returns what the lift on the screen does next: null = as planned. */
export function moveSet(list: readonly PlannedExercise[], from: TodayLift, idx: number, to: TodayLift): NextSet | null {
  const s = useWorkoutStore.getState();
  const set = s.history[from.slot]?.[idx];
  if (!set) return null;
  const left = from.sets.filter((_, i) => i !== idx);
  const at = to.sets.filter((h) => (h.timestamp ?? 0) <= (set.timestamp ?? 0)).length;
  const target = to.planned ? slotsOf(to.planned, s).slotAt(at) : null;

  // What belonged to the other lift stays behind: the load it was offered, its rest, its mark.
  const { recKg: _kg, recReps: _reps, shortRest: _rest, calibration: _cal, ...core } = set;
  const levelSet = !to.isBodyweight && (DP.getState(to.engineName).lastW === 0 || (target !== null && target.kg > 0 && set.kg >= target.kg * 1.5));
  const moved: ExerciseHistoryEntry = {
    ...core,
    kg: to.isBodyweight ? effectiveLoadKg(to.engineName, set.addedKg ?? 0, getCurrentWeightKg()) : set.kg,
    engineName: to.engineName,
    exerciseName: to.name,
    ...(levelSet ? { calibration: true } : {}),
  };
  const history: History = { ...s.history, [from.slot]: left, [to.slot]: [...to.sets.slice(0, at), moved, ...to.sets.slice(at)] };
  // The rest before a set is measured from the one before it on the same lift: that changed for these.
  const rested = (slot: number, i: number): void => {
    const sets = history[slot]!;
    if (slot >= RETIRED_SLOT_BASE || !sets[i]) return;
    const { shortRest: _was, ...entry } = sets[i]!;
    const soon = cameTooSoon({ ...s, history: { ...history, [slot]: sets.slice(0, i) } }, slot, entry);
    history[slot] = sets.map((h, j) => (j === i ? { ...entry, ...(soon ? { shortRest: true as const } : {}) } : h));
  };
  rested(from.slot, idx);
  rested(to.slot, at);
  rested(to.slot, at + 1);
  if (left.length === 0) delete history[from.slot];

  const pr = s.prData;
  const raisedBanner = s.prHit && pr?.exercise === set.exerciseName && pr?.kg === set.kg && !left.some((h) => h.kg === set.kg && h.reps >= set.reps);
  const entry = history[to.slot]![at]!;
  const after: WorkoutState = { ...s, history };
  const lifts = todayLifts(after, list);
  relearnLifts(lifts, [from.engineName, to.engineName], after);

  const next = new Map<number, NextSet | null>([
    [from.slot, nextOn(from, left, after, idx === from.sets.length - 1 ? set : undefined)],
    [to.slot, nextOn(to, history[to.slot]!, after)],
  ]);
  const current = history[s.exIdx]?.length ?? 0;
  useWorkoutStore.setState({
    history,
    ...(s.liveRec && next.has(s.liveRec.exIdx) ? { liveRec: null } : {}),
    nextRecs: [from, to].reduce((recs, l) => keepRec(recs, l, history[l.slot]?.length ?? 0, next.get(l.slot) ?? null, s.sessionStart), s.nextRecs ?? []),
    ...(raisedBanner ? { prHit: false, prData: null } : {}),
    ...recordOf(history, entry),
    // The rest leads to the next lift only when this one is done.
    ...(s.phase === 'rest' && next.has(s.exIdx) ? { pendingAdvance: current > 0 && current >= (list[s.exIdx]?.sets ?? 0) } : {}),
  });
  debugLog.moveLog(s.sessionStart, set.timestamp ?? 0, from.engineName, {
    engineName: to.engineName, name: to.name, setIdx: at + 1, kg: entry.kg, recKg: target?.kg, recReps: target?.reps,
  });
  return next.get(s.exIdx) ?? null;
}

export const moveSetOn = (): boolean => isEnabled('move_set_v1');
