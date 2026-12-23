// ══ FAILED LOAD — what follows a set he could not lift ═══════════════════════════
// Pure; dp.js feeds the ladder and the strength helpers.

import { recentSessionRows, loneTopSet } from './baseLookback.js';
import { repsReachedAt } from './followRecent.js';
import { scopedGymId } from './gymProfile.js';
import { isEnabled } from '../../util/featureFlags.js';

const repsOf = (/** @type {any} */ l) => parseInt(String(l?.reps), 10) || 0;

/** Done at most this share of the target = the set failed, not just hard. */
const FAILED_SHARE = 0.6;

/**
 * dp_failed_set_lighten_v1 (2026-12-22, probe edge1222) — the next set after a hard set that
 * fell short at the load it was prescribed. 72 kg x 3 of 8 was followed by 72 again, while a
 * set that only felt hard was lightened: a failed one goes down to the load it says he can do
 * for the target. On the lightest pin there is nothing to drop to: ask for the reps he did.
 * @param {{ kg: number, recKg: number, reps: number|null, recReps: number, rpe: number }} s
 * @param {{ prev: (kg: number) => number, ableKg: (kg: number, reps: number) => number, t: (key: string, vars: object) => string }} h
 * @returns {{ adjust: boolean, dir: string, newKg?: number, newReps?: number, holdKg?: number, msg: string } | null}
 */
export function failedSetTarget({ kg, recKg, reps, recReps, rpe }, { prev, ableKg, t }) {
  if (!(rpe >= 9.5) || !reps || !(reps < recReps) || Math.abs(kg - recKg) > 1e-9) return null;
  const oneStep = prev(kg);
  if (!(oneStep < kg)) return { adjust: true, dir: 'down', newReps: reps, holdKg: kg, msg: t('workout.adjust.greuReps', { reps }) };
  if (reps > FAILED_SHARE * recReps) return null; // hard, not failed: the one-pin ease below
  const able = ableKg(kg, reps);
  const newKg = able > 0 ? Math.min(oneStep, able) : oneStep;
  return { adjust: true, dir: 'down', newKg, msg: t('workout.adjust.greuWeight', { kg: newKg }) };
}

/** A failed pin stays out this long, unless his recent sets earn it earlier. */
const WINDOW_MS = 45 * 86400000;
/** Never this many reps there, the last ones hard: he could not lift it (a planned triple is fine). */
const FAILED_REPS = 4;
/** Estimated reps that make the pin worth trying again. */
const READY_REPS = 5;
/** The lighter pin's reps grow to here at most (past the usual range). */
const MAX_REPS = 25;

/**
 * dp_failed_load_hold_v1 (2026-12-22, probe edge1222) — a machine with far-apart pins (9 / 16
 * kg) and a light lifter: 16 kg came out as 1 hard rep, 9 kg as 15 easy ones. The easy sets
 * read as "climb to your real level", the only pin above is 16, so nearly every session opened
 * with "16 kg x 2" and failed, for months. A pin he failed comes back when his recent sets say
 * he can do a real set there; until then the lighter pin earns more reps.
 * @param {Array<any>} rows newest-first SET rows of the lift
 * @param {number} kg the load about to be prescribed
 * @param {{ now: number, rMin: number, rirOf: (rpe: number) => number, prev: (kg: number) => number }} o
 * @returns {{ kg: number, reps: number, failedKg: number } | null} null → prescribe `kg`
 */
export function holdBelowFailed(rows, kg, { now, rMin, rirOf, prev }) {
  const recent = (Array.isArray(rows) ? rows : []).filter((l) => now - Number(l.ts) <= WINDOW_MS && Number(l.w) > 0 && repsOf(l) > 0);
  const best = (/** @type {number} */ w) => Math.max(0, ...recent.filter((l) => Math.abs(Number(l.w) - w) <= 0.25).map(repsOf));
  const failed = recent.filter((l) => Number(l.rpe) >= 8.5 && best(Number(l.w)) < Math.min(FAILED_REPS, rMin)).map((l) => Number(l.w));
  if (!failed.length) return null;
  // Uncapped Epley: the engine's own stops at 12 reps, so a light pin could never earn the next one.
  const max = Math.max(0, ...recentSessionRows(recent).map((l) => Number(l.w) * (1 + (repsOf(l) + rirOf(Number(l.rpe) || 7)) / 30)));
  const repsAt = (/** @type {number} */ w) => 30 * (max / w - 1);
  let to = kg;
  while (failed.some((w) => w <= to + 0.25) && repsAt(to) < Math.min(READY_REPS, rMin)) {
    const down = prev(to);
    if (!(down > 0 && down < to)) break;
    to = down;
  }
  if (!(to < kg)) return null;
  const reps = Math.max(repsReachedAt(recent, to) + 1, Math.min(rMin, Math.floor(repsAt(to)) - 1));
  return { kg: to, reps: Math.min(MAX_REPS, Math.max(1, reps)), failedKg: kg };
}

