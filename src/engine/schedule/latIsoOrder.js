// dp_lat_iso_before_curls_v1 (founder 2026-12-22) — the back is finished before the arms:
// the lat isolation (straight-arm pulldown, pullover) comes before the first biceps curl.
// Both are isolations, so the tier sort left them in pick order and the straight-arm
// landed after two curls; he did it first in 5 of his last 6 pull days.
// PURE reorder: same exercises, same sets.

import { getExerciseMetadata } from '../exerciseLibrary.js';

const LAT_ISO_RE = /straight[-\s]?arm|pullover/i;
/** @param {string} name @param {string} group */
const isIsolationOf = (name, group) => {
  const meta = getExerciseMetadata(name);
  return (meta?.tier ?? 2) > 1 && meta?.muscle_target_primary === group;
};

/**
 * @template {{name: string}} T
 * @param {T[]} exercises
 * @param {Iterable<string>} leading groups the session puts first (focus / weak group)
 * @returns {T[]} the same array when nothing moves
 */
export function latIsoBeforeCurls(exercises, leading) {
  const lead = new Set(leading);
  if (lead.has('biceps') && !lead.has('spate')) return exercises; // an arms focus keeps its curls first
  const curl = exercises.findIndex((e) => isIsolationOf(e.name, 'biceps'));
  if (curl < 0) return exercises;
  const late = exercises.filter((e, i) => i > curl && LAT_ISO_RE.test(e.name) && isIsolationOf(e.name, 'spate'));
  if (late.length === 0) return exercises;
  const rest = exercises.filter((e) => !late.includes(e));
  return [...rest.slice(0, curl), ...late, ...rest.slice(curl)];
}
