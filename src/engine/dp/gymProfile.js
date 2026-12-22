// ══ GYM PROFILE — per-gym curated equipment stacks (founder changed gyms 2026-07-02) ══
// The coach was anchored to the founder's OLD gym in THREE places (realMachineStacks
// STACK_BY_NAME, the *_daniel equipmentTemplates seeds, and the learned-from-logs
// ladder), so at a NEW gym it snapped recs onto trepte the machine does not have →
// "presupune ca pot mai putin decat pot" (under-prescribe). This is the per-GYM
// AUTHORITATIVE source the whole ladder stack was designed to eventually have —
// snapToLadder's `curatedSteps` "photo, future seam" that WINS over matched templates:
// a named gym whose per-equipment-type stacks the user MEASURED. The ACTIVE gym's stack
// wins OUTRIGHT over the learned ladder + founder seed + generic (ground truth, not
// inference), so a rec snaps to a REAL rung from session ONE at the new gym — zero
// learning lag, no old-gym pollution.
//
// Stored per EQUIPMENT TYPE (not per exercise) so ONE "dumbbell" / "matrix_cable"
// stack covers every lift on that station (keys mirror config/weights.js
// EQUIPMENT_WEIGHTS). config/weights.js resolves engineName → equipType and consults
// activeGymStepsForType at the TOP of roundToEquipmentWeight (behind
// dp_active_gym_ladder_v1). No gym / no active gym / no stack for the type / flag off /
// bad input → null → byte-identical (existing user-ladder → founder-seed → generic chain).
//
// Synced per-UID (dp-gyms in SYNC_KEYS — a structured object, NOT name-keyed). PURE
// reads (single DB.get) + quota-guarded writes (DB.set) mirroring saveLearnedStep.

import { DB } from '../../db.js';
import { isEnabled } from '../../util/featureFlags.js';

export const GYMS_KEY = 'dp-gyms';

/** @typedef {{ id:string, name:string, stacks: Record<string, number[]>, equivalents?: Record<string,string>, labels?: Record<string,string> }} Gym */
/** @typedef {{ activeId: string|null, gyms: Record<string, Gym> }} GymsState */

/** Defensive-parsed whole state (never throws; bad shape → empty). @returns {GymsState} */
export function getGymsState() {
  const raw = /** @type {any} */ (DB.get(GYMS_KEY));
  const s = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  const gyms = (s.gyms && typeof s.gyms === 'object' && !Array.isArray(s.gyms)) ? s.gyms : {};
  const activeId = (typeof s.activeId === 'string' && gyms[s.activeId]) ? s.activeId : null;
  return { activeId, gyms };
}

// dp_read_memo_v1 (2026-10-10) — every equivalence / rung lookup reads the active gym:
// ~140k parses of the stored profile per plan on the founder's account. Parsed once
// per stored value; callers only read it.
let _activeRaw = /** @type {string|null|undefined} */ (undefined);
let _activeMemo = /** @type {Gym|null} */ (null);

let _scopeRaw = /** @type {string|null|undefined} */ (undefined);
let _scopeMemo = /** @type {string|null} */ (null);
let _soleMemo = /** @type {string|null} */ (null);

/**
 * dp_gym_scoped_rungs_v1 (Codex audit 12-15, weight #5) — the active gym's id when he has
 * 2+ gyms (a load logged at the other one is that machine's rung), else null: with one
 * gym every row is this gym's. Memoized on the stored value. @returns {string|null}
 */
export function scopedGymId() {
  let raw = null;
  try { raw = typeof localStorage !== 'undefined' ? (DB.readItem ? DB.readItem(GYMS_KEY) : localStorage.getItem(GYMS_KEY)) : null; } catch { raw = null; }
  if (raw === _scopeRaw) { _scopeRaw = raw; return _scopeMemo; } // newest reference: pointer compare next time
  _scopeRaw = raw;
  const { activeId, gyms } = getGymsState();
  _scopeMemo = activeId && Object.keys(gyms).length >= 2 ? activeId : null;
  _soleMemo = activeId && Object.keys(gyms).length === 1 ? activeId : null;
  return _scopeMemo;
}

/**
 * dp_gym_deleted_rows_v1 (Codex fix-review 12-16 ww #7) — the active gym's id when it is the
 * ONLY gym left: rows tagged with another (deleted) gym are not its rungs, untagged rows
 * (logged before the tag) still are. Memoized with scopedGymId. @returns {string|null}
 */
export function soleGymId() {
  if (!isEnabled('dp_gym_deleted_rows_v1')) return null;
  scopedGymId();
  return _soleMemo;
}

