// ══ LOGGED RUNGS — the loads the user actually sets on THIS station ══════════════
// dp_logged_rungs_snap_v1 (founder live 2026-10-01: "pe andura apare reverse pec
// deck cu o greutate pe care nu o are aparatul, si mereu o schimb. Si nu e un caz
// izolat"; "imi da 61 kg in loc de 60 cat bag eu").
//
// The active gym ("Sala mea") only carries stacks for the station types the user
// measured (his: bailib / matrix cable / dumbbells). Every OTHER machine fell
// through a chain of priors that all came from the OLD gym or from guesses:
//   - a learned ladder frozen in June (Reverse Pec Deck 18/24/30, step 6 → every
//     load above 42 clamped to 42; he works at 41/50/54 on a Matrix stack),
//   - a template matched from 4 stale observations (Converging Chest Press → a
//     dumbbell ladder that caps at 50; Machine Shoulder Press → a 2 kg grid),
//   - founder stacks + generic grids (Seated Calf Raise: everything → 70).
// Those learned records only refresh when ONE session logs >= 3 distinct loads,
// which a working lifter almost never does — so they never healed.
//
// Ground truth needs no inference: the loads he logged on this exercise in his
// recent sets ARE rungs of the machine he uses. Within the range he has used, a
// prescription snaps to the nearest load he has actually set (interior gaps that
// are an exact multiple of his modal step are filled, so 60 → 70 still offers 65
// on a 5 kg machine). Above his heaviest, the caller's chain may go higher but is
// never allowed to clamp BELOW a load he uses; below his lightest, the chain
// decides (deload/cold paths). Reads go through the canonical matcher, so gym
// equivalences and renamed identities count as one station.
//
// Memoized on the raw `logs` string: roundToEquipmentWeight runs hundreds of times
// per plan compose and must not JSON-parse the log history on every call.

import { loggedRowMatcher } from './logIdentity.js';
import { withoutFinishers } from './finishers.js';
import { withBodyRows } from './bodyAdded.js';
import { isEnabled } from '../../util/featureFlags.js';
import { DB } from '../../db.js';

export const LOGGED_RUNGS_WINDOW = 24; // most recent sets of this exercise
export const LOGGED_RUNGS_MIN_DISTINCT = 2;

const round05 = (x) => {
  const half = Math.round(x * 2) / 2;
  // dp_rungs_quarter_kg_v1 — a load on a 1.25 kg stack is a real rung, not a rounding error.
  return half !== x && Number.isInteger(x * 4) && isEnabled('dp_rungs_quarter_kg_v1') ? x : half;
};

let _rawCache = /** @type {string|null|undefined} */ (undefined);
let _rowsCache = /** @type {Array<any>} */ ([]);
/** @type {Map<string, number[]|null>} */
let _rungsCache = new Map();

function _rows() {
  let raw = null;
  try { raw = typeof localStorage !== 'undefined' ? (DB.readItem ? DB.readItem('logs') : localStorage.getItem('logs')) : null; } catch { raw = null; }
  if (raw !== _rawCache) {
    _rawCache = raw;
    _rungsCache = new Map();
    try {
      const parsed = JSON.parse(raw || 'null');
      _rowsCache = Array.isArray(parsed) ? parsed : [];
    } catch {
      _rowsCache = [];
    }
  } else {
    // Equal content, maybe a fresh copy (native storage copies on every read): keep the
    // newest reference so later checks are pointer compares, not a 0.2 MB scan.
    _rawCache = raw;
  }
  return _rowsCache;
}

/** @typedef {(rows: Array<any>, ex: string) => {newest: number, mine: Array<any>}} RowScan */

/**
 * The newest timestamp in `rows` (0 when none — the windows below are anchored on it)
 * and the rows of `ex` (canonical match), in the log's order. PURE.
 * @type {RowScan}
 */
function _scanRows(rows, ex) {
  let newest = 0;
  for (const l of rows) { const t = Number(l && l.ts); if (Number.isFinite(t) && t > newest) newest = t; }
  const matches = loggedRowMatcher(ex);
  return { newest, mine: withBodyRows(ex, rows.filter((l) => l && matches(l))) };
}

