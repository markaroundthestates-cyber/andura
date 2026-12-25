// ══ LIVE LEADER — whoever starts the shared session leads (founder 2026-12-22) ══
// The host replaces an exercise → a guest who has the SAME exercise in that slot gets
// it too, with his own prescription. He keeps his: another variant, an exercise he
// already logged sets on, and anything he may not do (he gets his own alternative,
// never the forbidden lift). A guest's own replacement never leaves his phone.
//
// The host's beat carries the state of every slot he replaced ({of, to}), not events:
// a guest who lost signal or joined late still lands on the same exercise. `liveOf`
// names the slot on both phones; `liveHostEx` is where the host stood when this guest's
// slot last answered him, so each change is answered once. Flag: live_leader_v1.

import { buildSwappedExercise } from './scheduleAdapterAggregate';
import { myAlternative, myLiftCheck } from './guestLifts';
import { sameLiveName, type OrderCtx } from './liveOrder';
import { EXERCISE_METADATA } from '../../engine/exerciseLibrary.js';
import { canonicalLoggedName } from '../../engine/dp/logIdentity.js';
import { isEnabled } from '../../util/featureFlags.js';
import { t } from '../../i18n/index.js';
import { toast } from './toast';
import { keepTimeCut, plannedSets } from './timeCut';
import type { PlannedExercise } from './engineWrappers';
import type { SlotSwap } from './liveSession';

const nameOf = (e: PlannedExercise): string => e.engineName ?? e.name;
const slotOf = (e: PlannedExercise): string => e.liveOf ?? nameOf(e);

/** A replacement keeps its slot: every exercise that changed between the two lists (same
 *  indices) stands for the same step of the session as the one it replaced. */
export function keepLiveSlots(prev: readonly PlannedExercise[], next: readonly PlannedExercise[]): readonly PlannedExercise[] {
  if (prev === next) return next;
  const live = isEnabled('live_leader_v1');
  return next.map((e, i) => {
    const was = prev[i];
    if (!was || was === e) return e;
    if (!live) return keepTimeCut(was, e);
    const { liveHostEx: _h, ...own } = e;
    return { ...keepTimeCut(was, own), liveOf: slotOf(was), ...(was.liveHostEx ? { liveHostEx: was.liveHostEx } : {}) };
  });
}

/** The host's replaced slots, for his beat (one put back to its original included). Not a lift without load that his
 *  own pain or refusal put in: a healthy friend lost his Romanian Deadlift at 110 kg to a slider curl. */
export function hostSwaps(list: readonly PlannedExercise[] | null): SlotSwap[] {
  if (!list || !isEnabled('live_leader_v1')) return [];
  return list.filter((e) => e.liveOf !== undefined && !e.liveOwn).map((e) => ({ of: slotOf(e), to: nameOf(e) }));
}

/** The host's `to`, prescribed for me: itself, else my best alternative, else null. */
function mineFor(to: string, idx: number, cur: PlannedExercise, list: readonly PlannedExercise[]): PlannedExercise | null {
  const name = to in EXERCISE_METADATA ? to : canonicalLoggedName(to);
  if (!(name in EXERCISE_METADATA)) return null; // a lift this app does not know cannot be checked
  const taken = list.map(nameOf);
  const fits = myLiftCheck(taken);
  if (fits(name) && !taken.some((n) => sameLiveName(n, name))) {
    const { swapReason: _r, ...own } = buildSwappedExercise(name, idx, '', plannedSets(cur));
    return own;
  }
  if (cur.liveStandIn) return null; // already on an alternative of mine
  const alt = myAlternative(name, idx, [...taken, name], plannedSets(cur), fits, taken, [...list.map((e) => e.liveHostEx ?? slotOf(e)), name]);
  return alt ? { ...alt, swapReason: t('live.altReason'), liveStandIn: true } : null;
}

export interface LeaderOps {
  setExercises: (fn: (prev: readonly PlannedExercise[] | null) => readonly PlannedExercise[] | null) => void;
  swapExercise: (exIdx: number, ex: { id: string; name: string; engineName?: string }) => void;
}

/**
 * The host's replaced slots, applied to my list. True = my list changed (an order mark
 * read in the same poll waits for the next one). `blocked`: a set waits for its rating.
 */
export function followLeaderSwaps(who: string, swaps: readonly SlotSwap[], ctx: OrderCtx | null, blocked: boolean, ops: LeaderOps): boolean {
  if (blocked || ctx === null) return false;
  const list = ctx.list.slice();
  let changed = false;
  for (const swap of swaps) {
    if (typeof swap?.of !== 'string' || typeof swap.to !== 'string' || swap.to === '') continue;
    const exact = list.findIndex((e) => slotOf(e) === swap.of);
    const idx = exact >= 0 ? exact : list.findIndex((e) => canonicalLoggedName(slotOf(e)) === canonicalLoggedName(swap.of));
    const cur = list[idx];
    const before = cur?.liveHostEx ?? swap.of;
    if (!cur || before === swap.to) continue;
    changed = true;
    const inStep = sameLiveName(nameOf(cur), before) || cur.liveStandIn === true;
    const started = (ctx.history[idx]?.length ?? 0) > 0 || Boolean(ctx.dropped[idx]);
    const next = inStep && !started && !sameLiveName(nameOf(cur), swap.to) ? mineFor(swap.to, idx, cur, list) : null;
    list[idx] = { ...(next ? keepTimeCut(cur, next) : cur), liveOf: slotOf(cur), liveHostEx: swap.to };
    if (!next) continue;
    ops.swapExercise(idx, { id: next.id, name: next.name, ...(next.engineName ? { engineName: next.engineName } : {}) });
    toast.show({ message: t(next.liveStandIn ? 'live.swapAlt' : 'live.swapFollowed', { who, from: cur.name, name: next.name }), variant: 'info' });
  }
  if (changed) ops.setExercises(() => list);
  return changed;
}
