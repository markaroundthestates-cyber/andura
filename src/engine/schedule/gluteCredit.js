// ══ GLUTE CREDIT (dp_glute_squat_credit_v1, founder 2026-12-22) ══════════════════
// Squats, lunges and hinges train the glutes, but the weekly glute minimum counted direct
// work only: 5 squat + 4 RDL sets still asked for all 6 glute sets on top. Each such set now
// counts as SECONDARY_SET_CREDIT (0.5) of a glute set: the glutes extend the hip under the
// full load, but the quads or hamstrings end the set, so it is the usual half credit of a
// synergist. At least half of the need stays direct (hip thrust, kickback: the shortened
// range a squat never loads). Only the glute need moves; quads and hamstrings keep theirs.
// The callers skip it when the glutes are the user's focus. Pure.

import { getExerciseMetadata } from '../exerciseLibrary.js';
import { isEnabled } from '../../util/featureFlags.js';
import { SECONDARY_SET_CREDIT } from './intraWeekVolume.js';

const GLUTES = 'fese';
const HIP_LOADED_RE = /squat|lunge|deadlift|\brdl\b|good.?morning|step.?up/i;
const NOT_HIP_RE = /sissy|bodyweight/i;

/** Glute sets one set of this lift is worth (0 for a direct glute lift or anything else). @param {string} name */
export function gluteShare(name) {
  if (!isEnabled('dp_glute_squat_credit_v1') || !HIP_LOADED_RE.test(name) || NOT_HIP_RE.test(name)) return 0;
  const g = getExerciseMetadata(name)?.muscle_target_primary;
  return g === 'picioare-quads' || g === 'picioare-hamstrings' ? SECONDARY_SET_CREDIT : 0;
}

/** @param {ReadonlyArray<{name: string, engineName?: string, sets: number}>} rows */
const creditOf = (rows) => rows.reduce((n, e) => n + gluteShare(e.engineName ?? e.name) * (Number(e.sets) || 0), 0);

/**
 * Direct glute sets still needed once these rows' squats and hinges are counted.
 * @param {number} need @param {ReadonlyArray<{name: string, engineName?: string, sets: number}>} rows
 */
export function directGluteNeed(need, rows) {
  return Math.min(need, Math.max(Math.ceil(need / 2), Math.ceil(need - creditOf(rows))));
}

/**
 * Today's per-group needs with the glute one credited. Same object when nothing changes.
 * @template {Record<string, number>} T
 * @param {T} needs @param {ReadonlyArray<{name: string, engineName?: string, sets: number}>} rows @returns {T}
 */
export function withGluteCredit(needs, rows) {
  const need = needs[GLUTES] ?? 0;
  const left = need > 0 ? directGluteNeed(need, rows) : need;
  return left < need ? { ...needs, [GLUTES]: left } : needs;
}
