// ══ LIVE ORDER — a friend's "Ocupat" / "Fa-l acum", applied to MY list ════════
// Founder 2026-12-21, live with Dan: he marked DB Hammer Curl busy to do Incline DB
// Curl first; Dan's app kept Hammer Curl current and the two logged each other's sets.
// The mark was matched by exact engineName and only against Dan's CURRENT exercise —
// one phone said 'Hammer Curl', the other 'DB Hammer Curl Standing' (the same lift,
// exerciseAliases), and a friend still on the lift before never got it at all.
//
// Now: the order follows both ways, for any of my exercises not started yet. A mark
// finds my slot by the host slot it runs for (livePlan `liveOf`) or by the canonical
// name (the same identity the logs use). A started exercise, a dropped one, or no
// match → nothing moves. Pure: the screens apply the move.

import type { PlannedExercise } from './engineWrappers';
import type { OrderMark } from './liveSession';
import { canonicalLoggedName } from '../../engine/dp/logIdentity.js';
import { toast } from './toast';
import { t } from '../../i18n/index.js';

export interface OrderCtx {
  list: readonly PlannedExercise[];
  safeExIdx: number;
  history: Readonly<Record<number, readonly unknown[] | undefined>>;
  dropped: Readonly<Record<number, unknown>>;
}

export type OrderMove = { from: number; to: number };

function idsOf(names: ReadonlyArray<string | undefined>): Set<string> {
  const out = new Set<string>();
  for (const n of names) {
    if (typeof n !== 'string' || n === '') continue;
    out.add(n);
    out.add(canonicalLoggedName(n));
  }
  return out;
}

const exIds = (e: Pick<PlannedExercise, 'engineName' | 'name' | 'liveOf'>): Set<string> => idsOf([e.engineName ?? e.name, e.liveOf]);

/** Does my exercise stand for the one these names describe? */
export function sameLiveExercise(names: ReadonlyArray<string | undefined>, e: Pick<PlannedExercise, 'engineName' | 'name' | 'liveOf'>): boolean {
  const want = idsOf(names);
  for (const id of exIds(e)) if (want.has(id)) return true;
  return false;
}

/** Two phones name the same lift ('Hammer Curl' vs 'DB Hammer Curl Standing'): one canonical id. */
export function sameLiveName(a: string | undefined, b: string | undefined): boolean {
  const want = idsOf([a]);
  for (const id of idsOf([b])) if (want.has(id)) return true;
  return false;
}

/** The slot an exercise stands for: a friend finds it even when his own variant is in it. */
export const slotName = (e: PlannedExercise): string => e.liveOf ?? e.engineName ?? e.name;

/** The names a mark of mine carries for this exercise (engineName + host slot). */
export function markNamesFor(e: PlannedExercise): { engineName: string; of?: string } {
  const engineName = e.engineName ?? e.name;
  return e.liveOf && e.liveOf !== engineName ? { engineName, of: e.liveOf } : { engineName };
}

const notStarted = (ctx: OrderCtx, i: number): boolean => !ctx.dropped[i] && ctx.list[i]?.sets !== 0 && (ctx.history[i]?.length ?? 0) === 0;

/**
 * A friend deferred `mark`: where it moves on my list. 'current' = it is my current
 * exercise and he gave no landing I have → the screen's own muscle-safe defer.
 */
export function partnerDeferMove(mark: OrderMark, ctx: OrderCtx): OrderMove | 'current' | null {
  const names = [mark.engineName, mark.of];
  const from = ctx.list.findIndex((e, i) => i >= ctx.safeExIdx && notStarted(ctx, i) && sameLiveExercise(names, e));
  if (from < 0) return null;
  const after = mark.after
    ? ctx.list.findIndex((e, i) => i !== from && i >= ctx.safeExIdx && !ctx.dropped[i] && sameLiveExercise([mark.after], e))
    : -1;
  if (after > from) return { from, to: after }; // lands right behind the same exercise as his
  if (from === ctx.safeExIdx) return 'current';
  if (after >= 0) return null; // already behind it here
  const next = ctx.list.findIndex((e, i) => i > from && !ctx.dropped[i]);
  return next > from ? { from, to: next } : null;
}

/** A friend pulled `mark` forward: it becomes my current (not started) or my next. */
export function partnerNowMove(mark: OrderMark, ctx: OrderCtx, currentSetIdx: number): OrderMove | null {
  const names = [mark.engineName, mark.of];
  const cur = ctx.list[ctx.safeExIdx];
  if (cur && sameLiveExercise(names, cur)) return null;
  const from = ctx.list.findIndex((e, i) => i > ctx.safeExIdx && notStarted(ctx, i) && sameLiveExercise(names, e));
  if (from < 0) return null;
  const to = currentSetIdx === 0 ? ctx.safeExIdx : ctx.safeExIdx + 1;
  return to < from ? { from, to } : null;
}

/** My own mark for the live beat (live_order_sync_v1): the names + where a deferred one landed. */
export function ownMark(engineName: string, extra: { after?: string | undefined; of?: string | undefined } = {}): OrderMark {
  return {
    engineName,
    at: Date.now(),
    ...(extra.of && extra.of !== engineName ? { of: extra.of } : {}),
    ...(extra.after ? { after: extra.after } : {}),
  };
}

export interface FollowOps {
  /** The screen's muscle-safe defer of the current exercise (toast included). */
  deferCurrentForPartner: (who: string) => boolean;
  setExercises: (fn: (prev: readonly PlannedExercise[] | null) => readonly PlannedExercise[] | null) => void;
  deferExercise: (fromIdx: number, toIdx: number, identity?: { name: string; engineName?: string }) => void;
  bringExerciseForward: (fromIdx: number, toIdx: number) => void;
}

/**
 * A friend's mark, applied to my list. null = not now (a set waits for its rating, or
 * the list is not there yet) → asked again; true = moved; false = nothing to move.
 */
export function followPartnerOrder(
  who: string,
  kind: 'defer' | 'now',
  mark: OrderMark,
  ctx: OrderCtx | null,
  currentSetIdx: number,
  blocked: boolean,
  ops: FollowOps,
): boolean | null {
  if (blocked || ctx === null) return null;
  const move = kind === 'defer' ? partnerDeferMove(mark, ctx) : partnerNowMove(mark, ctx, currentSetIdx);
  if (move === 'current') return ops.deferCurrentForPartner(who);
  if (move === null) return false;
  const ex = ctx.list[move.from]!;
  ops.setExercises((prev) => (prev === null ? prev : moveSlot(prev, move.from, move.to)));
  if (kind === 'defer') ops.deferExercise(move.from, move.to, { name: ex.name, ...(ex.engineName ? { engineName: ex.engineName } : {}) });
  else ops.bringExerciseForward(move.from, move.to);
  toast.show({ message: t(kind === 'defer' ? 'live.orderLater' : 'live.orderNow', { who, name: ex.name }), variant: 'info' });
  return true;
}

/** The list after a move: the slot at `from` lands at `to`, the ones between shift by one. */
export function moveSlot<T>(list: readonly T[], from: number, to: number): T[] {
  const next = list.slice();
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved!);
  return next;
}
