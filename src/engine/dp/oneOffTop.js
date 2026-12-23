// ══ ONE-OFF TOP SET — dp_one_off_top_v1 (founder 2026-12-23) ═══════════════════════
// Asked 70 kg he had 80 on by mistake: 80 x 6, then 70 x 7 and 60 x 7. The next plan asked
// three sets of 80 x 7. A set above what was asked, with only lighter sets after it, does not
// say he can train there: it moves the next load once he does it again. Until then the lift
// goes on from the other sets. The set stays in the log, the records and the week's volume.
//
// Not one of these: a load asked for, a second set there, a climb that ends on its top, a set
// that felt easy, a load he also used in his sessions around it, his first session of the lift.

import { isEnabled } from '../../util/featureFlags.js';

/** Sessions around it that can confirm the load: as far back as the capacity floors read. */
const SESSIONS = 3;
/** Loads closer than this are the same one. */
const SAME = 0.25;

const kgOf = (/** @type {any} */ l) => Number(l.w) || 0;
const topOf = (/** @type {any[]} */ sets) => Math.max(...sets.map(kgOf));

/** The set of a session nothing confirms, or null. @param {any[]} sets oldest first */
function loneAbove(sets) {
  const kg = topOf(sets);
  const at = sets.findIndex((l) => kgOf(l) >= kg - SAME);
  const top = sets[at];
  if (!(Number(top.ts) > 0) || at === sets.length - 1 || sets.slice(at + 1).some((l) => kgOf(l) >= kg - SAME)) return null;
  const asked = Number(top.rk) > 0 && kg <= Number(top.rk) + SAME;
  return !asked && (Number(top.rpe) || 7) > 6.5 ? top : null;
}

/**
 * One lift's `rows` without its one-off top sets. The same array when there are none.
 * @template T @param {T[]} rows newest first @returns {T[]}
 */
export function withoutOneOffTop(rows) {
  if (!Array.isArray(rows) || rows.length < 2 || !isEnabled('dp_one_off_top_v1')) return rows;
  /** @type {Map<unknown, any[]>} */
  const bySession = new Map();
  for (const l of /** @type {any[]} */ (rows)) {
    const key = l.session ?? l.date ?? Math.floor(Number(l.ts) / 86400000);
    bySession.set(key, [l, ...(bySession.get(key) ?? [])]);
  }
  const sessions = [...bySession.values()];
  const drop = new Set();
  sessions.forEach((sets, i) => {
    // His first session of the lift is still finding the load.
    const top = i < sessions.length - 1 ? loneAbove(sets) : null;
    if (!top) return;
    const around = [...sessions.slice(0, i), ...sessions.slice(i + 1, i + 1 + SESSIONS)];
    if (!around.some((s) => topOf(s) >= kgOf(top) - SAME)) drop.add(top);
  });
  return drop.size ? rows.filter((l) => !drop.has(l)) : rows;
}
