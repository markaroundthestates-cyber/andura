import { useCallback, useRef, useState } from 'react';
import type { NavigateFunction } from 'react-router-dom';
import type { PlannedExercise } from '../../../../lib/engineWrappers';
import { useWorkoutStore, retiredSetsOf } from '../../../../stores/workoutStore';
import type { SwapOrigin } from '../../../../stores/workoutStore.types';
import { gotoPath } from '../../../../lib/navigation';
import {
  canDoExercise,
  dedupQueueAfterSwap,
  manualSwapRows,
  missingPick,
  resolveSwapPickList,
  withAliases,
  type SwapPickRow,
} from '../../../../lib/substitution';
import { easierFirst } from '../../../../lib/easierRows';
import { freeFirst, sameStation } from '../../../../lib/busyToday';
import { excludeExercise } from '../../../../lib/excludeExercise';
import { toast } from '../../../../lib/toast';
import { debugLog } from '../../../../lib/debugLog';
import {
  incrementRefusal,
  getRefusalCounter,
  resetRefusalCounter,
  undoRefusal,
  restoreRefusal,
  REFUSAL_COUNTER_THRESHOLD,
} from '../../../../../engine/schedule/scheduleAdapter.js';
import { waitsFor } from '../../../../../engine/schedule/sessionSafety.js';
import { EXERCISE_METADATA, getExerciseMetadata } from '../../../../../engine/exerciseLibrary.js';
import { getEquipmentType } from '../../../../../config/weights.js';
import { moveSlot, slotName } from '../../../../lib/liveOrder';
import { keepLiveSlots } from '../../../../lib/liveLeader';
import { plannedSets } from '../../../../lib/timeCut';
import { musclesForExercise } from '../../../../../engine/muscleMap.js';
import { isEnabled } from '../../../../../util/featureFlags.js';
import { noteBusy, withdrawBusy } from '../../../../../engine/crowdedStations.js';
import { t } from '../../../../../i18n/index.js';

// ── Busy-defer muscle-safety helper (founder 2026-06-12) ─────────────────────
// The defer placement must not land the busy lift right behind an exercise that
// PRE-FATIGUED its prime movers / synergists (a chest press dropped just after
// intense triceps or front-delt work hits a pre-tired engine — founder: "sa nu
// mute piept dupa ce am lucrat triceps intensiv sau din astea").
//
// SYNERGIST-CONFLICT definition (deterministic muscle-overlap, both sides read
// via musclesForExercise = curated heads OR library-metadata-derived heads,
// primary + secondary/synergist):
//   - The busy lift's "engine" = its prime movers UNION its synergists
//     (primary ∪ secondary). For a compound that secondary set is the synergist
//     chain (chest press → front-delt + triceps; row/pulldown → biceps;
//     squat/leg-press → the quads/glutes/hams it leans on).
//   - A preceding exercise CONFLICTS when ANY muscle it trains (its primary ∪
//     secondary) intersects the busy lift's engine set. So a triceps pushdown or
//     overhead-triceps before a chest press conflicts (shared triceps heads); a
//     biceps curl before a row/pulldown conflicts (shared biceps); a leg
//     extension before a leg press conflicts (shared quad). A light isolation
//     behind an isolation of an UNRELATED muscle has no overlap → no conflict.
//   - Unknown muscles on either side (musclesForExercise → null) → NOT a
//     conflict (we never block on missing data — "ghidam, nu blocam").
/** All recovery heads (prime movers + synergists) a lift loads, as a Set. */
function muscleSetFor(name: string | undefined): Set<string> {
  const m = name ? musclesForExercise(name) : null;
  if (!m) return new Set();
  return new Set([...(m.primary ?? []), ...(m.secondary ?? [])]);
}

/** Two exercises on the same cable tower: same muscle, both on the pulley stack (founder
 *  2026-12-22: the pushdown is busy, so the overhead extension is too). Pulldown and row
 *  share a stack type but are two machines, so they never match. */
function sameCableStation(a: string, b: string): boolean {
  const ma = getExerciseMetadata(a), mb = getExerciseMetadata(b);
  return a !== b && ma?.equipment_type === 'cable' && mb?.equipment_type === 'cable'
    && ma.muscle_target_primary === mb.muscle_target_primary
    && getEquipmentType(a) === 'matrix_cable' && getEquipmentType(b) === 'matrix_cable';
}

/** True when `predecessor` pre-fatigues any prime mover / synergist of `busy`
 *  (their loaded-muscle sets intersect). Empty set on either side → false. */
function preFatigues(busyEngine: Set<string>, predecessorName: string | undefined): boolean {
  if (busyEngine.size === 0) return false;
  const pred = muscleSetFor(predecessorName);
  for (const h of pred) if (busyEngine.has(h)) return true;
  return false;
}

