// ══ RETURN SETS (dp_return_sets_v1) ═══════════════════════════════════════════════
// Soreness protection is gone after about three weeks without a movement: the load of the
// first session back is already lowered (dp/returnGap.js), this lowers its sets. A heavy
// compound not done for RETURN_DAYS gets 3 sets, 2 from LONG_RETURN_DAYS on. The sets it
// gives up go to the lifts of the same muscle done recently, so the session never grows.
// Its next session finds it recent again: normal. PURE.

const DAY_MS = 86400000;
export const RETURN_DAYS = 21;
export const LONG_RETURN_DAYS = 28;
const RETURN_MAX_SETS = 3;
const LONG_RETURN_SETS = 2;
/** A recent lift takes sets over up to this many. */
const TAKE_SETS = 4;

/**
 * Newest day per lift, sessions with a friend included (the body trained either way).
 * @param {ReadonlyArray<any>} sessions finished sessions (exercises[].engineName, ts)
 * @param {number} nowMs @returns {Map<string, number>}
 */
export function lastDoneByLift(sessions, nowMs) {
  /** @type {Map<string, number>} */
  const out = new Map();
  for (const s of Array.isArray(sessions) ? sessions : []) {
    const ts = Number(s?.ts);
    if (!(ts <= nowMs)) continue;
    for (const e of Array.isArray(s.exercises) ? s.exercises : []) {
      const name = e?.engineName ?? e?.exerciseName;
      if (typeof name === 'string' && e.sets?.length > 0 && ts > (out.get(name) ?? 0)) out.set(name, ts);
    }
  }
  return out;
}

/**
 * @template {{name: string, sets: number}} T
 * @param {ReadonlyArray<T>} exercises
 * @param {{
 *   lastDone: Map<string, number>, nowMs: number, needs?: Record<string, number>|null,
 *   groupOf: (name: string) => string|undefined, moveOf: (name: string) => string,
 *   isCompound: (name: string) => boolean, cutFirst?: boolean,
 * }} o needs = sets each group still needs today for its weekly minimum; cutFirst
 *   (dp_return_sets_order_v1) = third sets come back only once every returning lift is cut
 * @returns {ReadonlyArray<T & {returning?: boolean}>} the same list when nothing returns
 */
export function easeReturns(exercises, { lastDone, nowMs, needs, groupOf, moveOf, isCompound, cutFirst = false }) {
  // The same movement counts, whatever the variant: a front squat last week is no return.
  /** @type {Map<string, number>} */
  const lastMove = new Map();
  for (const [name, ts] of lastDone) {
    const m = moveOf(name);
    if (ts > (lastMove.get(m) ?? 0)) lastMove.set(m, ts);
  }
  const daysOff = (/** @type {string} */ n) => {
    const ts = lastMove.get(moveOf(n));
    return ts === undefined ? null : (nowMs - ts) / DAY_MS;
  };
  /** @type {Array<T & {returning?: boolean}>} */
  const out = exercises.map((e) => ({ ...e }));
  const isBack = (/** @type {string} */ n) => isCompound(n) && (daysOff(n) ?? 0) >= RETURN_DAYS;
  const back = out.filter((e) => isBack(e.name));
  if (back.length === 0) return exercises;
  /** @type {Array<{e: T & {returning?: boolean}, g: string, was: number}>} */
  const short = [];
  const totalOf = (/** @type {string} */ g) => out.reduce((a, x) => a + (groupOf(x.name) === g ? x.sets : 0), 0);
  for (const e of back) {
    const was = e.sets;
    const cap = (daysOff(e.name) ?? 0) >= LONG_RETURN_DAYS ? LONG_RETURN_SETS : RETURN_MAX_SETS;
    let spare = e.sets - cap;
    if (spare <= 0) continue;
    e.sets = cap;
    e.returning = true;
    const g = groupOf(e.name) ?? '';
    const mates = out.filter((x) => x !== e && groupOf(x.name) === g && !isBack(x.name) && (daysOff(x.name) ?? Infinity) < RETURN_DAYS);
    for (let moved = true; spare > 0 && moved;) {
      moved = false;
      for (const x of mates) {
        if (spare <= 0 || x.sets >= TAKE_SETS) continue;
        x.sets += 1;
        spare -= 1;
        moved = true;
      }
    }
    // Short of the weekly minimum: the third set comes back.
    if (spare > 0 && e.sets < RETURN_MAX_SETS) {
      if (cutFirst) short.push({ e, g, was });
      else if (totalOf(g) < (needs?.[g] ?? 0)) e.sets += 1;
    }
  }
  // Same answer whichever of them comes first today: the one planned with more sets leads.
  short.sort((a, b) => b.was - a.was || (a.e.name < b.e.name ? -1 : 1));
  for (const { e, g } of short) if (totalOf(g) < (needs?.[g] ?? 0)) e.sets += 1;
  return out;
}
