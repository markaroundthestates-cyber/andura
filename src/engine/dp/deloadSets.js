// ══ DELOAD SETS — the rows a prescribed lighter week left behind ══════════════
// A leaf: shortRest.js and deloadRows.js both need it.
import { isEnabled } from '../../util/featureFlags.js';
import { isFirstBackSet } from './firstBackSet.js';

/**
 * A set done as a deload asked: marked by the store (dl), not hard, and not heavier than
 * shown. A hard one, or a load he raised himself, still says something about his strength.
 * @param {any} l @returns {boolean}
 */
const isDeloadSet = (l) => l?.dl === true && (Number(l.rpe) || 7) < 8.5
  && !(Number(l.w) > Number(l.rk) + 0.01);

/**
 * The newest `n` rows without the deload sets and the light first set of a comeback (see
 * withoutDeload); short rests stay in.
 * @template T @param {T[]} rows newest-first @param {number} n @returns {T[]}
 */
export function skipDeloadSets(rows, n) {
  if (!isEnabled('dp_deload_rows_apart_v1')) return rows.slice(0, n);
  const out = [];
  for (const [i, l] of rows.entries()) {
    if (isDeloadSet(l) || isFirstBackSet(rows, i)) continue;
    out.push(l);
    if (out.length === n) break;
  }
  return out.length ? out : rows.slice(0, n);
}