/** The active gym, or null. @returns {Gym|null} */
export function activeGym() {
  if (isEnabled('dp_read_memo_v1')) {
    let raw = null;
    try { raw = typeof localStorage !== 'undefined' ? (DB.readItem ? DB.readItem(GYMS_KEY) : localStorage.getItem(GYMS_KEY)) : null; } catch { raw = null; }
    if (raw !== null && raw === _activeRaw) { _activeRaw = raw; return _activeMemo; } // newest reference
    _activeRaw = raw;
    const { activeId, gyms } = getGymsState();
    _activeMemo = activeId ? (gyms[activeId] || null) : null;
    return _activeMemo;
  }
  const { activeId, gyms } = getGymsState();
  return activeId ? (gyms[activeId] || null) : null;
}

// ── Per-gym exercise EQUIVALENCE (founder live 2026-08-28) ───────────────────
// The library carries several near-identical machine entries (Converging Chest
// Press / Flat Chest Press Machine; Cable Fly / Pec Deck / Cable Fly / Cable Pec
// Deck). A gym has ONE such station, so whichever entry the plan prescribes, the
// user walks to the same machine — but the engine keys history per ENTRY, so the
// history SPLITS and each identity cold-starts on its own. Founder's real logs:
// his chest press split 15 sets / 6 sets across two names, his pec fly split
// 15 / 21 / 3 across three, with the fly identities disagreeing 23 kg vs 60 kg
// on the SAME machine (that is the "rec 12 kg when I proved 55" report).
//
// The merge MUST be per-gym: globally a cable fly really is a different exercise
// from a pec deck. Here it means "at MY gym these prescriptions land on one
// station", so reads collapse onto one identity. Writes are untouched (logs stay
// append-only under whatever name was prescribed) → fully reversible.
/**
 * The canonical engine name this gym folds `engineName` into, or null when the
 * active gym declares no equivalence for it. One hop only (a map pointing at
 * another key is NOT followed) so a malformed cycle can never spin. PURE.
 * @param {string} engineName @returns {string|null}
 */
export function gymEquivalentFor(engineName) {
  if (typeof engineName !== 'string' || !engineName) return null;
  const g = activeGym();
  const map = g && g.equivalents;
  if (!map || typeof map !== 'object' || Array.isArray(map)) return null;
  const to = map[engineName];
  if (typeof to !== 'string' || !to || to === engineName) return null;
  return to;
}

/**
 * Prescribe a session ON the active gym's stations (founder live 2026-10-01: the
 * equivalence folded the READS, but the plan still named the library entry — his
 * Push day said "Cable Fly" and snapped it to the cable stack (59x12) while the
 * station he walks to is the pec deck he logs at 57-60). A slot the gym declares
 * equivalent is renamed to its target, so display, rung snap and the logs it
 * writes all belong to the one machine. A rename that would repeat a name already
 * in the session is skipped (two slots stay two entries). No map → same array.
 * @template {{name: string}} T @param {ReadonlyArray<T>} exercises
 * @param {(name: string) => boolean} [allowed] a station he excluded, refuses or that hurts is no target
 * @returns {ReadonlyArray<T>}
 */
export function onGymStations(exercises, allowed) {
  const g = activeGym();
  const map = g && g.equivalents;
  if (!Array.isArray(exercises) || !map || typeof map !== 'object' || Array.isArray(map) || !Object.keys(map).length) return exercises;
  const names = new Set(exercises.map((e) => e && e.name));
  return exercises.map((e) => {
    const to = e && gymEquivalentFor(e.name);
    if (!to || names.has(to) || (allowed && !allowed(to))) return e;
    names.add(to);
    return { ...e, name: to };
  });
}

/**
 * The ACTIVE gym's sorted clean rungs for one equipment type, or null when none.
 * PURE (single DB read). Bad/empty/no-active-gym → null so the caller keeps its
 * existing ladder (byte-identical). @param {string} equipType @returns {number[]|null}
 */
export function activeGymStepsForType(equipType) {
  if (typeof equipType !== 'string' || !equipType) return null;
  const g = activeGym();
  if (!g || !g.stacks || typeof g.stacks !== 'object') return null;
  const raw = g.stacks[equipType];
  if (!Array.isArray(raw)) return null;
  const clean = [...new Set(
    raw.map((x) => Number(x)).filter((x) => Number.isFinite(x) && x > 0),
  )].sort((a, b) => a - b);
  return clean.length >= 1 ? clean : null;
}

// ── Mutations (UI: Setari "Sala mea") — additive + quota-guarded ──────────────
/** Persist the whole state. @param {GymsState} state @returns {{ok:boolean,error?:string}} */
function _save(state) {
  const res = DB.set(GYMS_KEY, state);
  return res && res.ok === false ? res : { ok: true };
}

/**
 * Add or replace a gym (by id); first gym added becomes active automatically.
 * @param {Gym} gym @returns {{ok:boolean,error?:string}}
 */
