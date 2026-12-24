// ══ REGULAR LIFTS (dp_known_lifts_v1) ════════════════════════════════════════════
// The lifts he does regularly now, read from his finished sessions: at least MIN_SESSIONS
// days in the last WINDOW_DAYS, not all in one week, and on at least MIN_SHARE of the days he
// trained that muscle. "Ever logged" is not enough: preferring that made a beginner's plan
// stick to whatever the first week held. Sessions trained with a friend do not count, people
// compromise there. PURE.

const DAY_MS = 86400000;
export const WINDOW_DAYS = 56;
const MIN_SESSIONS = 2;
const MIN_SPREAD_DAYS = 7;
const MIN_SHARE = 0.25;

/** Trained with a friend: received from him, live together, or picked at the start. @param {any} s */
export const isSharedSession = (s) =>
  Boolean(s?.fromPartner) || s?.withFriends === true || (Array.isArray(s?.liveWith) && s.liveWith.length > 0);

/**
 * @param {ReadonlyArray<any>} sessions finished sessions (exercises[].engineName, ts)
 * @param {number} nowMs
 * @param {(name: string) => string|undefined} groupOf primary muscle of a lift
 * @returns {Map<string, number>} lift → days done in the window
 */
export function regularLifts(sessions, nowMs, groupOf) {
  /** @type {Map<string, Set<number>>} */
  const byLift = new Map();
  /** @type {Map<string, Set<number>>} */
  const byGroup = new Map();
  const add = (/** @type {Map<string, Set<number>>} */ m, /** @type {string} */ k, /** @type {number} */ d) =>
    (m.get(k) ?? m.set(k, new Set()).get(k))?.add(d);
  for (const s of Array.isArray(sessions) ? sessions : []) {
    const ts = Number(s?.ts);
    if (!(ts <= nowMs) || nowMs - ts > WINDOW_DAYS * DAY_MS || isSharedSession(s)) continue;
    const day = Math.floor(ts / DAY_MS);
    for (const e of Array.isArray(s.exercises) ? s.exercises : []) {
      const name = e?.engineName ?? e?.exerciseName;
      const group = typeof name === 'string' && e.sets?.length > 0 ? groupOf(name) : undefined;
      if (!group) continue;
      add(byLift, name, day);
      add(byGroup, group, day);
    }
  }
  /** @type {Map<string, number>} */
  const out = new Map();
  for (const [name, days] of byLift) {
    const all = byGroup.get(/** @type {string} */ (groupOf(name)))?.size ?? 0;
    if (days.size >= MIN_SESSIONS && days.size >= all * MIN_SHARE
      && Math.max(...days) - Math.min(...days) >= MIN_SPREAD_DAYS) out.set(name, days.size);
  }
  return out;
}

/** Days without a session of his own that make a break. */
const BREAK_DAYS = 21;
/** Breaks looked back over: somebody who trains once a month has one every time. */
const MAX_BREAKS = 3;

/**
 * The lifts that stay his (dp_lift_access_v1): regular now, or regular when he left for a break. After
 * months away nothing is done twice in eight weeks, so his old weeks count until he has eight new ones.
 * @param {ReadonlyArray<any>} sessions @param {number} nowMs @param {(name: string) => string|undefined} groupOf
 * @returns {Map<string, number>|null} null = no session to read
 */
export function keptLifts(sessions, nowMs, groupOf) {
  const own = (Array.isArray(sessions) ? sessions : [])
    .filter((s) => Number(s?.ts) <= nowMs && !isSharedSession(s)).map((s) => Number(s.ts)).sort((a, b) => b - a);
  if (own.length === 0) return null;
  const out = regularLifts(sessions, nowMs, groupOf);
  let last = nowMs;
  let from = nowMs;
  let breaks = 0;
  for (const ts of own) {
    if (last - ts >= BREAK_DAYS * DAY_MS) {
      for (const [name, days] of regularLifts(sessions, ts, groupOf)) if (!out.has(name)) out.set(name, days);
      breaks += 1;
      if (breaks === MAX_BREAKS) break;
      from = ts;
    } else if (from - ts > WINDOW_DAYS * DAY_MS) break;
    last = ts;
  }
  return out;
}

/** What he did in the last BREAK_DAYS, in sessions of his own. @param {ReadonlyArray<any>} sessions @param {number} nowMs @returns {Set<string>} */
export function doneLately(sessions, nowMs) {
  const own = (Array.isArray(sessions) ? sessions : [])
    .filter((s) => Number(s?.ts) <= nowMs && nowMs - Number(s.ts) < BREAK_DAYS * DAY_MS && !isSharedSession(s));
  return new Set(own.flatMap((s) => (Array.isArray(s.exercises) ? s.exercises : [])
    .filter((/** @type {any} */ e) => e?.sets?.length > 0).map((/** @type {any} */ e) => e.engineName ?? e.exerciseName)));
}