// Perf (2026-12-19, A13): every lift's rung reads scanned the whole log 7-8 times (the
// newest row, then each window, per reader) — ~350k row visits per cold plan. Over the
// stored log the newest timestamp is found once and the rows are grouped by stored name
// (a row's match depends on its name alone; each group keeps the log's order), so a lift
// reads only its own rows. Rebuilt whenever the stored log changes.
let _idxRaw = /** @type {string|null|undefined} */ (undefined);
let _idxNewest = 0;
/** @type {Map<unknown, Array<any>>} */
let _idxGroups = new Map();

/** _scanRows over the stored log (`rows` = _rows()), read from the per-name index. @type {RowScan} */
function _scanStored(rows, ex) {
  if (_idxRaw !== _rawCache) {
    _idxNewest = 0;
    _idxGroups = new Map();
    for (const l of rows) {
      const t = Number(l && l.ts);
      if (Number.isFinite(t) && t > _idxNewest) _idxNewest = t;
      if (!l) continue;
      let g = _idxGroups.get(l.ex);
      if (!g) { g = []; _idxGroups.set(l.ex, g); }
      g.push(l);
    }
  }
  _idxRaw = _rawCache;
  const matches = loggedRowMatcher(ex);
  /** @type {Array<any>|null} */
  let mine = null;
  for (const g of _idxGroups.values()) {
    if (!matches(g[0])) continue;
    // Several stored names for one lift (a rename / a gym equivalence): the log's order.
    if (mine) return { newest: _idxNewest, mine: withBodyRows(ex, rows.filter((l) => l && matches(l))) };
    mine = g;
  }
  return { newest: _idxNewest, mine: withBodyRows(ex, mine ?? []) };
}

/**
 * Sorted distinct loads (+ modal-step interior fill) from the user's most recent
 * LOGGED_RUNGS_WINDOW sets of `ex`, or null when fewer than
 * LOGGED_RUNGS_MIN_DISTINCT distinct loads exist. PURE given the logs.
 * @param {Array<{ex?: string, w?: number, ts?: number}>} rows
 * @param {string} ex
 * @param {RowScan} [scan] internal: the stored log's index
 * @returns {number[]|null}
 */
export function loggedRungsFromRows(rows, ex, scan = _scanRows) {
  if (!Array.isArray(rows) || typeof ex !== 'string' || !ex) return null;
  const { newest, mine: rowsOfEx } = scan(rows, ex);
  // dp_logged_loads_sacred_v1: only the last USED_WINDOW_DAYS count — a lift done twice
  // in four months kept June's old-gym 190-230 Leg Press loads in its 24-set window.
  let since = -Infinity;
  if (isEnabled('dp_logged_loads_sacred_v1')) {
    since = newest - USED_WINDOW_DAYS * 86400000;
  }
  const mine = withoutFinishers(rowsOfEx)
    .filter((l) => !(Number(l.ts) < since) && Number.isFinite(Number(l.w)) && Number(l.w) > 0)
    .sort((a, b) => (Number(b.ts) || 0) - (Number(a.ts) || 0))
    .slice(0, LOGGED_RUNGS_WINDOW);
  const distinct = [...new Set(mine.map((l) => round05(Number(l.w))))].sort((a, b) => a - b);
  if (distinct.length < LOGGED_RUNGS_MIN_DISTINCT) return null;
  // Modal adjacent gap (needs >= 2 corroborating gaps to be trusted for filling).
  const counts = new Map();
  for (let i = 1; i < distinct.length; i++) {
    const g = round05(distinct[i] - distinct[i - 1]);
    if (g > 0) counts.set(g, (counts.get(g) || 0) + 1);
  }
  let step = 0;
  let n = 0;
  for (const [g, c] of counts) if (c > n || (c === n && g < step)) { step = g; n = c; }
  const out = [...distinct];
  if (step > 0 && n >= 2) {
    for (let i = 1; i < distinct.length; i++) {
      const gap = distinct[i] - distinct[i - 1];
      const k = Math.round(gap / step);
      if (k >= 2 && Math.abs(gap - k * step) < 0.01) {
        for (let j = 1; j < k; j++) out.push(round05(distinct[i - 1] + j * step));
      }
    }
  }
  return [...new Set(out)].sort((a, b) => a - b);
}

