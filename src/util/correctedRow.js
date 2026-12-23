// ══ ONE LOG ROW, CORRECTED ON ONE DEVICE, RE-STAMPED ON ANOTHER (sync audit 12-23) ══
// Versions up to 0.81 gave a new `editedAt` to every row whose PR badge moved. Such a row,
// which nobody corrected, then beat a real correction made a minute earlier on another device:
// 120 x 10 corrected to 102 went back to 120 everywhere. A correction now remembers what it
// replaced (`was`) and leaves its mark (`seen`), which every version carries along: a later row
// still holding the replaced value, without the mark, never saw the correction.

/** @typedef {{ w?: number, reps?: number|string, rpe?: number, editedAt?: number, was?: string[], seen?: number[] }} Row */

/** @param {Row} r */
const valueOf = (r) => `${Number(r.w)}x${r.reps}@${r.rpe ?? ''}`;

/** @template T @param {T[] | undefined} x @returns {T[]} */
const listOf = (x) => (Array.isArray(x) ? x : []);

/** The two fields a correction made at `editedAt` adds to the row it replaces.
 * @param {Row} before @param {number} editedAt */
export function correctionMark(before, editedAt) {
  return { was: [...listOf(before.was), valueOf(before)].slice(-5), seen: [...listOf(before.seen), editedAt].slice(-5) };
}

/** Same row on two devices: the later correction, `mine` on a tie.
 * @template {Row} T
 * @param {T} mine @param {T} theirs @returns {T} */
export function laterRow(mine, theirs) {
  const m = Number(mine?.editedAt) || 0;
  const t = Number(theirs?.editedAt) || 0;
  if (m === t) return mine;
  const [last, first] = t > m ? [theirs, mine] : [mine, theirs];
  // The value of any of its corrections, without the mark that correction left.
  const marks = listOf(first?.seen);
  const untouched = listOf(first?.was).some((v, i) => v === valueOf(last) && !listOf(last?.seen).includes(/** @type {number} */ (marks[i])));
  return untouched ? { ...first, editedAt: Math.max(m, t) + 1 } : last;
}
