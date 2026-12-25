// ══ SESSION LIMITS — a running session obeys a limit set after it was planned ══
// The session list is kept as it was started (a re-mount must not shuffle the logged
// slots), so a pain report or a refusal made mid-session used to change nothing but the
// load: lower back pain, and the deadlift and the squat were still waiting in the list.
// Applied every time the workout screen takes its list back.

import { canDoExercise, isContraindicated, mayPutIn, resolveSwapPickList } from './substitution';
import { keepLiveSlots } from './liveLeader';
import { plannedSets } from './timeCut';
import { isEnabled } from '../../util/featureFlags.js';
import { useWorkoutStore } from '../stores/workoutStore';
import type { PlannedExercise } from './engineWrappers';

/** The list THIS session has been running (under today's limits), or null: none kept → the plan. */
export function keptSessionList(): readonly PlannedExercise[] | null {
  const { sessionExercises: kept, sessionStart, history } = useWorkoutStore.getState();
  return kept && sessionStart !== null && kept.sessionStart === sessionStart && kept.list.length > 0
    ? keepLiveSlots(kept.list, sessionListUnderLimits(kept.list, history))
    : null;
}

/**
 * The same list with every unfinished slot the user can't do changed: not started → his
 * best same-muscle alternative; started, or nothing safe left → it ends at the sets
 * already logged (the screen skips a slot with no work left). Indices never move. Same reference
 * when nothing changes.
 */
export function sessionListUnderLimits(
  list: readonly PlannedExercise[],
  history: Readonly<Record<number, ReadonlyArray<unknown> | undefined>>,
): readonly PlannedExercise[] {
  let next: PlannedExercise[] | null = null;
  list.forEach((ex, i) => {
    const name = ex.engineName ?? ex.name;
    const logged = history[i]?.length ?? 0;
    if (!name || logged >= ex.sets || canDoExercise(name)) return;
    let repl: PlannedExercise | null = null;
    if (logged === 0) {
      const taken = (next ?? list).map((e) => e.engineName ?? e.name);
      repl = resolveSwapPickList(name, i, taken, [], plannedSets(ex), taken).rows.find((r) => canDoExercise(r.engineName) && mayPutIn(r.engineName))?.exercise ?? null;
    }
    if (repl === null && !isContraindicated(name) && !isEnabled('dp_exclusion_firm_v1')) return;
    next ??= list.slice();
    // A friend in the same session follows his swaps, not the push-up his sore back brought in for a loaded lift.
    const own = repl !== null && ex.targetKg > 0 && !(repl.targetKg > 0);
    next[i] = repl ? { ...repl, ...(own ? { liveOwn: true } : {}) } : { ...ex, sets: logged };
  });
  return next ?? list;
}