/**
 * The user's logged rungs for one exercise (memoized on the logs string).
 * @param {string} ex
 * @returns {number[]|null}
 */
export function loggedRungs(ex) {
  const rows = _rows();
  if (_rungsCache.has(ex)) return /** @type {number[]|null} */ (_rungsCache.get(ex));
  const r = loggedRungsFromRows(rows, ex, _scanStored);
  _rungsCache.set(ex, r);
  return r;
}

// ── dp_logged_loads_sacred_v1 (founder 2026-10-09: "verifica daca mai e vre-o linie
// de greutati pe vre-un aparat incorecta fata de ce loghez eu") ────────────────────
// Audit of every lift he logged at his gym: loads he set again and again were still
// snapped away — Machine Shoulder Press 70 → 71 and 80 → 81 (a stale learned ladder
// above his recent 24-set window), Preacher Curl 25 → 24 and DB Wrist Curl 14 → 11
// (the station-TYPE stack won over the load he actually uses). A load he set on this
// exercise at least USED_MIN_SETS times in the last USED_WINDOW_DAYS is a rung of the
// machine he uses, full stop.
export const USED_MIN_SETS = 2;
export const USED_WINDOW_DAYS = 90;
/** @type {Map<string, number[]>} */
let _usedCache = new Map();
let _usedRaw = /** @type {string|null|undefined} */ (undefined);

/**
 * Loads (rounded to 0.5) set at least USED_MIN_SETS times on `ex` within
 * USED_WINDOW_DAYS of the newest log in `rows`. PURE given the rows.
 * @param {Array<{ex?: string, w?: number, ts?: number}>} rows
 * @param {string} ex
 * @param {RowScan} [scan] internal: the stored log's index
 * @returns {number[]}
 */
export function usedLoadsFromRows(rows, ex, scan = _scanRows) {
  if (!Array.isArray(rows) || typeof ex !== 'string' || !ex) return [];
  const { newest, mine } = scan(rows, ex);
  const since = newest - USED_WINDOW_DAYS * 86400000;
  const counts = new Map();
  for (const l of withoutFinishers(mine)) {
    if (!(Number(l.ts) >= since)) continue;
    const w = round05(Number(l.w));
    if (w > 0) counts.set(w, (counts.get(w) || 0) + 1);
  }
  return [...counts].filter(([, c]) => c >= USED_MIN_SETS).map(([w]) => w).sort((a, b) => a - b);
}

/** Memoized usedLoadsFromRows over the live logs; `gid` → only rows logged at that gym
 *  (dp_gym_scoped_rungs_v1), `untagged` → plus the rows with no gym (dp_gym_deleted_rows_v1).
 *  @param {string} ex @param {string|null} [gid] @param {boolean} [untagged] @returns {number[]} */
export function usedLoads(ex, gid, untagged) {
  const rows = _rows();
  if (_usedRaw !== _rawCache) _usedCache = new Map();
  _usedRaw = _rawCache;
  const key = gid ? `${gid}${untagged ? '+' : ''}|${ex}` : ex;
  if (!_usedCache.has(key)) _usedCache.set(key, gid ? usedLoadsFromRows(rows.filter((l) => l && (l.g === gid || (untagged && !l.g))), ex) : usedLoadsFromRows(rows, ex, _scanStored));
  return /** @type {number[]} */ (_usedCache.get(key));
}

// ── dp_station_ladder_v1 (2026-12-11) — the loads a lift's ladder is built from. ──────
// The window narrows to RECENT_DAYS once it holds RECENT_MIN_SETS sets: a load from a
// machine (or a data import) he left behind stops being a rung within weeks, while a
// lift he rarely does still reads the full window.
export const RECENT_DAYS = 45;
export const RECENT_MIN_SETS = 6;

/**
 * Distinct recent loads on `ex` (`own`) and the ones set at least USED_MIN_SETS times
 * (`used`), ascending. dp_deload_step_apart_v1: `deload` = the ones set only in a deload
 * week (absent when none). PURE given the rows.
 * @param {Array<{ex?: string, w?: number, ts?: number}>} rows @param {string} ex
 * @param {RowScan} [scan] internal: the stored log's index
 * @returns {{own: number[], used: number[], deload?: number[]}}
 */