/**
 * dp_light_pin_keeps_reps_v1 - the load is already the pin under a failed one: same growing reps.
 * @param {any} result @param {Array<any>} rows @param {Parameters<typeof holdBelowFailed>[2] & { next?: (kg: number) => number }} o
 */
function holdAtLightPin(result, rows, o) {
  // Who trains with triples keeps them.
  const up = o.next && o.rMin >= READY_REPS ? o.next(result.kg) : 0;
  const hold = up > result.kg ? holdBelowFailed(rows, up, o) : null;
  return hold && Math.abs(hold.kg - result.kg) <= 0.01 && hold.reps > result.repsTarget ? hold : null;
}

/** holdBelowFailed onto the recommendation. @param {any} result @param {Array<any>} rows @param {Parameters<typeof holdAtLightPin>[2]} o */
export function holdFailedPin(result, rows, o) {
  const hold = holdBelowFailed(rows, result.kg, o)
    ?? (isEnabled('dp_light_pin_keeps_reps_v1') ? holdAtLightPin(result, rows, o) : null);
  if (!hold) return;
  Object.assign(result, {
    kg: hold.kg, repsTarget: hold.reps, status: 'CONSOLIDATE', statusColor: 'var(--accent)', statusLabel: '🟡 Consolidam',
    progressionNote: `${hold.failedKg} kg a fost prea greu · ramanem la ${hold.kg} kg si tintim ${hold.reps} reps.`,
  });
}

/** Sessions the shortfall is remembered for: as long as the capacity floors look back. */
const SHORT_SESSIONS = 3;

/**
 * dp_hard_load_follow_v1 (founder 2026-12-22) — his last session was hard and under what was
 * asked (a lighter load, or too few reps), yet the best of his last three sessions lifted the
 * next load above it again: asked 80, he did 72.5 x 8 hard, next time 80. The load he really
 * worked with: the heaviest one of the session that did not simply fail. It stays the limit
 * while the sessions since the shortfall are hard too; one that was not hard ends it.
 * @param {Array<any>} rows newest-first SET rows of the lift @param {number} rMin
 * @returns {number} 0 = no limit
 */
export function workedAfterHard(rows, rMin) {
  const gym = scopedGymId();
  const lone = loneTopSet(rows);
  /** @type {Map<unknown, any[]>} */
  const sessions = new Map();
  for (const l of rows) {
    if (l === lone || l.calibration === true || !(repsOf(l) > 0) || (gym && l.g && l.g !== gym)) continue;
    const key = l.session ?? l.date ?? Math.floor(Number(l.ts) / 86400000);
    sessions.set(key, [...(sessions.get(key) ?? []), l]);
  }
  const hard = (/** @type {any} */ l) => Number(l.rpe) >= 8.5;
  let limit = 0;
  for (const sets of [...sessions.values()].slice(0, SHORT_SESSIONS)) {
    if (sets.length < 2) return 0; // one set may be a warm-up
    const real = sets.filter((l) => !hard(l) || repsOf(l) > FAILED_SHARE * Math.min(rMin, 8));
    const worked = Math.max(...(real.length ? real : sets).map((l) => Number(l.w)));
    // A heavier try of his own that failed says nothing about the load that was asked.
    const top = sets.filter((l) => Number(l.w) >= worked - 0.25 && Number(l.w) <= Math.max(worked, Number(l.rk) || 0) + 0.25);
    if (!top.some(hard) || top.some((l) => Number(l.rpe) <= 6.5)) return 0;
    limit = limit || worked;
    if (sets.some((l) => Number(l.rk) > worked + 0.25) || top.some((l) => hard(l) && repsOf(l) < rMin)) return limit;
  }
  return 0;
}

/**
 * workedAfterHard onto the recommendation: down to the lightest pin that is not under it.
 * @param {any} result @param {Array<any>} rows
 * @param {{ rMin: number, rMax: number, prev: (kg: number) => number }} o
 */
export function holdWorkedLoad(result, rows, { rMin, rMax, prev }) {
  const worked = workedAfterHard(rows, rMin);
  if (!worked) return;
  let to = result.kg;
  let above = to;
  for (let down = prev(to); down < to && down >= worked - 0.01; down = prev(to)) { above = to; to = down; }
  if (!(to < result.kg)) return;
  // The range filled at that load earns its next pin, hard or not.
  if (result.status === 'INCREASE') { result.kg = above; return; }
  const reps = Math.min(rMax, Math.max(rMin, repsReachedAt(rows, to)));
  Object.assign(result, {
    kg: to, repsTarget: reps, status: 'CONSOLIDATE', statusColor: 'var(--accent)', statusLabel: '🟡 Consolidam',
    progressionNote: `Ultima sesiune a fost grea · ramanem la ${to} kg si tintim ${reps} reps.`,
  });
}
