// ══ CROWDED STATIONS (dp_crowded_station_v1) ═════════════════════════════════════
// Founder 2026-12-22: at his gym there is always a queue at the pulley. "Ocupat" pressed on
// MIN_DAYS different days in WINDOW_DAYS marks the station as crowded at that gym, and between
// two equally good lifts of the same movement the plan takes the one that does not need it
// (liftOrder.js). Nothing is excluded, there is no setting, and it wears off by itself.

import { DB } from '../db.js';
import { getExerciseMetadata } from './exerciseLibrary.js';
import { getEquipmentType } from '../config/weights.js';
import { activeGym, soleGymId } from './dp/gymProfile.js';
import { isEnabled } from '../util/featureFlags.js';

export const BUSY_STATIONS_KEY = 'dp-busy-stations';
const PENDING_KEY = 'dp-busy-pending';
const DAY_MS = 86400000;
export const WINDOW_DAYS = 42;
export const MIN_DAYS = 3;
const KEEP = 10;
const NO_GYM = '-';

// The two load ladders of pulley lifts: raises and flyes step finer on the same tower.
const PULLEY = new Set(['matrix_cable', 'light_iso_cable']);

/** All pulley lifts share one tower (a pulldown and a row have their own); any other lift is
 *  its own station. @param {string} name */
export function stationOf(name) {
  return getExerciseMetadata(name)?.equipment_type === 'cable' && PULLEY.has(getEquipmentType(name)) ? 'pulley' : name;
}

/** @returns {Record<string, Record<string, number[]>>} gym → station → times */
function read() {
  const v = /** @type {any} */ (DB.get(BUSY_STATIONS_KEY));
  return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
}

const dayOf = (/** @type {number} */ ts) => new Date(ts).toDateString();

// Counted at the end of the session: a change in the middle would make the plan compose again.
// Until then they wait under a key no plan reads (planCache.ts), so an app that dies keeps them.
/** @returns {Array<{gym: string, station: string, ts: number}>} */
function readPending() {
  const v = DB.get(PENDING_KEY);
  return Array.isArray(v) ? v : [];
}

/** "Ocupat" pressed on this lift. @param {string} name @param {number} [now] */
export function noteBusy(name, now = Date.now()) {
  DB.set(PENDING_KEY, [...readPending(), { gym: activeGym()?.id ?? NO_GYM, station: stationOf(name), ts: now }]);
}

/** Keep what was marked during the session: one time per station and day. */
export function saveBusy() {
  const pending = readPending();
  if (!pending.length) return;
  const all = { ...read() };
  for (const { gym, station, ts } of pending) {
    const times = Array.isArray(all[gym]?.[station]) ? all[gym][station] : [];
    if (times.some((t) => dayOf(t) === dayOf(ts))) continue;
    all[gym] = { ...all[gym], [station]: [...times, ts].slice(-KEEP) };
  }
  // In this order: dying in between leaves marks whose day is already counted.
  DB.set(BUSY_STATIONS_KEY, all);
  DB.set(PENDING_KEY, []);
}

/**
 * Does this lift need a station that is crowded at the active gym?
 * @param {number} nowMs @returns {((name: string) => boolean)|null} null = nothing is crowded
 */
export function crowdedLifts(nowMs) {
  const all = read();
  const here = { ...(all[activeGym()?.id ?? NO_GYM] ?? {}) };
  // Marked before his only gym was saved: the same gym (dp_crowded_first_gym_v1).
  if (soleGymId() && isEnabled('dp_crowded_first_gym_v1')) {
    for (const [station, times] of Object.entries(all[NO_GYM] ?? {})) here[station] = [...(here[station] ?? []), ...times];
  }
  const crowded = new Set(Object.entries(here)
    .filter(([, times]) => Array.isArray(times)
      && new Set(times.filter((t) => t <= nowMs && nowMs - t <= WINDOW_DAYS * DAY_MS).map(dayOf)).size >= MIN_DAYS)
    .map(([station]) => station));
  return crowded.size ? (name) => crowded.has(stationOf(name)) : null;
}