export interface UseWorkoutSwapArgs {
  exercises: readonly PlannedExercise[] | null;
  safeExIdx: number;
  currentExercise: PlannedExercise;
  refusalTriedByEx: Record<number, readonly string[]>;
  markRefusalTried: (exIdx: number, name: string) => void;
  swapExercise: (exIdx: number, ex: { id: string; name: string; engineName?: string }, resume?: boolean, origin?: SwapOrigin) => void;
  dropExercise: (exIdx: number, identity: { id: string; name: string; engineName?: string }) => void;
  // Founder Busy/Missing redesign 2026-06-12 — reorder the index-keyed store maps
  // when the screen moves the busy exercise to a later slot (defer).
  deferExercise: (fromIdx: number, toIdx: number, identity?: { name: string; engineName?: string }) => void;
  setExercises: React.Dispatch<React.SetStateAction<readonly PlannedExercise[] | null>>;
  /** Current set ordinal for the current exercise (history[safeExIdx].length).
   *  Drives the mid-exercise-busy fallback decision (see handleOcupat). */
  currentSetIdx: number;
  bumpActivity: () => void;
  advanceOrFinish: () => void;
  navigate: NavigateFunction;
  /** "Ocupat" deferred this machine (live session: the friends follow it). `after` = the
   *  exercise it now sits right behind (live_order_sync_v1: the friends land it there too). */
  onBusyDeferred?: (engineName: string, extra?: { after?: string | undefined; of?: string | undefined }) => void;
}

export interface SwapPickSheetState {
  open: boolean;
  rows: readonly SwapPickRow[];
  muscleGroup: string;
  originalName: string;
  /**
   * §C6 audit fix — WHY the pick-list was opened. 'refusal' = taste decision
   * ("Nu vreau") → the pick increments the refusal counter (soft ~10-day compose
   * demote). 'busy' = equipment-busy fallback ("Ocupat" with nothing to defer
   * behind / mid-exercise) → a HARD blocker, NOT a taste refusal, so the pick
   * must NOT touch the refusal counter. Threaded so handlePickRow can gate it.
   */
  reason: 'busy' | 'refusal';
}

export interface UseWorkoutSwap {
  pickSheet: SwapPickSheetState;
  /** Founder Busy/Missing redesign 2026-06-12 — true while the "Aparat lipsa"
   *  anti-misclick confirm step is showing for the current exercise. */
  missingConfirmOpen: boolean;
  handleOcupat: () => void;
  /** Live session: a friend marked the current machine busy → defer it here too
   *  (only when not started and something follows; no pick-list). */
  deferCurrentForPartner: (who: string) => boolean;
  handleNuVreau: () => void;
  /** The replacement list with the easier lifts first; never counted as a refusal. */
  handleEasier: () => void;
  handlePickRow: (row: SwapPickRow) => void;
  handleDropExercise: () => void;
  handleClosePick: () => void;
  /** Open the missing-equipment confirm step (replaces the old picker sheet). */
  handleOpenMissingConfirm: () => void;
  /** Dismiss the confirm step without remembering anything. */
  handleCancelMissing: () => void;
  /** Confirm: remember this exercise's equipment as missing + auto-replace NOW. */
  handleConfirmMissing: () => void;
  /** Founder Pendulum-Squat 2026-06-28 (b1) — the 3-refusal "Nu-ti mai recomand X
   *  deloc?" prompt. `permanentPrompt.open` shows the confirm; `engineName` is the
   *  EN canonical to hard-exclude on YES; `displayName` is the RO copy fill. Gated
   *  behind dp_refusal_permanent_prompt_v1 (flag OFF → never opens). */
  permanentPrompt: { open: boolean; engineName: string; displayName: string };
  /** The exercise this slot was swapped away from via the pick-list — offered back
   *  ("Inapoi la X") while no set is logged on the substitute; null otherwise. */
  backToOriginal: PlannedExercise | null;
  /** Put the original back in this slot (and take back the refusal it cost). */
  handleBackToOriginal: () => void;
  /** YES → hard-exclude (addMissingEquipmentExercise) + reset the counter. */
  handleConfirmPermanent: () => void;
  /** NO → reset the counter only (don't nag every swap; soft demote still applies). */
  handleCancelPermanent: () => void;
}

const CLOSED_PICK: SwapPickSheetState = {
  open: false,
  rows: [],
  muscleGroup: '',
  originalName: '',
  reason: 'refusal',
};

