// ══ DELOAD ROWS — a prescribed lighter week is not a new working level ═══════
import { withoutFinishers } from './finishers.js';
import { withoutOneOffTop } from './oneOffTop.js';
import { withoutShortRest } from './shortRest.js';
import { skipDeloadSets } from './deloadSets.js';

/**
 * dp_deload_rows_apart_v1 (probe sim12w 2026-12-22) — the next load was read from the
 * deload week itself: Machine Shrug 70 kg, a week at 55-60 as prescribed, then 60 again,
 * so every fourth week undid the block. The newest `n` rows without the deload sets and the finishers; when
 * nothing else is logged, the rows as they are.
 * @template T @param {T[]} rows newest-first @param {number} n @returns {T[]}
 */
export function withoutDeload(rows, n) {
  return skipDeloadSets(withoutOneOffTop(withoutShortRest(withoutFinishers(rows))), n);
}
