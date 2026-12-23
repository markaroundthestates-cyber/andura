// ══ STORE MERGE — pure no-clobber merge primitives (08.050/051) ═════════════
// The wv2-* Zustand stores (workout/progres/onboarding/nutrition/schedule/
// settings) are localStorage-only — a logged-in user lost everything on
// reinstall / cache-clear / new device because none of them reached Firebase
// RTDB (only the flat Tier-0 SYNC_KEYS in firebase.js did).
//
// This module holds the PURE merge rules used when restoring a remote snapshot
// into local state. ANDURA never-delete invariant: a local entry absent from
// remote is NEVER dropped, and a remote entry absent from local is always
// pulled down. No network, no store access here — exported pure functions so
// the no-clobber / dedupe / max / LWW rules are unit-testable in isolation.
//
// MERGE RULES (mandatory):
//   - arrays (sessionsHistory / weightLog / bodyData / dailyLog / logs) → union
//     by a stable id (ts, id, date, or dateISO), deduped, BOTH sides kept.
//   - scalars like `streak` → take the max (never regress a streak on restore).
//   - profile / bodyData scalars / goals → last-write-wins by `updatedAt`.
//   - keyed object-maps (subjectiveByDate) → union key-by-key, both sides kept,
//     collisions resolved last-write-wins by the envelope `updatedAt`.

/**
 * Identity-key strategy for an array. The natural dedup key differs per store:
 *   - weightLog → 'date'   (one entry per calendar day; ts is a write tiebreaker)
 *   - nutrition → 'dateISO'(one entry per calendar day)
 *   - sessionsHistory / bodyData → 'ts' (multiple distinct entries per day OK)
 * 'auto' (default) tries id → ts → dateISO → date, then a JSON signature for
 * id-less primitives. An explicit key is preferred when the store has a single
 * canonical per-day record so two devices editing the same day converge.
 */
export type IdKey = 'auto' | 'id' | 'ts' | 'date' | 'dateISO';

/** The records of a list as RTDB may hand it back: a hole reads as null and a sparse list
 *  as { "0": …, "7": … }. Both kept every later merge from seeing the real records. */
export function listOf<T>(v: readonly T[] | undefined | null): T[] {
  const all = Array.isArray(v) ? v : v && typeof v === 'object' ? (Object.values(v) as T[]) : [];
  return all.filter((e) => e !== null && e !== undefined);
}

/** Extract a stable identity key from an array entry under the given strategy.
 *  Falls back to a JSON signature so id-less entries still dedupe exact
 *  duplicates (never silently collapse distinct ones). */
function entryId(entry: unknown, idKey: IdKey): string {
  if (entry && typeof entry === 'object') {
    const e = entry as Record<string, unknown>;
    if (idKey !== 'auto') {
      const v = e[idKey];
      if (typeof v === 'string' || typeof v === 'number') return `${idKey}:${v}`;
      // Explicit key missing on this entry → fall through to a value signature
      // (do NOT collapse distinct entries onto a single missing-key bucket).
    } else {
      if (typeof e.id === 'string' || typeof e.id === 'number') return `id:${e.id}`;
      if (typeof e.ts === 'number') return `ts:${e.ts}`;
      if (typeof e.dateISO === 'string') return `dateISO:${e.dateISO}`;
      if (typeof e.date === 'string') return `date:${e.date}`;
    }
  }
  // Primitive or id-less object — exact-value signature (dedupes true dupes only).
  try {
    return `json:${JSON.stringify(entry)}`;
  } catch {
    return `ref:${String(entry)}`;
  }
}

/**
 * Union two arrays by stable id, keeping BOTH sides. On id collision the LOCAL
 * entry wins (it is the one the user most recently touched on this device — the
 * existing firebase.js logs merge uses the same local-wins-on-conflict rule).
 * Order: local entries first (in original order), then remote-only entries
 * appended (in original order). No entry from either side is ever dropped.
 *
 * @param idKey identity-key strategy (default 'auto' — see {@link IdKey}).
 */
export function mergeArrayUnion<T>(
  local: readonly T[] | undefined | null,
  remote: readonly T[] | undefined | null,
  idKey: IdKey = 'auto',
): T[] {
  const localArr = listOf(local);
  const remoteArr = listOf(remote);
  const seen = new Set<string>();
  const out: T[] = [];
  for (const e of localArr) {
    const k = entryId(e, idKey);
    if (seen.has(k)) continue; // collapse local-internal dupes defensively
    seen.add(k);
    out.push(e);
  }
  for (const e of remoteArr) {
    const k = entryId(e, idKey);
    if (seen.has(k)) continue; // local already won this id
    seen.add(k);
    out.push(e);
  }
  return out;
}

/**
 * mergeArrayUnion, but on a shared id the entry written LATER (`fresh`, default `ts`) wins; local keeps
 * a tie or an unstamped pair. Codex audit 12-15 (sync #11): the same day's kcal / weight
 * edited on the phone and the PC kept whichever device pulled, not the last edit.
 */
