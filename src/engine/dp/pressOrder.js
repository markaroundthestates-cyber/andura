// ══ HIS OWN PRESS ORDER — dp_own_press_order_v1 (audit 2026-12-23) ══
// The plan puts the incline press before the flat one and prices the flat one as coming after it.
// Someone who does the flat press first anyway was held a step down, week after week, for work he
// does after it. The list keeps the incline first; the loads follow the order he really trains in.
// A log cannot say what the plan had asked, so the workout marks it when it is saved (`ff`): a day
// with both presses, planned incline first, done flat first. One such day is a busy bench; two in a
// row are his order, until he follows the plan again.

import { isEnabled } from '../../util/featureFlags.js';
import { chestPressKind, pressesByKind } from '../schedule/bigMuscleIsoOrder.js';

/** Days in a row that make a habit. */
const HABIT = 2;

/**
 * The flat presses of a finished workout done before every incline press of that day.
 * @param {ReadonlyArray<{ ex: string, ts: number }>} rows the sets of one workout, planned incline first
 * @returns {Set<string>} their names, empty when he kept the order or did not do both
 */
export function flatDoneFirst(rows) {
  const incline = Math.min(...rows.filter((r) => chestPressKind(r.ex) === 'incline').map((r) => r.ts));
  if (!Number.isFinite(incline)) return new Set();
  return new Set(rows.filter((r) => chestPressKind(r.ex) === 'flat' && r.ts < incline).map((r) => r.ex));
}

/**
 * The order to price the loads for.
 * @template T
 * @param {ReadonlyArray<T>} planned the day as planned, incline first
 * @param {(e: T) => string} nameOf the library (English) name
 * @param {ReadonlyArray<any>} rows all log rows
 * @returns {T[]} `planned` itself for whoever follows it
 */
export function ownPressOrder(planned, nameOf, rows) {
  const list = /** @type {T[]} */ (planned);
  if (!isEnabled('dp_own_press_order_v1') || !rows.some((r) => r?.ff === true)) return list;
  const own = pressesByKind(list, nameOf, 'flat');
  if (own === list) return list;
  /** @type {Map<unknown, { ts: number, own: boolean, kinds: Set<string | null> }>} */
  const days = new Map();
  for (const r of rows) {
    const kind = r?.ex ? chestPressKind(r.ex) : null;
    if (!kind) continue;
    const key = r.session ?? r.date;
    const day = days.get(key) ?? { ts: 0, own: false, kinds: new Set() };
    day.ts = Math.max(day.ts, Number(r.ts) || 0);
    day.own ||= r.ff === true;
    day.kinds.add(kind);
    days.set(key, day);
  }
  const last = [...days.values()].filter((d) => d.kinds.size > 1).sort((a, b) => b.ts - a.ts).slice(0, HABIT);
  return last.length === HABIT && last.every((d) => d.own) ? own : list;
}
