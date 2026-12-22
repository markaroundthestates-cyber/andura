// dp_lat_iso_before_curls_v1 / dp_chest_iso_before_triceps_v1 (founder 2026-12-22) — the big
// muscle is finished before the arms: the lat isolation (straight-arm pulldown, pullover)
// comes before the first biceps curl, the chest fly before the first triceps isolation.
// All are isolations, so the tier sort left them in pick order, behind the arm work; he
// moved them forward himself. PURE reorder: same exercises, same sets.

import { getExerciseMetadata } from '../exerciseLibrary.js';

const RULES = Object.freeze({
  spate: { arm: 'biceps', re: /straight[-\s]?arm|pullover/i },
  piept: { arm: 'triceps', re: /\bfly\b|pec deck/i },
});
/** @param {string} name @param {string} group */
const isIsolationOf = (name, group) => {
  const meta = getExerciseMetadata(name);
  return (meta?.tier ?? 2) > 1 && meta?.muscle_target_primary === group;
};

/**
 * @template {{name: string}} T
 * @param {T[]} exercises
 * @param {'spate'|'piept'} group the big muscle
 * @param {Iterable<string>} leading groups the session puts first (focus / weak group)
 * @returns {T[]} the same array when nothing moves
 */
export function isolationBeforeArms(exercises, group, leading) {
  const { arm, re } = RULES[group];
  const lead = new Set(leading);
  if (lead.has(arm) && !lead.has(group)) return exercises; // an arms focus keeps its arm work first
  const first = exercises.findIndex((e) => isIsolationOf(e.name, arm));
  if (first < 0) return exercises;
  const late = exercises.filter((e, i) => i > first && re.test(e.name) && isIsolationOf(e.name, group));
  if (late.length === 0) return exercises;
  const rest = exercises.filter((e) => !late.includes(e));
  return [...rest.slice(0, first), ...late, ...rest.slice(first)];
}