export function recentLoadsFromRows(rows, ex, scan = _scanRows) {
  if (!Array.isArray(rows) || typeof ex !== 'string' || !ex) return { own: [], used: [] };
  const { newest, mine } = scan(rows, ex);
  const work = withoutFinishers(mine);
  const within = (/** @type {number} */ days) => work.filter((l) => Number(l.ts) >= newest - days * 86400000
    && Number(l.w) > 0);
  const recent = within(RECENT_DAYS);
  const counts = new Map();
  const worked = new Set();
  for (const l of recent.length >= RECENT_MIN_SETS ? recent : within(USED_WINDOW_DAYS)) {
    const w = round05(Number(l.w));
    counts.set(w, (counts.get(w) || 0) + 1);
    if (l.dl !== true) worked.add(w);
  }
  const own = [...counts.keys()].sort((a, b) => a - b);
  const deload = isEnabled('dp_deload_step_apart_v1') ? own.filter((w) => !worked.has(w)) : [];
  return { own, used: own.filter((w) => counts.get(w) >= USED_MIN_SETS), ...(deload.length ? { deload } : {}) };
}

/** @type {Map<string, {own: number[], used: number[], deload?: number[]}>} */
let _recentCache = new Map();
let _recentRaw = /** @type {string|null|undefined} */ (undefined);

/** Memoized recentLoadsFromRows over the live logs; `gid` → only rows logged at that gym
 *  (dp_gym_scoped_rungs_v1), `untagged` → plus the rows with no gym (dp_gym_deleted_rows_v1).
 *  @param {string} ex @param {string|null} [gid] @param {boolean} [untagged] */
export function recentLoads(ex, gid, untagged) {
  const rows = _rows();
  if (_recentRaw !== _rawCache) _recentCache = new Map();
  _recentRaw = _rawCache;
  const key = gid ? `${gid}${untagged ? '+' : ''}|${ex}` : ex;
  let r = _recentCache.get(key);
  if (!r) {
    r = gid ? recentLoadsFromRows(rows.filter((l) => l && (l.g === gid || (untagged && !l.g))), ex) : recentLoadsFromRows(rows, ex, _scanStored);
    _recentCache.set(key, r);
  }
  return r;
}

/** The fat-finger guard's view of his own loads (dp_anomaly_own_history_v1), else null. @param {string} ex @returns {number[]|null} */
export function ownLoadsForGuard(ex) {
  return isEnabled('dp_anomaly_own_history_v1') && typeof ex === 'string' ? usedLoads(ex) : null;
}

// ── dp_refused_rungs_v1 (founder 2026-11-17: "pe aparatul de reverse pec deck nu exista
// 45kg cat recomanda andura") ──────────────────────────────────────────────────────
// His Reverse Pec Deck reads on the Matrix cable grid (4.5 kg rungs), but that machine
// steps 41 → 50: after a hard 50 the ease offered 45 and he set 41. A rung the app
// offered and he stepped PAST, in the direction it was taking him, and never set in the
// window, is not on his machine. Offer = the rec stored with the set (`rk`), or — for
// rows logged before `rk` existed — the one-step ease a hard set triggers (`easeStep`,
// the station's raw step down). A rung he stopped SHORT of (declined a climb) is not
// refused, and setting it again later un-refuses it (the window is recomputed).

/**
 * Rungs he stepped past, ascending. PURE given the rows.
 * @param {Array<{ex?: string, w?: number, ts?: number, rpe?: number, rk?: number, session?: number, dl?: boolean}>} rows
 * @param {string} ex
 * @param {(w: number) => number} [easeStep] the station's raw one-step-down from w
 * @param {RowScan} [scan] internal: the stored log's index
 * @returns {number[]}
 */
