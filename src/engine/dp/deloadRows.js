// ══ DELOAD ROWS — a prescribed lighter week is not a new working level ═══════
import { isEnabled } from '../../util/featureFlags.js';
import { withoutShortRest } from './shortRest.js';
import { isFirstBackSet } from './firstBackSet.js';

/**
 * A set done as a deload asked: marked by the store (dl), not hard, and not heavier than
 * shown. A hard one, or a load he raised himself, still says something about his strength.
 * @param {any} l @returns {boolean}
 */
const isDeloadSet = (l) => l?.dl === true && (Number(l.rpe) || 7) < 8.5
  && !(Number(l.w) > Number(l.rk) + 0.01);

/**
 * dp_deload_rows_apart_v1 (probe sim12w 2026-12-22) — the next load was read from the
 * deload week itself: Machine Shrug 70 kg, a week at 55-60 as prescribed, then 60 again,
 * so every fourth week undid the block. The newest `n` rows without the deload sets; when
 * nothing else is logged, the rows as they are.
 * @template T @param {T[]} rows newest-first @param {number} n @returns {T[]}
 */
export function withoutDeload(rows, n) {
  rows = withoutShortRest(rows);
  if (!isEnabled('dp_deload_rows_apart_v1')) return rows.slice(0, n);
  const out = [];
  for (const [i, l] of rows.entries()) {
    if (isDeloadSet(l) || isFirstBackSet(rows, i)) continue;
    out.push(l);
    if (out.length === n) break;
  }
  return out.length ? out : rows.slice(0, n);
}