export function mergeArrayNewest<T>(
  local: readonly T[] | undefined | null,
  remote: readonly T[] | undefined | null,
  idKey: IdKey = 'auto',
  fresh: (e: T) => unknown = (e) => (e as { ts?: unknown }).ts,
): T[] {
  const ts = (e: T): number => {
    const v = e && typeof e === 'object' ? fresh(e) : undefined;
    return typeof v === 'number' && Number.isFinite(v) ? v : 0;
  };
  const remoteById = new Map<string, T>();
  for (const e of listOf(remote)) remoteById.set(entryId(e, idKey), e);
  return mergeArrayUnion(local, remote, idKey).map((e) => {
    const r = remoteById.get(entryId(e, idKey));
    return r !== undefined && ts(r) > ts(e) ? r : e;
  });
}

/** The stamp of a write that replaces one stamped `prev`: now, but always after it. On a phone
 *  whose clock ran ahead and was set right, a plain Date.now() lost to the older value.
 *  Behind such a stamp, two devices both gave prev + 1 to different values: a tie each kept for
 *  itself and sent for good (sync audit 12-23). The milliseconds of now tell them apart. */
export const stampAfter = (prev: number | undefined | null): number => {
  const now = Date.now();
  const after = (Number(prev) || 0) + 1;
  return now >= after ? now : after + (Math.floor(now) % 1000);
};

/** A nutrition day: kcal + protein, each with its own write time (`kcalTs` / `proteinTs`). */
export interface DailyFieldsEntry {
  dateISO: string;
  kcal: number | null;
  protein: number | null;
  ts: number;
  editedAt?: number;
  kcalTs?: number;
  proteinTs?: number;
}

