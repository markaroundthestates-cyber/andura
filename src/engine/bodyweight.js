// The user's real body weight for the engine: his newest weigh-in, else the onboarding
// weight, else 0. The old `weights` key has no writer any more, so every account was
// capped as the sample user's 111.4 kg (found on the founder's account, 78 kg, 2026-12-20).
// Reads the stored value each time (no module state that could outlive a logout); the
// parse is kept per stored string.

import { DB } from '../db.js';
import { getUserConfig } from '../config/user.js';
import { isEnabled } from '../util/featureFlags.js';

const PROGRESS_KEY = 'wv2-progres-store';
const ONBOARDING_KEY = 'wv2-onboarding-store';

/** @type {Map<string, {raw: string|null, kg: number}>} */
const memo = new Map();

/** @param {string} key @param {(state: any) => number} pick @returns {number} */
function read(key, pick) {
  let raw = null;
  try { raw = localStorage.getItem(key); } catch { return 0; }
  const hit = memo.get(key);
  if (hit && hit.raw === raw) return hit.kg;
  let kg = 0;
  try { kg = Number(pick(JSON.parse(raw ?? 'null')?.state)); } catch { kg = 0; }
  kg = Number.isFinite(kg) && kg > 0 ? kg : 0;
  memo.set(key, { raw, kg });
  return kg;
}

/** @returns {number} */
export function loggedBodyweightKg() {
  return read(PROGRESS_KEY, (s) => {
    const log = Array.isArray(s?.weightLog) ? s.weightLog : [];
    return log.reduce((/** @type {any} */ m, /** @type {any} */ e) => (Number(e?.kg) > 0 && (!m || e.date > m.date) ? e : m), null)?.kg;
  }) || read(ONBOARDING_KEY, (s) => s?.data?.weight);
}

/** @type {{ raw: string|null, rows: Array<{ date: string, kg: number, saved: number }> }} */
let weighIns = { raw: null, rows: [] };

/**
 * When a weigh-in came into the app. Health Connect brings a day once it is over and stamps it
 * with that day's midnight (healthInbox.ts).
 * @param {string} date @param {any} stamp @returns {number}
 */
function savedAt(date, stamp) {
  const day = Date.parse(`${date.slice(0, 10)}T00:00:00`);
  return stamp >= day && stamp < day + 1000 ? day + 86400000 : Number(stamp) || day;
}

/**
 * The weight a set of `ts` was logged with: the newest weigh-in saved by then, else onboarding.
 * One saved later made the difference a plate: 84 in the morning, 81 that evening, +3 kg. A day
 * written over since (typed again, a file imported) also counts with what it held before (`was`).
 * @param {number} ts @returns {number}
 */
export function loggedBodyweightAt(ts) {
  let raw = null;
  try { raw = localStorage.getItem(PROGRESS_KEY); } catch { return 0; }
  if (raw !== weighIns.raw) {
    /** @type {any} */
    let log = null;
    try { log = JSON.parse(raw ?? 'null')?.state?.weightLog; } catch { log = null; }
    weighIns = { raw, rows: (Array.isArray(log) ? log : []).filter((e) => typeof e?.date === 'string')
      .flatMap((e) => [...(Array.isArray(e.was) ? e.was : []), { kg: e.kg, ts: e.editedAt ?? e.ts }]
        .map((/** @type {any} */ v) => ({ date: e.date, kg: Number(v?.kg), saved: savedAt(e.date, v?.ts) })))
      .filter((e) => e.kg > 0).sort((a, b) => a.date.localeCompare(b.date)) };
  }
  const { rows } = weighIns;
  if (!rows.length || !Number.isFinite(ts)) return loggedBodyweightKg();
  return rows.filter((e) => e.saved <= ts).pop()?.kg ?? (read(ONBOARDING_KEY, (s) => s?.data?.weight) || Number(rows[0]?.kg));
}

/** A field of his onboarding profile, undefined when not told. @param {string} field @returns {any} */
export function onboardingValue(field) {
  try { return JSON.parse(localStorage.getItem(ONBOARDING_KEY) ?? 'null')?.state?.data?.[field] ?? undefined; } catch { return undefined; }
}

/** dp_real_bodyweight_v1; the old `weights` key / sample config stay as the fallback. @returns {number} */
export function engineBodyweightKg() {
  const real = isEnabled('dp_real_bodyweight_v1') ? loggedBodyweightKg() : 0;
  if (real > 0) return real;
  const ws = /** @type {Record<string, unknown>} */ (DB.get('weights')) || {};
  const last = Object.keys(ws).sort((a, b) => a.localeCompare(b)).pop();
  const w = last !== undefined ? Number(ws[last]) : NaN;
  if (Number.isFinite(w) && w > 0) return w;
  const bio = getUserConfig()?.bio;
  const start = Number(bio?.startKg ?? bio?.currentKgFallback);
  return Number.isFinite(start) && start > 0 ? start : 0;
}
