// ══ DP LOG IDENTITY — id-migration Phase 2 read-side helpers ═══════════════════
// Extracted from dp.js (getLogs + _loggedExerciseNames) to honor the dp.js growth
// moratorium — new dp logic lives in a dp/<submodule>, never inline.
//
// THE read seam for the NAME-KEY bug class (Chest Fly→Cable Fly, Overhead Triceps
// Extension→… in the 2026-06-10 data remap): a set persisted under a HISTORICAL
// name stays in `logs` under that old `l.ex` forever (logs are append-only
// history), so once an exercise is renamed `l.ex === ex` misses it → the row is
// orphaned → the engine cold-start-INITs a lift the user has actually been doing.
// resolveExerciseName maps name/id/alias/old-name → the current canonical name.

import { resolveExerciseName } from '../exerciseLibrary.js';
import { resolveCanonical } from '../exerciseAliases.js';
import { gymEquivalentFor, activeGym } from './gymProfile.js';
import { isEnabled } from '../../util/featureFlags.js';
import { DB } from '../../db.js';
import { bodyRowsKey, withBodyRows } from './bodyAdded.js';
import { now as clockNow } from '../clock.js';

// dp_same_lift_variants_v1 (founder 2026-10-10: "lat pulldown si wide grip lat
// pulldown... sunt una si aceeasi") — library entries that are ONE lift (same machine,
// same bar, a cosmetic grip label). Audit of the 143 active lifts: this is the only
// pair; neutral grip / V-bar / close grip change the handle and stay their own.
/** @type {Readonly<Record<string, string>>} */
const SAME_LIFT = Object.freeze({ 'Wide-Grip Lat Pulldown': 'Lat Pulldown' });

/**
 * The canonical identity of an exercise for READ purposes, with the ACTIVE gym's
 * equivalences applied first (dp_gym_exercise_equivalents_v1). A gym has ONE
 * chest-press station, so whichever near-identical library entry the plan
 * prescribed, its logs describe the same machine — folding them makes the engine
 * read ONE history instead of several cold-starting fragments.
 *
 * The gym hop runs BEFORE the library resolve so the target is itself canonicalised.
 * Flag OFF / no active gym / no declared equivalence → identical to the plain
 * library resolve (byte-identical). Returns null for an unknown name, exactly like
 * resolveExerciseName, so every caller's back-compat branch is preserved.
 * @param {string|undefined} ex @returns {string|null}
 */
function canonicalIdentity(ex) {
  if (typeof ex !== 'string' || !ex) return null;
  // dp_read_memo_v1 — resolved thousands of times per plan (every stored row, every
  // transfer / deload scan), each re-reading the flags + the gym profile: kept per
  // name while the dev flags and the active gym's equivalences are the same.
  // Perf (2026-12-19, A13): inside a DB read scope the flags and the gym profile are
  // pinned reads (a DB.set moves DB.scopeGen), so they are checked once per snapshot.
  const gen = DB.scopeGen ? DB.scopeGen() : 0;
  if (gen === 0 || gen !== _idGen) {
    _idGen = gen;
    _idOn = isEnabled('dp_read_memo_v1');
    if (_idOn) {
      const flags = ['dp_same_lift_variants_v1', 'dp_gym_exercise_equivalents_v1', 'dp_read_alias_fold_v1', 'dp_library_chains_v1']
        .map((f) => (isEnabled(f) ? '1' : '0')).join('');
      const eq = activeGym()?.equivalents ?? null;
      if (flags !== _idFlags || eq !== _idEq) { _idFlags = flags; _idEq = eq; _idMemo = new Map(); }
    }
  }
  if (!_idOn) return resolveIdentity(ex);
  let c = _idMemo.get(ex);
  if (c === undefined) { c = resolveIdentity(ex); _idMemo.set(ex, c); }
  return c;
}

let _idGen = 0;
let _idOn = false;
let _idFlags = /** @type {string|null|undefined} */ (undefined);
let _idEq = /** @type {unknown} */ (undefined);
/** @type {Map<string, string|null>} */
let _idMemo = new Map();