/** When one value of the day was last written: its own stamp, else the entry's (pre-12-16 entries). */
export function dailyFieldTs(e: DailyFieldsEntry, field: 'kcalTs' | 'proteinTs'): number {
  const v = e[field] ?? e.editedAt ?? e.ts;
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

/**
 * Nutrition days merged value by value (Codex fix-review 12-16 sync #4): the newer kcal and
 * the newer protein each win on their own, so a protein-only edit on the PC no longer
 * replaces the phone's later kcal (and an automatic kcal source later stays its own field).
 * Days where neither side carries a per-value stamp merge whole, as before (mergeArrayNewest).
 */
export function mergeDailyFields<T extends DailyFieldsEntry>(
  local: readonly T[] | undefined | null,
  remote: readonly T[] | undefined | null,
): T[] {
  const byDay = (arr: readonly T[] | undefined | null): Map<string, T> =>
    new Map(listOf(arr).filter((e) => typeof e?.dateISO === 'string').map((e) => [e.dateISO, e]));
  const localBy = byDay(local);
  const remoteBy = byDay(remote);
  return mergeArrayNewest(local, remote, 'dateISO', (e) => e?.editedAt ?? e?.ts).map((e) => {
    const l = localBy.get(e?.dateISO);
    const r = remoteBy.get(e?.dateISO);
    if (!l || !r) return e;
    if (l.kcalTs === undefined && l.proteinTs === undefined && r.kcalTs === undefined && r.proteinTs === undefined) return e;
    const k = dailyFieldTs(r, 'kcalTs') > dailyFieldTs(l, 'kcalTs') ? r : l;
    const p = dailyFieldTs(r, 'proteinTs') > dailyFieldTs(l, 'proteinTs') ? r : l;
    const ts = Math.max(l.ts || 0, r.ts || 0);
    if (k === p) return k.ts === ts ? k : { ...k, ts };
    return {
      ...e,
      kcal: k.kcal,
      kcalTs: dailyFieldTs(k, 'kcalTs'),
      protein: p.protein,
      proteinTs: dailyFieldTs(p, 'proteinTs'),
      ts,
    };
  });
}

/** Take the larger of two scalar numbers (streak never regresses on restore).
 *  Non-finite operands are ignored in favor of the finite side; both absent → 0. */
export function mergeMaxScalar(
  local: number | undefined | null,
  remote: number | undefined | null,
): number {
  const l = typeof local === 'number' && Number.isFinite(local) ? local : null;
  const r = typeof remote === 'number' && Number.isFinite(remote) ? remote : null;
  if (l === null && r === null) return 0;
  if (l === null) return r as number;
  if (r === null) return l;
  return Math.max(l, r);
}

/**
 * Last-write-wins by `updatedAt` for whole-value scalars/objects (profile,
 * goals, completed flags). When remote is strictly newer, remote wins; on a tie
 * or missing remote timestamp the LOCAL value is preserved (never clobber a
 * local value with an equally-old or undated remote). `localUpdatedAt` /
 * `remoteUpdatedAt` are epoch ms; absent → treated as 0 (oldest).
 */
export function mergeLastWriteWins<T>(
  local: T,
  remote: T | undefined,
  localUpdatedAt: number | undefined | null,
  remoteUpdatedAt: number | undefined | null,
): T {
  if (remote === undefined) return local;
  const l = typeof localUpdatedAt === 'number' && Number.isFinite(localUpdatedAt) ? localUpdatedAt : 0;
  const r = typeof remoteUpdatedAt === 'number' && Number.isFinite(remoteUpdatedAt) ? remoteUpdatedAt : 0;
  return r > l ? remote : local;
}

/**
 * Union two keyed object-maps (Record) key-by-key, keeping EVERY key from both
 * sides (ANDURA never-delete — a key present only locally or only remotely is
 * always kept). Used for per-date maps like aerobicStore.subjectiveByDate where
 * each key is an independent day's value. There is no per-key timestamp, so a
 * key present on both sides is resolved last-write-wins by the envelope: when
 * the remote envelope is strictly newer the REMOTE value wins that key, else the
 * LOCAL value is preserved (never clobber a local value with an older/undated
 * remote). `localUpdatedAt` / `remoteUpdatedAt` are epoch ms; absent → 0.
 */
export function mergeObjectUnion<V>(
  local: Record<string, V> | undefined | null,
  remote: Record<string, V> | undefined | null,
  localUpdatedAt: number | undefined | null,
  remoteUpdatedAt: number | undefined | null,
): Record<string, V> {
  const localObj = local && typeof local === 'object' ? local : {};
  const remoteObj = remote && typeof remote === 'object' ? remote : {};
  const l = typeof localUpdatedAt === 'number' && Number.isFinite(localUpdatedAt) ? localUpdatedAt : 0;
  const r = typeof remoteUpdatedAt === 'number' && Number.isFinite(remoteUpdatedAt) ? remoteUpdatedAt : 0;
  const remoteWins = r > l;
  const out: Record<string, V> = { ...localObj };
  for (const [k, v] of Object.entries(remoteObj)) {
    // Remote-only key always added; collision resolved by envelope LWW.
    if (!(k in out) || remoteWins) out[k] = v;
  }
  return out;
}

/** Pick the most recent ISO day-key string (YYYY-MM-DD lexicographically sortable).
 *  Used for lastStreakDate so the streak day-boundary survives a restore intact. */
export function mergeMaxIsoDate(
  local: string | null | undefined,
  remote: string | null | undefined,
): string | null {
  const l = typeof local === 'string' && local.length > 0 ? local : null;
  const r = typeof remote === 'string' && remote.length > 0 ? remote : null;
  if (l === null) return r;
  if (r === null) return l;
  return r > l ? r : l;
}

/**
 * Merge the streak COUNT and its day-key as a COUPLED pair. The count and date
 * are NOT independent: a streak of N means "N consecutive days, last earned on
 * `date`". Merging them separately (max(count) + max(date) independently) could
 * graft an OLD high count onto a NEWER date — fabricating a streak the user
 * never earned (e.g. local {10, '2026-06-01'} + remote {3, '2026-06-16'} →
 * {10, '2026-06-16'} is a lie; the user's most recent reality is the 3-streak).
 *
 * Rule: choose the side whose `date` is the most recent (count+date TOGETHER);
 * only when the two dates are the SAME calendar day take max(count) (a device
 * may have logged more that day before syncing). A side with no date carries no
 * earnable streak — the dated side wins; both undated → max(count) with a null
 * date (degenerate legacy state, mirrors the old behavior). This keeps the
 * "don't regress today's streak" intent: the freshest day's count is preserved,
 * and a same-day race keeps the higher count.
 */
export function mergeStreakPair(
  local: { streak: number | null | undefined; date: string | null | undefined },
  remote: { streak: number | null | undefined; date: string | null | undefined },
): { streak: number; date: string | null } {
  const lDate = typeof local.date === 'string' && local.date.length > 0 ? local.date : null;
  const rDate = typeof remote.date === 'string' && remote.date.length > 0 ? remote.date : null;
  const lStreak = mergeMaxScalar(local.streak, null); // coerce to finite (0 when absent)
  const rStreak = mergeMaxScalar(remote.streak, null);
  // No dates on either side — degenerate legacy state: keep the higher count.
  if (lDate === null && rDate === null) {
    return { streak: mergeMaxScalar(lStreak, rStreak), date: null };
  }
  // Only one side is dated → it carries the only earnable streak.
  if (lDate === null) return { streak: rStreak, date: rDate };
  if (rDate === null) return { streak: lStreak, date: lDate };
  // Both dated: the most-recent day wins wholesale (count+date together); on the
  // SAME day take the larger count (a same-day cross-device race).
  if (rDate > lDate) return { streak: rStreak, date: rDate };
  if (lDate > rDate) return { streak: lStreak, date: lDate };
  return { streak: Math.max(lStreak, rStreak), date: lDate };
}
