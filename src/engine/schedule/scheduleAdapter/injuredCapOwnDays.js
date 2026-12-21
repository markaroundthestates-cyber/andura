// dp_injured_cap_own_days_v1 (2026-12-21) — the day cap (injured 3 / maintenance / older)
// kept fixed weekdays (Mon/Thu/Sun) whatever the user's calendar said: his lumbar week
// Mon/Tue/Thu/Fri kept Mon + Thu only (Sunday is his rest day) → 2 sessions, every group
// under MEV. Keep the capped number of days, chosen AMONG the days he trains, spread for
// recovery. PURE + deterministic.

/** First nonzero difference of two equal-length ascending lists. */
const lexCmp = (/** @type {number[]} */ a, /** @type {number[]} */ b) => {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
};

/**
 * Pick `maxDays` of the week's active days so the sorted gaps between them are as wide
 * as possible: first the circular gaps (the week repeats), then the within-week gaps
 * (no back-to-back days inside the week); a tie keeps the earliest days. A week already
 * within the cap is returned as is.
 *
 * @param {ReadonlyArray<boolean>} activeWeek - length-7 active flags (Monday=0)
 * @param {number} maxDays
 * @returns {boolean[]} length-7 week whose true days are a subset of activeWeek's
 */
export function reshapeWithinActiveDays(activeWeek, maxDays) {
  if (!Array.isArray(activeWeek) || activeWeek.length !== 7) return /** @type {boolean[]} */ (activeWeek);
  /** @type {number[]} */
  const active = [];
  activeWeek.forEach((on, i) => { if (on) active.push(i); });
  const k = Math.max(1, Math.min(7, Math.round(maxDays)));
  if (active.length <= k) return /** @type {boolean[]} */ (activeWeek);
  /** @type {{ days: number[], circ: number[], lin: number[] } | null} */
  let best = null;
  const visit = (/** @type {number} */ from, /** @type {number[]} */ chosen) => {
    if (chosen.length === k) {
      const lin = chosen.slice(1).map((d, i) => d - chosen[i]);
      const circ = [...lin, chosen[0] + 7 - chosen[k - 1]].sort((a, b) => a - b);
      lin.sort((a, b) => a - b);
      const c = best === null ? 1 : lexCmp(circ, best.circ) || lexCmp(lin, best.lin);
      if (c > 0) best = { days: chosen, circ, lin };
      return;
    }
    for (let j = from; j <= active.length - (k - chosen.length); j++) visit(j + 1, [...chosen, active[j]]);
  };
  visit(0, []);
  const out = [false, false, false, false, false, false, false];
  for (const d of /** @type {{ days: number[] }} */ (best).days) out[d] = true;
  return out;
}