/** @param {string} ex @returns {string|null} */
function resolveIdentity(ex) {
  if (isEnabled('dp_same_lift_variants_v1') && SAME_LIFT[ex]) ex = SAME_LIFT[ex];
  const viaGym = isEnabled('dp_gym_exercise_equivalents_v1') ? gymEquivalentFor(ex) : null;
  // dp_read_alias_fold_v1 (founder live 2026-10-01: Hammer Curl rec 8 kg for three
  // months while he curled 12-14) — the log WRITE folds explicit aliases
  // (workoutStore.logic: dp_library_chains_v1 → resolveCanonical, 'Hammer Curl' →
  // 'DB Hammer Curl Standing') but this READ seam resolved through the library only,
  // where both are real entries — so the planner's 'Hammer Curl' read two June sets
  // and never saw a single new one. Read with the same fold the write used.
  const base = isEnabled('dp_read_alias_fold_v1') && isEnabled('dp_library_chains_v1')
    ? resolveCanonical(viaGym ?? ex) : (viaGym ?? ex);
  return resolveExerciseName(base) ?? (viaGym ? viaGym : null);
}

/**
 * A predicate matching a stored log row to a query exercise by CANONICAL identity.
 * The query resolves once; a row matches when its stored `l.ex` resolves to the
 * same canonical name. The raw `===` is kept as the cheap first hop (the common
 * already-canonical case) AND as the back-compat path for an unknown query
 * (resolve null → exact match only, never a false canonical merge).
 * @param {string} ex - the query exercise (name | id | alias)
 * @returns {(l: {ex?: string}) => boolean}
 */
export function loggedRowMatcher(ex) {
  const canon = canonicalIdentity(ex);
  if (!canon) return (l) => l.ex === ex;
  // Perf (measured 2026-10-01): canonicalIdentity re-reads the dev flags + the gym
  // profile from localStorage on every call, and getLogs ran it for EVERY row (786
  // on the founder's account, ~35 getLogs per recommendation → ~200 ms). The log
  // carries ~100 distinct names: resolve each once per matcher. Same answers.
  /** @type {Map<string|undefined, string|null>} */
  const memo = new Map();
  return (l) => {
    if (l.ex === ex) return true;
    let c = memo.get(l.ex);
    if (c === undefined) { c = canonicalIdentity(l.ex); memo.set(l.ex, c); }
    return c === canon;
  };
}

/**
 * The canonical name a logged exercise should collapse to for the transfer-source
 * set (so a lift logged under a historical alias AND its current name is ONE
 * source, not a phantom duplicate that could seed from a stale-named slice).
 * Unknown name → kept as-is (a brand-new exercise stays itself).
 * @param {string} name
 * @returns {string}
 */
export function canonicalLoggedName(name) {
  return canonicalIdentity(name) ?? name;
}

// ── Phase 2b read-side: case-insensitive log-row match by CANONICAL identity ───
// stagnationDetector.weeklyProgression matches a log row by
// `l.ex.toLowerCase() === exerciseName.toLowerCase()` — the SAME stranding bug as
// getLogs (a renamed lift's old-named rows fall out of the window → false "no
// progression"). This is the matcher for that call site: the query resolves once,
// a row matches when its `l.ex` resolves to the same canonical name. The
// case-insensitive `===` is kept as the cheap first hop AND the back-compat path
// for an unknown query (resolve null → CI exact match only, never a false merge).
// @param {string} ex - the query exercise (name | id | alias)
// @returns {(rowEx: string | undefined) => boolean}
export function loggedNameMatchesCI(ex) {
  const canon = canonicalIdentity(ex);
  const lc = typeof ex === 'string' ? ex.toLowerCase() : '';
  if (!canon) return (rowEx) => typeof rowEx === 'string' && rowEx.toLowerCase() === lc;
  // Perf (2026-11-16, founder "verifica toate load timeurile"): weeklyProgression ran
  // canonicalIdentity — 5 flag reads + the gym profile — for EVERY stored row, twice
  // per lift per plan (~2.2 s of a 3.3 s compose profile on his 1155-row log). Each
  // distinct row name resolves once per matcher; same answers.
  /** @type {Map<string, string|null>} */
  const memo = new Map();
  return (rowEx) => {
    if (typeof rowEx !== 'string') return false;
    if (rowEx.toLowerCase() === lc) return true;
    let c = memo.get(rowEx);
    if (c === undefined) { c = canonicalIdentity(rowEx); memo.set(rowEx, c); }
    return c === canon;
  };
}

