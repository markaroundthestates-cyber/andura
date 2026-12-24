// ══ BUSY TODAY (busy_today_v1) — "Ocupat" holds for the rest of the workout ══════════
// The replacement list drops the lifts he marked busy today and leaves the ones on the same
// station for last. They come back only when nothing else is left.

import { busySince, stationOf } from '../../engine/crowdedStations.js';
import { canonicalLoggedName } from '../../engine/dp/logIdentity.js';
import { EXERCISE_METADATA, getExerciseMetadata } from '../../engine/exerciseLibrary.js';
import { isEnabled } from '../../util/featureFlags.js';
import { useWorkoutStore } from '../stores/workoutStore';
import { movementKeyOf, type SwapPickList, type SwapPickRow } from './substitution';

/** One tower: the shared pulley, or two cable lifts of the same movement (two pulldowns). */
export const sameStation = (a: string, b: string): boolean => stationOf(a) === stationOf(b)
  || (getExerciseMetadata(a)?.equipment_type === 'cable' && getExerciseMetadata(b)?.equipment_type === 'cable'
    && movementKeyOf(a) === movementKeyOf(b));

/**
 * The replacement list without what is busy today. `list` builds it with extra names left
 * out, so a lift taken off makes room for the next best one.
 */
export function freeFirst(list: (without: readonly string[]) => SwapPickList): SwapPickList {
  const start = useWorkoutStore.getState().sessionStart;
  const busy = start !== null && isEnabled('busy_today_v1') ? busySince(start) : [];
  if (busy.length === 0) return list([]);
  const marked = new Set(busy.map((n) => canonicalLoggedName(n)));
  const names = Object.keys(EXERCISE_METADATA);
  const taken = names.filter((n) => marked.has(canonicalLoggedName(n)));
  const near = names.filter((n) => !taken.includes(n) && busy.some((b) => sameStation(n, b)));
  const free = list([...taken, ...near]);
  const last = list(taken);
  const rows: SwapPickRow[] = [...free.rows, ...last.rows.filter((r) => near.includes(r.engineName))];
  if (rows.length === 0) return list([]);
  return { ...last, rows: rows.map((r, i) => ({ ...r, prePick: free.rows.length > 0 ? r.prePick && i < free.rows.length : i === 0 && !r.unsafe })) };
}
