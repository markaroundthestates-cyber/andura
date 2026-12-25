// ══ FULL-BODY WEEK ROTATION (dp_fullbody_rotation_v1, 2026-12-21) ══════════
// A full-body day has 8 slots for 9 MEV groups, and selection is deterministic,
// so the SAME group lost its slot on every full-body day of the week (probe
// firstweek1221: lumbar user capped to 3 full-body days → triceps 0/6 all week).
// Founder rule: no group ends the week below MEV, fixed by SWAP inside the day's
// slot budget (never an added exercise).
//
// The plan is a pure function of week-stable inputs (groups + MEV, slots/day,
// full-body days), so every day of the week derives the SAME plan: a group that
// reaches MEV on fewer days than the week has (MEV <= appearances x 3 sets) is
// rested on one assigned day, and the day's overflow group takes that slot.
// Each group then gets ceil(MEV / appearances) sets per appearance.
// No plan when the week cannot fit every group at MEV in the slot budget.

/** Sets one slot carries in the plan (the isolation set band ceiling). */
const SETS_PER_SLOT = 3;

/**
 * Position of today among the week's full-body days, only for an all-full-body week.
 * @param {string[]|null} weekClusters - cluster per active day, in week order
 * @param {number} ordinal - today's 0-based index among the active days
 * @returns {{n: number, k: number}|null}
 */
export function fullbodyWeekPosition(weekClusters, ordinal) {
  if (!Array.isArray(weekClusters) || weekClusters.length < 2) return null;
  if (!weekClusters.every((c) => c === 'full')) return null;
  if (!Number.isInteger(ordinal) || ordinal < 0 || ordinal >= weekClusters.length) return null;
  return { n: weekClusters.length, k: ordinal };
}

/**
 * Week rotation plan.
 * @param {Array<{g: string, mev: number}>} groups - MEV>0 groups, in priority order
 * @param {number} slots - slots per day
 * @param {number} n - full-body days this week
 * @returns {{skipDay: Record<string, number>, perAppearance: Record<string, number>}|null}
 */
export function fullbodyRotationPlan(groups, slots, n) {
  if (!Array.isArray(groups) || !(n >= 2) || !(slots > 0)) return null;
  const overflow = Math.max(0, groups.length - slots);
  const appear = {};
  for (const { g, mev } of groups) appear[g] = Math.min(n, Math.ceil(mev / SETS_PER_SLOT));
  // Every day rests `overflow` groups; a group can rest (n - appearances) days.
  const restable = groups.filter(({ g }) => appear[g] < n);
  const capacity = restable.reduce((s, { g }) => s + (n - appear[g]), 0);
  if (capacity < overflow * n) return null;
  /** @type {Record<string, number>} */
  const skipDay = {};
  // Lowest-priority groups rest first; one rest day each, spread over the week.
  let day = 0;
  for (const { g } of [...restable].reverse()) {
    if (day >= overflow * n) break;
    skipDay[g] = day % n;
    day += 1;
  }
  if (day < overflow * n) return null; // a group would need two rest days
  /** @type {Record<string, number>} */
  const perAppearance = {};
  for (const { g, mev } of groups) {
    const days = g in skipDay ? n - 1 : n;
    perAppearance[g] = Math.ceil(mev / days);
  }
  return { skipDay, perAppearance };
}

/**
 * Swap today's slots so every group the plan trains today has one.
 * @param {object} a
 * @param {Array<{name: string}>} a.chosen - today's list (mutated by `replace`)
 * @param {string[]} a.order - plan groups in priority order
 * @param {Record<string, number>} a.skipDay
 * @param {number} a.k - today's index among the full-body days
 * @param {(name: string) => string|undefined} a.groupOf
 * @param {(name: string) => boolean} a.isIsolation
 * @param {(g: string) => boolean} a.isProtected - group never gives a slot (focus)
 * @param {(g: string) => ({name: string}|null)} a.pickFor - best free exercise of a group
 * @param {(i: number, ex: {name: string}) => void} a.replace
 * @param {boolean} [a.spares] - an unplanned group (core, forearms) gives up its only slot too, compound or not
 * @param {((ex: {name: string}) => void)|null} [a.add] - seats a group that found no slot to take
 * @returns {number} swaps made
 */
export function applyRotationSwaps({ chosen, order, skipDay, k, groupOf, isIsolation, isProtected, pickFor, replace, spares = false, add = null }) {
  const planned = new Set(order);
  const count = () => {
    const c = {};
    for (const e of chosen) { const g = groupOf(e.name); if (g) c[g] = (c[g] || 0) + 1; }
    return c;
  };
  let swaps = 0;
  for (const g of order) {
    if (skipDay[g] === k) continue;
    const c = count();
    if ((c[g] || 0) > 0) continue;
    // Victim: a group resting today (any of its slots, isolation first), else an
    // unplanned group, else a 2nd slot — never a group's only compound otherwise.
    const victimOf = (ok, anySlot) => {
      for (let i = chosen.length - 1; i >= 0; i--) {
        const vg = groupOf(chosen[i].name);
        if (vg && !isProtected(vg) && isIsolation(chosen[i].name) && ok(vg, c)) return i;
      }
      for (let i = chosen.length - 1; i >= 0; i--) {
        const vg = groupOf(chosen[i].name);
        if (vg && !isProtected(vg) && ok(vg, c) && (anySlot || (c[vg] || 0) > 1)) return i;
      }
      return -1;
    };
    let idx = victimOf((vg) => skipDay[vg] === k, true);
    if (idx < 0) idx = victimOf((vg) => !planned.has(vg), spares);
    if (idx < 0) idx = victimOf((vg, cc) => (cc[vg] || 0) > 1, false);
    if (idx < 0 && !add) continue;
    const ex = pickFor(g);
    if (!ex) continue;
    if (idx < 0) {
      add?.(ex);
      continue;
    }
    replace(idx, ex);
    swaps += 1;
  }
  return swaps;
}

/**
 * Raise a group's sets today to its per-appearance floor, isolations first.
 * @param {number[]} counts - per-exercise sets
 * @param {number} floor
 * @param {(i: number) => number} capOf - per-exercise set ceiling
 * @returns {number[]}
 */
export function fillToFloor(counts, floor, capOf) {
  let have = counts.reduce((s, c) => s + c, 0);
  if (!(floor > have)) return counts;
  const out = [...counts];
  let grew = true;
  while (have < floor && grew) {
    grew = false;
    for (let i = out.length - 1; i >= 0 && have < floor; i--) {
      if (out[i] < capOf(i)) { out[i] += 1; have += 1; grew = true; }
    }
  }
  return out;
}