/**
 * Collapse a name-keyed record onto CANONICAL keys, folding entries that share a
 * canonical identity (a historical alias + the current name) into ONE under that
 * canonical name. THE Phase-2b read-side primitive for the producer maps
 * (refusal penalties, pain swaps): the engine reads ONE correct value per
 * movement even when a rename stranded part of the history under the old name.
 *
 * - Unknown keys (not in the library) keep themselves verbatim — a brand-new or
 *   off-library name is never lost (matches loggedRowMatcher's back-compat path).
 * - `combine(prev, next, key)` merges two entries colliding on the same canonical
 *   key; it is NOT called for the first entry. Caller owns the semantic
 *   (sum / max / latest-wins) and documents it at the call site.
 * - Iteration order is the source's; `combine` receives (accumulated, incoming).
 *
 * Pure given (obj, combine). Non-object input → {}.
 * @template V
 * @param {Record<string, V> | null | undefined} obj
 * @param {(prev: V, next: V, canonKey: string) => V} combine
 * @returns {Record<string, V>}
 */
export function canonicalizeNameKeyedMap(obj, combine) {
  /** @type {Record<string, V>} */
  const out = {};
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return out;
  for (const [k, v] of Object.entries(obj)) {
    const canon = canonicalLoggedName(k);
    out[canon] = canon in out ? combine(out[canon], v, canon) : v;
  }
  return out;
}

// dp_read_memo_v1 (founder 2026-10-10: "pana la cat e capul care chiar aduce
// beneficii... daca ajung la 10000000 seturi si dureaza 3 ore"). One plan on his
// account ran DP.getLogs 1453 times, each re-parsing the whole stored log (851 rows)
// and re-resolving every row's name: ~1.5 s of a ~3 s compose on a PC. The parsed
// log and each lift's matched rows are kept while the stored log, the gym profile
// and the dev flags are unchanged. Same rows, newest first.
let _memoRaw = /** @type {string|null} */ (null);
let _memoGyms = /** @type {string|null} */ (null);
let _memoFlags = /** @type {string|null} */ (null);
let _memoIdGen = /** @type {Map<string, string|null>|null} */ (null);
/** @type {Array<{ex?: string, w?: number, ts?: number}>} */
let _memoRows = [];
/** @type {Map<string, Array<{ex?: string, w?: number, ts?: number}>>} */
let _memoByEx = new Map();
/** @type {Map<unknown, Array<{ex?: string, w?: number, ts?: number}>>|null|undefined} */
let _memoGroups; // _memoRows grouped by stored name: undefined = not built yet, null = a null row

/** @param {string} k @returns {string|null} */
function _raw(k) {
  try { return typeof localStorage !== 'undefined' ? (DB.readItem ? DB.readItem(k) : localStorage.getItem(k)) : null; } catch { return null; }
}

/**
 * Every stored row of `ex` (canonical identity) with a positive load, newest first.
 * Memoized; callers must not mutate the rows. Null when nothing is stored in
 * localStorage (the caller reads through DB as before).
 * @param {string} ex @returns {ReadonlyArray<{ex?: string, w?: number, ts?: number}>|null}
 */
function _refreshRows() {
  const raw = _raw('logs');
  if (raw === null) return false;
  const gyms = _raw('dp-gyms');
  const flags = _raw('_devFlags');
  canonicalIdentity('Lat Pulldown'); // refreshes the identity memo generation
  if (raw !== _memoRaw || gyms !== _memoGyms || flags !== _memoFlags || _memoIdGen !== _idMemo) {
    _memoRaw = raw; _memoGyms = gyms; _memoFlags = flags; _memoIdGen = _idMemo; _memoByEx = new Map(); _memoGroups = undefined;
    try { const p = JSON.parse(raw || 'null'); _memoRows = Array.isArray(p) ? p : []; } catch { _memoRows = []; }
  } else {
    // Equal content, maybe a fresh copy (native storage copies on every read): keep the
    // newest reference so the next check is a pointer compare, not a 0.2 MB scan.
    _memoRaw = raw; _memoGyms = gyms; _memoFlags = flags;
  }
  return true;
}

/**
 * The whole stored log, parsed once per stored value (and re-read when the gym
 * equivalences / dev flags change — a NEW array then). Callers must not mutate it.
 * Null when nothing is stored in localStorage (the caller reads through DB).
 * @returns {ReadonlyArray<{ex?: string, w?: number, ts?: number}>|null}
 */
export function allLoggedRows() {
  return _refreshRows() ? _memoRows : null;
}