export function upsertGym(gym) {
  if (!gym || typeof gym.id !== 'string' || !gym.id) return { ok: false, error: 'bad_id' };
  const state = getGymsState();
  state.gyms[gym.id] = {
    id: gym.id,
    name: typeof gym.name === 'string' && gym.name ? gym.name : gym.id,
    stacks: (gym.stacks && typeof gym.stacks === 'object' && !Array.isArray(gym.stacks)) ? gym.stacks : {},
  };
  if (!state.activeId) state.activeId = gym.id;
  return _save(state);
}

/** Set the active gym. @param {string} id @returns {{ok:boolean,error?:string}} */
export function setActiveGym(id) {
  const state = getGymsState();
  if (typeof id !== 'string' || !state.gyms[id]) return { ok: false, error: 'unknown_gym' };
  state.activeId = id;
  return _save(state);
}

/**
 * Set (or clear, with an empty list) the stack for one equipment type on a gym.
 * @param {string} id @param {string} equipType @param {ReadonlyArray<number>} steps
 * @returns {{ok:boolean,error?:string}}
 */
export function setGymStack(id, equipType, steps) {
  const state = getGymsState();
  if (typeof id !== 'string' || !state.gyms[id]) return { ok: false, error: 'unknown_gym' };
  if (typeof equipType !== 'string' || !equipType) return { ok: false, error: 'bad_type' };
  const clean = [...new Set(
    (Array.isArray(steps) ? steps : []).map((x) => Number(x)).filter((x) => Number.isFinite(x) && x > 0),
  )].sort((a, b) => a - b);
  if (clean.length) state.gyms[id].stacks[equipType] = clean;
  else delete state.gyms[id].stacks[equipType];
  return _save(state);
}

/**
 * Declare (or clear, with an empty `toName`) that two library entries are the SAME
 * physical station at this gym, so their split histories read as one identity.
 * Rejects a self-map and any target that is itself mapped, keeping the map a flat
 * one-hop relation (gymEquivalentFor never follows chains).
 * @param {string} id @param {string} fromName @param {string} [toName]
 * @returns {{ok:boolean,error?:string}}
 */
export function setGymEquivalent(id, fromName, toName) {
  const state = getGymsState();
  if (typeof id !== 'string' || !state.gyms[id]) return { ok: false, error: 'unknown_gym' };
  if (typeof fromName !== 'string' || !fromName) return { ok: false, error: 'bad_name' };
  const gym = state.gyms[id];
  const map = (gym.equivalents && typeof gym.equivalents === 'object' && !Array.isArray(gym.equivalents))
    ? gym.equivalents
    : {};
  if (typeof toName === 'string' && toName && toName !== fromName) {
    if (map[toName]) return { ok: false, error: 'target_is_mapped' }; // no chains
    map[fromName] = toName;
  } else {
    delete map[fromName];
  }
  if (Object.keys(map).length) gym.equivalents = map;
  else delete gym.equivalents;
  return _save(state);
}

/** Longest machine name kept (one line on the phone). */
export const GYM_LABEL_MAX = 40;

/**
 * What the active gym calls this exercise's machine (founder 2026-12-22: "Chest Fly" is
 * the M-Torture pec deck at his gym), or null. Display only: logs keep the engine name.
 * @param {string} engineName @returns {string|null}
 */
export function gymLabelFor(engineName) {
  const map = activeGym()?.labels;
  if (!map || typeof map !== 'object' || Array.isArray(map)) return null;
  const label = Object.prototype.hasOwnProperty.call(map, engineName) ? map[engineName] : null;
  return typeof label === 'string' && label ? label : null;
}

/**
 * Name (or clear, with an empty `label`) the machine an exercise is done on at this gym.
 * @param {string} id @param {string} engineName @param {string} [label]
 * @returns {{ok:boolean,error?:string}}
 */
export function setGymLabel(id, engineName, label) {
  const state = getGymsState();
  if (typeof id !== 'string' || !state.gyms[id]) return { ok: false, error: 'unknown_gym' };
  if (typeof engineName !== 'string' || !engineName) return { ok: false, error: 'bad_name' };
  const gym = state.gyms[id];
  const map = (gym.labels && typeof gym.labels === 'object' && !Array.isArray(gym.labels)) ? gym.labels : {};
  const clean = typeof label === 'string' ? label.replace(/\s+/g, ' ').trim().slice(0, GYM_LABEL_MAX).trim() : '';
  if (clean) map[engineName] = clean;
  else delete map[engineName];
  if (Object.keys(map).length) gym.labels = map;
  else delete gym.labels;
  return _save(state);
}

/** Remove a gym (re-points active to any remaining gym). @param {string} id */
export function removeGym(id) {
  const state = getGymsState();
  if (typeof id !== 'string' || !state.gyms[id]) return { ok: false, error: 'unknown_gym' };
  delete state.gyms[id];
  if (state.activeId === id) {
    const rest = Object.keys(state.gyms);
    state.activeId = rest.length ? rest[0] : null;
  }
  return _save(state);
}