// Founder Busy/Missing redesign 2026-06-12 — the three in-session action buttons
// now have THREE DISTINCT behaviors (they used to mostly do the same thing):
//
//   - "Ocupat" (busy) = DEFER IN-SESSION. The machine is busy right now, so the
//     exercise MOVES to a sensible LATER slot in TODAY's session (it may free up)
//     and the next pending exercise becomes current IMMEDIATELY — NO sheet, NO
//     swap. Ordering only; DP/logs/engine identity untouched. Falls back to the
//     swap pick-list ONLY when there's nothing pending behind it (deferring the
//     last exercise is meaningless) OR when the user is mid-exercise (>=1 set
//     logged — v1 keeps that the existing swap behaviour, see handleOcupat).
//   - "Nu vreau" = the existing manual pick-list (resolveSwapPickList), UNCHANGED.
//   - "Aparat lipsa" (missing) = CONFIRM (anti-misclick) → remember THIS exercise's
//     equipment as missing (per-UID equipment-memory) → AUTO-REPLACE now with the
//     engine's best same-muscle alternative (the SAME row-0 ranking the pick-list
//     uses) excluding same-missing-equipment picks. NO list mid-workout; future
//     sessions exclude it (engine pipeline, dp_equipment_memory_v1); the Account
//     "Echipament lipsa" list is the only place to undo it.
export function useWorkoutSwap(args: UseWorkoutSwapArgs): UseWorkoutSwap {
  const {
    exercises,
    safeExIdx,
    currentExercise,
    refusalTriedByEx,
    markRefusalTried,
    swapExercise,
    dropExercise,
    deferExercise,
    setExercises,
    currentSetIdx,
    bumpActivity,
    advanceOrFinish,
    navigate,
    onBusyDeferred,
  } = args;

  // Founder Busy/Missing redesign 2026-06-12 — "Aparat lipsa" anti-misclick confirm.
  const [missingConfirmOpen, setMissingConfirmOpen] = useState(false);
  // Founder Pendulum-Squat 2026-06-28 (b1) — the 3-refusal "permanent?" prompt.
  // Captures the engineName (engine identity → hard-exclude) + its RO displayName
  // (the {X} copy fill) at trigger time; both empty while closed.
  const [permanentPrompt, setPermanentPrompt] = useState<{
    open: boolean;
    engineName: string;
    displayName: string;
  }>({ open: false, engineName: '', displayName: '' });
  // Founder redesign — manual swap pick-list sheet state ("Nu vreau" + busy fallback).
  const [pickSheet, setPickSheet] = useState<SwapPickSheetState>(CLOSED_PICK);
  // Founder 2026-11-02 ("cumsa sa am optiunea sa ma duc inapoi la exercitiu"): every
  // pick-list substitute remembers the exercise the slot STARTED as (a chain A → B → C
  // still leads back to A) and whether leaving A counted as a refusal. Keyed by the
  // substitute's id, which is unique per slot, so a later defer / reorder can't misalign it.
  // Kept with the session: the way back is still there after the app is killed.
  const origin = useWorkoutStore((s) => (s.swapOrigins?.sessionStart === s.sessionStart ? s.swapOrigins?.byId[currentExercise.id] : undefined));
  // The open list came from "Ocupat", so its mark goes if he takes the press back.
  const busyPick = useRef<boolean>(false);

  // Names already present in / pending elsewhere in the session — never offered
  // as a swap (no duplicate-in-session). Built fresh per open.
  // What the slot was planned with: "Plec in cateva minute" may have cut it since.
  // The sets already done stay on the lift they were done on: a replacement takes the rest.
  const doneHere = isEnabled('swap_remaining_sets_v1') ? currentSetIdx : 0;
  const slotSets = Math.max(1, plannedSets(currentExercise) - doneHere);
  const leftOf = useCallback((prev: readonly PlannedExercise[]): readonly PlannedExercise[] => (doneHere === 0 ? prev : prev.map((e, i) => (i !== safeExIdx ? e : {
    ...e,
    sets: e.sets - doneHere,
    ...(e.timeCutFrom !== undefined ? { timeCutFrom: e.timeCutFrom - doneHere } : {}),
  }))), [doneHere, safeExIdx]);
  const otherSessionNames = useCallback((): string[] => {
    const planned = (exercises ?? [])
      .filter((_, i) => i !== safeExIdx)
      .map((ex) => ex.engineName ?? ex.name)
      .filter((n): n is string => typeof n === 'string' && n.length > 0);
    // Done today and no longer in the list: left for another lift halfway.
    const done = isEnabled('swap_alias_known_v1') ? Object.values(useWorkoutStore.getState().history).flat().flatMap((h) => (h.engineName ? [h.engineName] : [])) : [];
    return withAliases([...planned, ...done.filter((n) => n !== currentExercise.engineName)]);
  }, [exercises, safeExIdx, currentExercise.engineName]);

  // The day's lifts in order: a replacement that would make it unsafe goes last.
  const dayNames = useCallback((): string[] => (exercises ?? []).map((ex) => ex.engineName ?? ex.name), [exercises]);

  // Open the manual pick-list for the CURRENT exercise. `triedNames` (the per-
  // slot refusal-tried set) drives the engine's diversify-modality ranking. Empty
  // rows → still open the sheet (it shows the honest "no other exercise" copy +
  // the drop row), so the user is never stranded. No-engineName fixture → legacy
  // navigate fallback so the user is never stranded.
  const openPickList = useCallback(
    (fallbackPath: 'equipment-swap' | 'ceva-nu-merge', easier = false): void => {
      bumpActivity();
      const engineName = currentExercise.engineName;
      if (typeof engineName !== 'string' || engineName.length === 0) {
        navigate(gotoPath(fallbackPath));
        return;
      }
      const excludeNames = otherSessionNames();
      const triedNames = [...(refusalTriedByEx[safeExIdx] ?? [])];
      const { rows: all, muscleGroup, originalName } = freeFirst((without) => {
        const left = [...excludeNames, ...without];
        // Keep THIS slot's prescribed set count — a swap must not re-decide volume.
        const found = resolveSwapPickList(engineName, safeExIdx, left, triedNames, slotSets, dayNames());
        // The lifts only he can choose stay under the coach's own.
        return { ...found, rows: [
          ...(easier ? easierFirst(found.rows, engineName, safeExIdx, [...left, ...triedNames], slotSets) : found.rows),
          ...manualSwapRows(engineName, safeExIdx, [...left, ...triedNames], slotSets),
        ] };
      });
      // §C6 audit fix — the busy fallback ('equipment-swap') is a HARD blocker,
      // not a taste refusal; only the 'Nu vreau' path ('ceva-nu-merge') counts as
      // a refusal. handlePickRow reads this to gate incrementRefusal.
      const reason: 'busy' | 'refusal' =
        fallbackPath === 'equipment-swap' ? 'busy' : 'refusal';
      setPickSheet({ open: true, rows: all, muscleGroup, originalName, reason });
    },
    [bumpActivity, currentExercise.engineName, slotSets, otherSessionNames, dayNames, refusalTriedByEx, safeExIdx, navigate],
  );

  // Founder Busy/Missing redesign 2026-06-12 — "Ocupat" = DEFER in-session.
  //
  // PLACEMENT RULE (deterministic, reads well on the gym floor): pick the
  // EARLIEST following slot whose landing is BOTH
  //   (a) after an exercise on DIFFERENT equipment than the busy machine (keep
  //       the "machine frees up" intent — the user is sent to another station),
  //       AND
  //   (b) MUSCLE-SAFE — the busy lift does NOT land immediately after an exercise
  //       that pre-fatigued its prime movers / synergists (preFatigues() above:
  //       e.g. a chest press must not drop right behind a triceps / front-delt
  //       exercise; a row/pulldown not right behind a biceps curl; a squat/leg-
  //       press not right behind an isolation of the quads/glutes it relies on).
  // Earliest slot satisfying both = minimum sensible defer.
  //
  // FALLBACK PRECEDENCE when no slot satisfies BOTH (never block — always land
  // forward, "ghidam, nu blocam"):
  //   1. EARLIEST muscle-SAFE landing (even if same equipment) — a pre-fatigued
  //      compound is worse than the same machine maybe-still-busy.
  //   2. else EARLIEST different-equipment landing (muscle conflict unavoidable,
  //      at least honour the station change).
  //   3. else just behind the NEXT slot (minimum meaningful move).
  // The advance loop (nextActiveIdx) already skips any dropped/completed slot the
  // deferred exercise lands behind, so the placement stays robust regardless.
  //
  // FALLBACK to the existing swap pick-list (current behaviour) when:
  //   - there is NOTHING after the busy exercise (deferring the last exercise is
  //     meaningless — it would just stay current), OR
  //   - the user is MID-EXERCISE (>=1 set already logged this slot): v1 keeps the
  //     established mid-set swap path rather than moving a half-done exercise's
  //     remaining sets around (an honest scope choice — DOCUMENTED in the report).
  // Defers the current, not-started exercise behind the best later slot; false when
  // there is nothing to defer (no list / mid-exercise / last slot) — the caller decides.
  const deferredAfter = useRef<string | undefined>(undefined);
  const deferredMates = useRef<PlannedExercise[]>([]);
  const deferCurrent = useCallback((message: string): boolean => {
    const list = exercises;
    deferredAfter.current = undefined;
    deferredMates.current = [];
    // No engineName fixture / no list → legacy pick-list (never strand the user).
    if (
      list === null ||
      typeof currentExercise.engineName !== 'string' ||
      currentExercise.engineName.length === 0
    ) {
      return false;
    }
    // Mid-exercise busy → existing swap behaviour (v1 scope).
    if (currentSetIdx >= 1) {
      return false;
    }
    const busyType = getExerciseMetadata(currentExercise.engineName)?.equipment_type;
    // The busy lift's prime movers + synergists (engine set) — what a predecessor
    // must NOT have just pre-fatigued. Empty when muscles are unknown → the
    // muscle-safe predicate is vacuously true (we never block on missing data).
    const busyEngine = muscleSetFor(currentExercise.engineName ?? undefined);
    // Slots strictly AFTER the current one that still have work: behind a finished or
    // skipped one the exercise would come straight back.
    const { history, droppedExercises } = useWorkoutStore.getState();
    // The ones waiting on the same busy station are no landing: they move along with it.
    const following: number[] = [];
    const mates: number[] = [];
    for (let i = safeExIdx + 1; i < list.length; i++) {
      const ex = list[i];
      if (!ex || droppedExercises[i] || (history[i]?.length ?? 0) >= ex.sets) continue;
      if ((history[i]?.length ?? 0) === 0 && sameCableStation(currentExercise.engineName, ex.engineName ?? ex.name)) mates.push(i);
      else following.push(i);
    }
    // Nor is what must not stand before a busy bar squat or bar bench: it waits behind it, while
    // another lift is left to go first. Not with a friend in the session: two who tap "Ocupat" on the
    // same lift would end up in two orders.
    const busyLift = currentExercise.engineName;
    const tiring = isEnabled('dp_session_back_load_v1') && useWorkoutStore.getState().liveSession === null
      ? following.filter((i) => (history[i]?.length ?? 0) === 0 && waitsFor(list[i]!.engineName ?? list[i]!.name, busyLift)) : [];
    const inOrder = tiring.length > 0 && tiring.length < following.length;
    if (inOrder) {
      mates.push(...tiring);
      following.splice(0, following.length, ...following.filter((i) => !tiring.includes(i)));
    }
    // Nothing to defer behind → swap pick-list (deferring is meaningless).
    if (following.length === 0) {
      return false;
    }
    // For a candidate landing slot `i`, the busy lift lands immediately AFTER the
    // exercise currently at `i` (the forward rotation shifts it to i-1). So both
    // predicates are evaluated on THAT predecessor (list[i]).
    const equipDifferent = (i: number): boolean => {
      const t2 = getExerciseMetadata(list[i]!.engineName ?? list[i]!.name)?.equipment_type;
      return typeof t2 === 'string' && t2 !== busyType;
    };
    const muscleSafe = (i: number): boolean =>
      !preFatigues(busyEngine, list[i]!.engineName ?? list[i]!.name);

    // Earliest slot that is BOTH different-equipment AND muscle-safe (best);
    // else earliest muscle-safe (fallback 1); else earliest different-equipment
    // (fallback 2); else the next slot (fallback 3 — minimum defer). Single
    // earliest-first pass records all three candidates at once.
    let anchorBoth = -1;
    let anchorSafe = -1;
    let anchorEquip = -1;
    for (const i of following) {
      const diff = equipDifferent(i);
      const safe = muscleSafe(i);
      if (diff && safe && anchorBoth === -1) anchorBoth = i;
      if (safe && anchorSafe === -1) anchorSafe = i;
      if (diff && anchorEquip === -1) anchorEquip = i;
      if (anchorBoth !== -1) break; // best found at the earliest index — done
    }
    const anchor =
      anchorBoth !== -1 ? anchorBoth
      : anchorSafe !== -1 ? anchorSafe
      : anchorEquip !== -1 ? anchorEquip
      : following[0]!;
    // After the forward rotation [safeExIdx..anchor], the busy exercise sits at
    // `anchor` (its old neighbours having shifted down by one). Reorder the local
    // list to match, then remap the store's index-keyed maps the same way.
    deferredAfter.current = slotName(list[anchor]!);
    // The mates before the landing follow it, in their order: each earlier move has
    // shifted the later ones down by one, and each lands right behind the previous.
    const moving = [safeExIdx, ...mates.filter((i) => i < anchor)];
    deferredMates.current = moving.slice(1).map((i) => list[i]!);
    setExercises((prev) => (prev === null ? prev : moving.reduce((l, i, k) => moveSlot(l, i - k, anchor), prev as PlannedExercise[])));
    moving.forEach((i, k) => {
      const ex = list[i]!;
      // Only what waits for the machine is on the "machine busy" strip.
      if (k > 0 && inOrder) deferExercise(i - k, anchor);
      else deferExercise(i - k, anchor, { name: ex.name, ...(ex.engineName ? { engineName: ex.engineName } : {}) });
    });
    // D107 — record the defer as a (recoverable) skip-style event; no-op when the
    // collect gate is OFF, never throws. The exercise is NOT dropped — it returns.
    debugLog.event(
      'skip',
      { from: currentExercise.name },
      undefined,
      undefined,
      currentExercise.engineName ?? undefined,
    );
    toast.show({
      message: deferredMates.current.length > 0
        ? t(inOrder ? 'workout.swap.deferredOrder' : 'workout.swap.deferredStation', { name: currentExercise.name, others: deferredMates.current.map((e) => e.name).join(', ') })
        : message,
      variant: 'info',
    });
    return true;
  }, [
    exercises,
    currentExercise.engineName,
    currentExercise.name,
    currentSetIdx,
    safeExIdx,
    setExercises,
    deferExercise,
  ]);

  const handleOcupat = useCallback((): void => {
    bumpActivity();
    if (currentExercise.engineName) noteBusy(currentExercise.engineName);
    if (!deferCurrent(t('workout.swap.deferred', { name: currentExercise.name }))) {
      busyPick.current = true;
      openPickList('equipment-swap');
      return;
    }
    // A friend in the session gets one mark per moved exercise, each behind the one before.
    let after = deferredAfter.current;
    for (const ex of [currentExercise, ...deferredMates.current]) {
      if (!ex.engineName) continue;
      onBusyDeferred?.(ex.engineName, { after, of: ex.liveOf });
      after = slotName(ex);
    }
  }, [bumpActivity, deferCurrent, currentExercise, openPickList, onBusyDeferred]);

  // Live session (founder 2026-11-22): a friend marked this machine busy → the same move.
  const deferCurrentForPartner = useCallback(
    (who: string): boolean => deferCurrent(t('live.busyFollowed', { who, name: currentExercise.name })),
    [deferCurrent, currentExercise.name],
  );

  const handleNuVreau = useCallback((): void => {
    busyPick.current = false;
    openPickList('ceva-nu-merge');
  }, [openPickList]);

  // 0 reps on the lightest load (dp_zero_reps_v1): the same list, easier lifts first. Not a
  // refusal: the lift itself stays in his plans.
  const handleEasier = useCallback((): void => {
    busyPick.current = false;
    openPickList('equipment-swap', true);
  }, [openPickList]);

  const handleClosePick = useCallback((): void => {
    if (busyPick.current && currentExercise.engineName) withdrawBusy(currentExercise.engineName);
    busyPick.current = false;
    setPickSheet(CLOSED_PICK);
  }, [currentExercise.engineName]);

  // Apply the user's manual pick — swap the current exercise in-place (real DP
  // prescription, restart at set 1) + record the original + the chosen
  // alternative in the per-slot tried-set so a SUBSEQUENT pick-list skips both
  // (the diversify-modality ranking reads this). Increment the refusal counter
  // (threshold "permanent?" flow) on the original, as the old refusal path did.
  const handlePickRow = useCallback(
    (row: SwapPickRow): void => {
      bumpActivity();
      const engineName = currentExercise.engineName;
      // Founder Pendulum-Squat 2026-06-28 (b1) — does THIS pick cross the 3-refusal
      // threshold? Decided here (refusal branch only) and surfaced AFTER the swap
      // completes so the prompt overlays the freshly-swapped slot, not the old one.
      let crossThreshold = false;
      if (typeof engineName === 'string' && engineName.length > 0) {
        // §C6 audit fix — only a TASTE refusal ('Nu vreau') increments the refusal
        // counter (the {n,ts} getRefusalPenalties turns into a ~10-day soft compose
        // demote). A busy-equipment swap is a HARD blocker, not "I dislike this" —
        // it must NOT demote the exercise. markRefusalTried still runs both ways:
        // it only feeds the per-slot diversify-modality ranking + no-re-offer set,
        // never the penalty.
        if (pickSheet.reason === 'refusal') {
          incrementRefusal(engineName);
          // (b1) After the THIRD refusal of the same exercise, offer the permanent
          // exclude. Gated behind dp_refusal_permanent_prompt_v1 (OFF → byte-identical
          // to today: increment + soft demote only). A busy swap never reaches here
          // (reason !== 'refusal'), so it can never trigger this prompt (§C6 invariant).
          crossThreshold =
            isEnabled('dp_refusal_permanent_prompt_v1') &&
            (getRefusalCounter()[engineName] ?? 0) >= REFUSAL_COUNTER_THRESHOLD;
        }
        markRefusalTried(safeExIdx, engineName);
      }
      const swapped = row.exercise;
      const busy = busyPick.current;
      busyPick.current = false;
      // What he gave up in this slot does not come back in a later one.
      const gone = withAliases([...(refusalTriedByEx[safeExIdx] ?? []), ...(engineName ? [engineName] : [])]);
      setExercises((prev) => {
        if (prev === null) return prev;
        const next = prev.slice();
        next[safeExIdx] = swapped;
        // F4 — re-dedup the REMAINING queue against the swap target so a pending
        // same-movement slot (e.g. Cable Lateral Raise queued after swapping in DB
        // Lateral Raise) is substituted now, not left for the user to swap again.
        return keepLiveSlots(leftOf(prev), dedupQueueAfterSwap(next, safeExIdx, swapped.engineName ?? swapped.name, gone));
      });
      swapExercise(safeExIdx, {
        id: swapped.id,
        name: swapped.name,
        ...(swapped.engineName !== undefined ? { engineName: swapped.engineName } : {}),
      }, false, origin ?? { original: currentExercise, refused: pickSheet.reason === 'refusal', busy });
      // D107 phase 1 — permanent interaction-log: the manual swap the user made
      // (from original → chosen alternative). No-op when flag OFF; never throws.
      debugLog.event(
        'swap',
        { from: pickSheet.originalName || engineName, to: swapped.name },
        undefined,
        undefined,
        currentExercise.engineName ?? undefined,
      );
      // Record the surfaced alternative so the NEXT pick-list at this slot skips
      // it (no re-offer) and reads it as an already-tried modality.
      markRefusalTried(safeExIdx, row.engineName);
      setPickSheet(CLOSED_PICK);
      toast.show({
        message: t('workout.swap.swappedPick', {
          original: pickSheet.originalName || row.engineName,
          alt: row.displayName,
        }),
        variant: 'success',
      });
      // (b1) The third refusal of this exercise — offer the permanent exclude. Opened
      // AFTER the pick sheet closes so it overlays cleanly. engineName drives the
      // hard-exclude (engine identity); originalName is the RO copy fill ({X}).
      if (crossThreshold && typeof engineName === 'string' && engineName.length > 0) {
        setPermanentPrompt({
          open: true,
          engineName,
          displayName: pickSheet.originalName || row.displayName || engineName,
        });
      }
    },
    [bumpActivity, currentExercise, markRefusalTried, refusalTriedByEx, safeExIdx, setExercises, swapExercise, leftOf, origin, pickSheet.originalName, pickSheet.reason],
  );

  // An exercise excluded since it was swapped away is no longer offered back.
  // A busy machine may free up after a set on the replacement: the way back stays open.
  const canGoBack = currentSetIdx === 0 || (origin?.busy === true && isEnabled('swap_remaining_sets_v1'));
  const backToOriginal = origin && canGoBack
    && (!isEnabled('dp_exclusion_firm_v1') || canDoExercise(origin.original.engineName ?? origin.original.name))
    ? origin.original : null;
  const handleBackToOriginal = useCallback((): void => {
    if (!origin || !canGoBack) return;
    bumpActivity();
    const original = origin.original;
    if (origin.refused && typeof original.engineName === 'string') undoRefusal(original.engineName);
    // After a set elsewhere the machine really was busy.
    if (origin.busy && original.engineName && currentSetIdx === 0) withdrawBusy(original.engineName);
    // The sets done on it before the swap, plus the ones still left on the replacement.
    const doneThere = isEnabled('swap_remaining_sets_v1') ? retiredSetsOf(useWorkoutStore.getState().history, original.engineName) : 0;
    setExercises((prev) => {
      if (prev === null) return prev;
      const next = prev.slice();
      const cur = prev[safeExIdx]!;
      const { timeCutFrom: _t, ...plain } = original;
      next[safeExIdx] = { ...plain, sets: doneThere + plannedSets(cur) - currentSetIdx };
      const was = prev.slice();
      was[safeExIdx] = {
        ...cur,
        sets: doneThere + cur.sets - currentSetIdx,
        ...(cur.timeCutFrom !== undefined ? { timeCutFrom: doneThere + cur.timeCutFrom - currentSetIdx } : {}),
      };
      return keepLiveSlots(was, next);
    });
    swapExercise(safeExIdx, {
      id: original.id,
      name: original.name,
      ...(original.engineName !== undefined ? { engineName: original.engineName } : {}),
    }, true);
    toast.show({ message: t('workout.swap.backToOriginalToast', { name: original.name }), variant: 'success' });
  }, [origin, canGoBack, currentSetIdx, bumpActivity, setExercises, swapExercise, safeExIdx]);

  // Drop the WHOLE exercise from today's session (pick-list "I don't want to do
  // this"). Index-stable store drop (marks the slot dropped + clears its partial
  // history; never splices the array) + advance past it. The dropped exercise
  // stays recoverable via the skipped-exercises strip (restoreExercise).
  const handleDropExercise = useCallback((): void => {
    bumpActivity();
    const identity = {
      id: currentExercise.id,
      name: pickSheet.originalName || currentExercise.name,
      ...(currentExercise.engineName !== undefined ? { engineName: currentExercise.engineName } : {}),
    };
    // D107 — dropping the whole exercise is a skip. No-op when collect gate OFF.
    debugLog.event(
      'skip',
      { from: identity.name },
      undefined,
      undefined,
      currentExercise.engineName ?? undefined,
    );
    dropExercise(safeExIdx, identity);
    setPickSheet(CLOSED_PICK);
    toast.show({
      message: t('workout.swap.dropped', { name: identity.name }),
      variant: 'info',
    });
    advanceOrFinish();
  }, [bumpActivity, currentExercise, pickSheet.originalName, dropExercise, safeExIdx, advanceOrFinish]);

  // Founder Busy/Missing redesign 2026-06-12 — "Aparat lipsa" anti-misclick step.
  // The old in-session 10-item picker sheet is REPLACED by: a small CONFIRM (so a
  // stray tap mid-set is harmless), then on confirm we (a) PERSIST this exercise as
  // equipment-missing (per-UID memory, name-keyed), (b) AUTO-REPLACE it NOW with the
  // engine's best same-muscle alternative, excluding same-missing-equipment picks.
  const handleOpenMissingConfirm = useCallback((): void => {
    bumpActivity();
    setMissingConfirmOpen(true);
  }, [bumpActivity]);

  const handleCancelMissing = useCallback((): void => {
    setMissingConfirmOpen(false);
  }, []);

  // Confirm the missing-equipment action: remember + auto-replace.
  const handleConfirmMissing = useCallback((): void => {
    setMissingConfirmOpen(false);
    bumpActivity();
    const engineName = currentExercise.engineName;
    if (typeof engineName !== 'string' || engineName.length === 0) return;

    // (a) PERSIST the absence — the SPECIFIC exercise the user lacks the machine
    // for. Future composition hard-excludes it (engine pipeline, name-keyed); the
    // Account "Echipament lipsa" list is the single place to undo it.
    // "Anuleaza" takes back the exclusion; today's swap below stays.
    excludeExercise(engineName, currentExercise.name, 'workout');

    // (b) AUTO-REPLACE NOW using the SAME row-0 ranking the pick-list surfaces
    // (resolveSwapPickList → prePick row), excluding alternatives that hit the
    // SAME missing equipment (same coarse equipment_type as the now-missing
    // exercise — the finest identity the library carries). The whole session is
    // excluded (no duplicate-in-session). If the same-equipment filter empties the
    // list, fall back to the best available row (better a swap than a stranded slot).
    // Never a lift he is not ready for: nobody showed him a list (missingPick).
    const excludeNames = otherSessionNames();
    const triedNames = [...(refusalTriedByEx[safeExIdx] ?? [])];
    let originalName = '';
    const chosen = missingPick(engineName, (gone) => {
      const found = freeFirst((without) =>
        resolveSwapPickList(engineName, safeExIdx, [...excludeNames, ...without, ...gone], triedNames, slotSets, dayNames()));
      originalName = found.originalName;
      // One that makes the day unsafe is his own pick only.
      return found.rows.filter((r) => !r.unsafe);
    });

    if (!chosen) {
      // No same-muscle alternative at all (honest) — keep the exercise; the user can
      // still skip it from the ⋯ menu. The absence is remembered for next time.
      toast.show({
        message: t('workout.swap.missingNoAlt', { name: originalName || currentExercise.name }),
        variant: 'info',
      });
      return;
    }

    const swapped = chosen.exercise;
    setExercises((prev) => {
      if (prev === null) return prev;
      const next = prev.slice();
      next[safeExIdx] = swapped;
      // F4 — same post-swap queue dedup as the manual pick path; what is missing does not come back there.
      const gone = isEnabled('dp_lift_access_v1') ? Object.keys(EXERCISE_METADATA).filter((n) => sameStation(n, engineName)) : [];
      return keepLiveSlots(leftOf(prev), dedupQueueAfterSwap(next, safeExIdx, swapped.engineName ?? swapped.name, gone));
    });
    swapExercise(safeExIdx, {
      id: swapped.id,
      name: swapped.name,
      ...(swapped.engineName !== undefined ? { engineName: swapped.engineName } : {}),
    });
    // D107 — equipment-missing swap. No-op when collect gate OFF; never throws.
    debugLog.event(
      'swap',
      { from: originalName || engineName, to: swapped.name },
      undefined,
      undefined,
      engineName,
    );
    toast.show({
      message: t('workout.swap.swappedMissing', {
        original: originalName || currentExercise.name,
        alt: chosen.displayName,
      }),
      variant: 'success',
    });
  }, [
    bumpActivity,
    currentExercise.engineName,
    currentExercise.name,
    slotSets,
    leftOf,
    safeExIdx,
    swapExercise,
    otherSessionNames,
    dayNames,
    refusalTriedByEx,
    setExercises,
  ]);

  // Founder Pendulum-Squat 2026-06-28 (b1) — the 3-refusal "permanent?" prompt.
  // YES = PROMOTE the taste refusal to the HARD equipment-missing exclusion (the
  // ONLY automatic-looking path that does so is still an EXPLICIT user YES — never
  // silent, §C6) + reset the counter so it starts clean. The exercise was ALREADY
  // swapped out of today's session by the pick that triggered this; remembering it
  // just stops future composition from re-surfacing it (reversible in Account ›
  // Echipament lipsa).
  const handleConfirmPermanent = useCallback((): void => {
    const { engineName, displayName } = permanentPrompt;
    setPermanentPrompt({ open: false, engineName: '', displayName: '' });
    if (!engineName) return;
    const refusals = resetRefusalCounter(engineName);
    excludeExercise(engineName, displayName, 'workout', () => restoreRefusal(engineName, refusals));
  }, [permanentPrompt]);

  // NO = keep recommending it (the user just didn't want it TODAY) — reset the
  // counter so the prompt doesn't nag on every subsequent swap; the reversible
  // soft compose-demote (getRefusalPenalties, ~10-day decay) still applies.
  const handleCancelPermanent = useCallback((): void => {
    setPermanentPrompt((prev) => {
      if (prev.engineName) resetRefusalCounter(prev.engineName);
      return { open: false, engineName: '', displayName: '' };
    });
  }, []);

  return {
    pickSheet,
    missingConfirmOpen,
    handleOcupat,
    deferCurrentForPartner,
    handleNuVreau,
    handleEasier,
    handlePickRow,
    handleDropExercise,
    handleClosePick,
    handleOpenMissingConfirm,
    handleCancelMissing,
    handleConfirmMissing,
    permanentPrompt,
    backToOriginal,
    handleBackToOriginal,
    handleConfirmPermanent,
    handleCancelPermanent,
  };
}