export function matchedLogs(ex) {
  if (!_refreshRows()) return null;
  // A row from when the lift was a machine is read with his weight (withBodyRows).
  const key = bodyRowsKey(ex);
  let hit = _memoByEx.get(key);
  if (!hit) {
    const matches = loggedRowMatcher(ex);
    hit = _rowsMatching(matches).filter((l) => Number.isFinite(l.w) && Number(l.w) > 0)
      .sort((a, b) => (b.ts || 0) - (a.ts || 0));
    hit = withBodyRows(ex, hit);
    _memoByEx.set(key, hit);
  }
  return hit;
}

// Perf (2026-12-19, A13): each lift's first read scanned every stored row (~60 lifts x
// ~1500 rows per cold plan). A row's match depends on its stored name alone, so the rows
// are grouped by name once per stored log (each group in the log's order) and a lift
// reads only its groups; several stored names for one lift (an alias, a gym equivalence)
// — or a null row, which the scan throws on — take the ordered full filter as before.
/** @param {(l: {ex?: string}) => boolean} matches */
function _rowsMatching(matches) {
  if (_memoGroups === undefined) {
    _memoGroups = new Map();
    for (const l of _memoRows) {
      if (l == null) { _memoGroups = null; break; }
      let g = _memoGroups.get(l.ex);
      if (!g) { g = []; _memoGroups.set(l.ex, g); }
      g.push(l);
    }
  }
  if (_memoGroups === null) return _memoRows.filter(matches);
  /** @type {Array<{ex?: string, w?: number, ts?: number}>|null} */
  let hit = null;
  for (const g of _memoGroups.values()) {
    if (!matches(/** @type {{ex?: string}} */ (g[0]))) continue;
    if (hit) return _memoRows.filter(matches);
    hit = g;
  }
  return hit ?? [];
}

const _firstRows = /** @type {WeakMap<object, Map<number, Array<{ex?: string, w?: number, ts?: number}>>>} */ (new WeakMap());

/**
 * The first n rows matchedLogs holds for ex, WITHOUT the per-row copies DP.getLogs makes,
 * for DP's read-only internal readers (return deload, capacity floors, training age, cap
 * yield). Perf (2026-12-19, A13): ~20k row copies per cold plan. Callers must never mutate
 * the rows nor hand them out. The same array each time while the log is unchanged: what the
 * readers keep by array (withoutFinishers, withoutOneOffTop) is then worked out once. Null when the memo is off / nothing is stored (the caller
 * then reads DP.getLogs). @param {string} ex @param {number} n
 */
export function readOnlyLogs(ex, n) {
  const memo = isEnabled('dp_read_memo_v1') ? matchedLogs(ex) : null;
  if (!memo) return null;
  let cut = _firstRows.get(memo);
  if (!cut) _firstRows.set(memo, cut = new Map());
  let rows = cut.get(n);
  if (!rows) cut.set(n, rows = memo.slice(0, n));
  return rows;
}

let _namesKey = /** @type {string|null} */ (null);
let _namesIdMemo = /** @type {Map<string, string|null>|null} */ (null);
let _names = /** @type {string[]} */ ([]);

/**
 * Canonical names of every lift with a positive logged load (dp_read_memo_v1) — the
 * transfer / return-deload scans asked for it per exercise, each re-parsing the log.
 * Memoized while the stored log and the name resolution are unchanged; null when
 * nothing is stored in localStorage (the caller reads through DB). A fresh copy.
 * @returns {string[]|null}
 */
export function loggedExerciseNames() {
  const raw = _raw('logs');
  if (raw === null) return null;
  canonicalIdentity('Lat Pulldown'); // refreshes the identity memo generation
  if (raw !== _namesKey || _namesIdMemo !== _idMemo) {
    _namesKey = raw; _namesIdMemo = _idMemo;
    /** @type {Set<string>} */
    const names = new Set();
    let rows = [];
    try { const p = JSON.parse(raw); rows = Array.isArray(p) ? p : []; } catch { rows = []; }
    for (const l of rows) { if (l && l.ex && l.w) names.add(canonicalLoggedName(l.ex)); }
    _names = [...names];
  } else {
    _namesKey = raw; // equal content: adopt the newest reference (see _refreshRows)
  }
  return [..._names];
}

/**
 * Top load of each of the newest `n` sessions, from newest-first SET rows (one row per set:
 * the first three rows are usually one session). Session id, else the date, keys a session;
 * a row with neither stands alone.
 * @param {ReadonlyArray<{w?: number, session?: number, date?: string, ts?: number}>} rows
 * @param {number} n
 * @returns {number[]}
 */