export function refusedRungsFromRows(rows, ex, easeStep, scan = _scanRows) {
  if (!Array.isArray(rows) || typeof ex !== 'string' || !ex) return [];
  const { newest, mine: rowsOfEx } = scan(rows, ex);
  const since = newest - USED_WINDOW_DAYS * 86400000;
  const inWindow = rowsOfEx.filter((l) => Number(l.ts) >= since && Number(l.w) > 0);
  const mine = [...withoutFinishers(inWindow)]
    .sort((a, b) => Number(a.ts) - Number(b.ts));
  const logged = new Set(inWindow.map((l) => round05(Number(l.w))));
  const refused = new Set();
  const sameVisit = isEnabled('dp_refused_same_visit_v1');
  for (let i = 1; i < mine.length; i++) {
    const r = mine[i];
    const prev = mine[i - 1];
    const rk = Number(r.rk);
    const sameSession = r.session != null && r.session === prev.session;
    // A new visit may start lower and a light week goes lower on purpose (`dl`).
    if (sameVisit && (!sameSession || r.dl === true || prev.dl === true)) continue;
    const offered = Number.isFinite(rk) && rk > 0 ? rk
      : (sameSession && Number(prev.rpe) >= 8.5 && typeof easeStep === 'function' ? easeStep(Number(prev.w)) : NaN);
    if (!(offered > 0)) continue;
    const o = round05(offered);
    const b = round05(Number(prev.w));
    const w = round05(Number(r.w));
    if (logged.has(o)) continue;
    // dp_station_ladder_v1 — only a step down / up the ladder can be refused, and only by
    // landing on the pin just past it. A back-off (100 hard → 90 offered, 60 set) is a
    // drop, not a missing pin: it had taken 90 off his press, leaving 80 → 100.
    if (isEnabled('dp_station_ladder_v1')
      && (Math.abs(o - b) > 0.15 * b || Math.abs(w - o) > 1.5 * Math.abs(o - b))) continue;
    if ((o < b && w < o) || (o > b && w > o)) refused.add(o);
  }
  return [...refused].sort((a, b) => a - b);
}

let _refusedRaw = /** @type {string|null|undefined} */ (undefined);
/** @type {Map<string, number[]>} */
let _refusedCache = new Map();

/**
 * Memoized refusedRungsFromRows over the live logs (empty with the flag off).
 * @param {string} ex @param {(w: number) => number} [easeStep]
 * @param {string|null} [gid] only the rows logged at that gym @param {boolean} [untagged] plus
 *   the rows with no gym @returns {number[]}
 */
export function refusedRungs(ex, easeStep, gid, untagged) {
  if (!isEnabled('dp_refused_rungs_v1') || typeof ex !== 'string' || !ex) return [];
  const rows = _rows();
  if (_refusedRaw !== _rawCache) _refusedCache = new Map();
  _refusedRaw = _rawCache;
  const key = gid ? `${gid}${untagged ? '+' : ''}|${ex}` : ex;
  if (!_refusedCache.has(key)) {
    _refusedCache.set(key, gid
      ? refusedRungsFromRows(rows.filter((l) => l && (l.g === gid || (untagged && !l.g))), ex, easeStep)
      : refusedRungsFromRows(rows, ex, easeStep, _scanStored));
  }
  return /** @type {number[]} */ (_refusedCache.get(key));
}

/**
 * The rungs minus the ones he refused (within 0.5 kg). Keeps the list when fewer than
 * two rungs would remain. PURE. @param {number[]} steps @param {number[]} refused
 * @returns {number[]}
 */
export function withoutRefused(steps, refused) {
  if (!Array.isArray(steps) || !refused || !refused.length) return steps;
  const kept = steps.filter((s) => !refused.some((r) => Math.abs(r - s) <= 0.5));
  return kept.length >= 2 ? kept : steps;
}

/**
 * The increment of his machine from his rungs: the modal adjacent gap when two gaps
 * agree, else the top gap (where a climb continues). PURE. @param {number[]} rungs
 * @returns {number}
 */
export function rungStep(rungs) {
  if (!Array.isArray(rungs) || rungs.length < 2) return 0;
  const counts = new Map();
  for (let i = 1; i < rungs.length; i++) {
    const g = round05(rungs[i] - rungs[i - 1]);
    if (g > 0) counts.set(g, (counts.get(g) || 0) + 1);
  }
  let step = 0;
  let n = 0;
  for (const [g, c] of counts) if (c > n || (c === n && g < step)) { step = g; n = c; }
  return n >= 2 ? step : round05(rungs[rungs.length - 1] - rungs[rungs.length - 2]);
}
