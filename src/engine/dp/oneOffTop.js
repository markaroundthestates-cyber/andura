// ══ ONE-OFF TOP SET — dp_one_off_top_v1 (founder 2026-12-23) ═══════════════════════
// Asked 70 kg he had 80 on by mistake: 80 x 6, then 70 x 7 and 60 x 7. The next plan asked
// three sets of 80 x 7. A set above what was asked, with only lighter sets after it, does not
// say he can train there: it moves the next load once he does it again. Until then the lift
// goes on from the other sets. The set stays in the log, the records and the week's volume.
//
// Not one of these: a load asked for, a second set there, a climb that ends on its top, a set
// that felt easy, a load he also used in his sessions around it, his first session of the lift.
// Rushed or dropped sets after it are lighter sets all the same, so this reads the session before
// those are taken out. Only pump sets after it, or a drop at the end of a climb, leave it the last one.

import { isEnabled } from '../../util/featureFlags.js';
import { PUMP_REPS, withoutFinishers } from './finishers.js';

/** Sessions around it that can confirm the load: as far back as the capacity floors read. */
const SESSIONS = 3;
/** Loads closer than this are the same one. */
const SAME = 0.25;

const kgOf = (/** @type {any} */ l) => Number(l.w) || 0;
const topOf = (/** @type {any[]} */ sets) => Math.max(...sets.map(kgOf));

/** The set of a session nothing confirms, or null.
 *  @param {any[]} sets oldest first @param {() => Set<any>} working the rows that are no finishers */
function loneAbove(sets, working) {
  const kg = topOf(sets);
  const at = sets.findIndex((l) => kgOf(l) >= kg - SAME);
  const top = sets[at];
  if (!(Number(top.ts) > 0) || at === sets.length - 1 || sets.slice(at + 1).some((l) => kgOf(l) >= kg - SAME)) return null;
  const asked = Number(top.rk) > 0 && kg <= Number(top.rk) + SAME;
  if (asked || !((Number(top.rpe) || 7) > 6.5)) return null;
  const after = sets.slice(at + 1);
  const drop = at === 0 && after.some((l) => (parseInt(String(l.reps), 10) || 0) < PUMP_REPS);
  return drop || after.some((l) => working().has(l)) ? top : null;
}

/** Kept by the array handed in, as in withoutFinishers: a new array on every read of the lift made
 *  that memo miss as well, a third of a plan's time on a long log. @type {WeakMap<object, any>} */
const _memo = new WeakMap();

/**
 * One lift's `rows` without its one-off top sets. The same array when there are none.
 * @template T @param {T[]} rows newest first @returns {T[]}
 */
export function withoutOneOffTop(rows) {
  if (!Array.isArray(rows) || rows.length < 2 || !isEnabled('dp_one_off_top_v1')) return rows;
  const hit = _memo.get(rows);
  if (hit && hit.n === rows.length) return hit.out;
  /** @type {Map<unknown, any[]>} */
  const bySession = new Map();
  for (const l of /** @type {any[]} */ (rows)) {
    const key = l.session ?? l.date ?? Math.floor(Number(l.ts) / 86400000);
    bySession.set(key, [l, ...(bySession.get(key) ?? [])]);
  }
  const sessions = [...bySession.values()];
  const drop = new Set();
  /** @type {Set<any> | null} */
  let own = null;
  const working = () => (own ??= new Set(withoutFinishers(rows)));
  sessions.forEach((sets, i) => {
    const top = i < sessions.length - 1 ? loneAbove(sets, working) : null;
    if (!top) return;
    // A light set done on the side is no session of the lift.
    const older = sessions.slice(i + 1).filter((s) => s.some((l) => working().has(l)));
    // His first session of the lift is still finding the load.
    if (!older.length) return;
    const around = [...sessions.slice(0, i), ...older.slice(0, SESSIONS)];
    if (!around.some((s) => topOf(s) >= kgOf(top) - SAME)) drop.add(top);
  });
  const out = drop.size ? rows.filter((l) => !drop.has(l)) : rows;
  _memo.set(rows, { n: rows.length, out });
  return out;
}