export function lastSessionTops(rows, n) {
  const tops = new Map();
  rows.forEach((r, i) => {
    const key = r.session ?? r.date ?? (Number(r.ts) > 0 ? new Date(Number(r.ts)).toDateString() : -1 - i);
    if (tops.size === n && !tops.has(key)) return;
    tops.set(key, Math.max(tops.get(key) ?? 0, r.w ?? 0));
  });
  return [...tops.values()];
}

/**
 * dp_rep_progress_v1 — more work at the same top load is progress: 10/9/8 → 10/10/8 → 10/10/9
 * read as a stall, because only the top loads were compared. True when the newest of the last
 * `n` sessions beats the oldest without falling back from the one before it. Heaviest sets
 * first, set for set, each by its estimated max, so 80/80/75 beats 80/75/75 and growing back-off
 * sets count. Two sessions are compared on the sets both have: an extra set, however long, is no
 * progress, and a day cut to one set hides nothing. Calibration sets are not work.
 * @param {ReadonlyArray<{w?: number, reps?: number|string, session?: number, date?: string, ts?: number, calibration?: boolean}>} rows newest first
 * @param {number} n
 */
export function repsRising(rows, n) {
  if (new Set(lastSessionTops(rows, n)).size !== 1) return false;
  /** @type {Map<unknown, Array<{w: number, max: number}>>} */
  const bySession = new Map();
  rows.forEach((r, i) => {
    const key = r.session ?? r.date ?? (Number(r.ts) > 0 ? new Date(Number(r.ts)).toDateString() : -1 - i);
    if (bySession.size === n && !bySession.has(key)) return;
    if (!bySession.has(key)) bySession.set(key, []);
    // Past 20 reps the estimate says endurance, not strength.
    const reps = Math.min(20, parseInt(String(r.reps), 10));
    const w = Number(r.w);
    if (reps > 0 && w > 0 && !r.calibration) bySession.get(key)?.push({ w, max: w * (1 + reps / 30) });
  });
  const days = [...bySession.values()].map((d) => d.sort((a, b) => b.w - a.w || b.max - a.max).map((x) => x.max));
  const newest = days[0];
  if (!newest || days.length < n || days.some((d) => !d.length)) return false;
  /** The newest session minus another, on the sets both have. @param {number[]} other */
  const gain = (other) => {
    const shared = Math.min(newest.length, other.length);
    return newest.slice(0, shared).reduce((sum, v, x) => sum + v - (other[x] ?? 0), 0);
  };
  return gain(days[n - 1] ?? newest) > 0.01 && gain(days[1] ?? newest) > -0.01;
}

/**
 * dp_extra_sets_per_plateau_v1 — the "+1 set" step of a plateau is remembered by the
 * load it was taken at, so the next plateau, at another load, starts from +1 set again
 * instead of jumping straight to the drop set. Off: the old flag that never reset.
 * dp_plateau_step_done_v1 — the step is only taken once he trained after it was first offered
 * (`at`). Opening the plan twice used to jump from +1 set to the drop set, so a bare load, saved
 * by merely showing the plan, proves nothing: the step is offered once more.
 * @param {unknown} stored the ex-extra-sets-<ex> value @param {number} lastW the plateau (session top) load
 * @param {number} [newestTs] his newest set of the lift
 */
export function plateauExtraSets(stored, lastW, newestTs = 0) {
  if (!isEnabled('dp_extra_sets_per_plateau_v1')) return /** @type {number} */ (stored) || 0;
  if (isEnabled('dp_plateau_step_done_v1')) {
    const step = /** @type {any} */ (stored);
    return step?.w === lastW && newestTs > step.at ? 1 : 0;
  }
  return typeof stored === 'number' && stored > 0 && stored === lastW ? 1 : 0;
}

/** Remember when the "+1 set" step was first offered for this plateau. @param {string} ex @param {number} plateauW */
export function offerPlateauSet(ex, plateauW) {
  const key = `ex-extra-sets-${ex}`;
  if (!isEnabled('dp_extra_sets_per_plateau_v1')) DB.set(key, 1);
  else if (!isEnabled('dp_plateau_step_done_v1')) DB.set(key, plateauW);
  else if (/** @type {any} */ (DB.get(key))?.w !== plateauW) DB.set(key, { w: plateauW, at: clockNow() });
}
