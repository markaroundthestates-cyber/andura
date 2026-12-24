// ══ PULL FOR PUSH — an upper day without equipment (dp_session_back_load_v1) ══
// (safety review 2026-12-24). Three push-up slots against one row: about 11 pushing sets to 4-5 pulling
// ones, week after week. The sets the chest, shoulders and triceps do not need today for their weekly
// minimum go to the back. The day keeps its length.

import { getExerciseMetadata } from '../exerciseLibrary.js';

const FLOOR_PULLS = ['Prone Y Raise', 'Prone T Raise'];
/** Most and fewest sets of one lift (as dp/bodyweightLadder.js and the time trims). */
const MAX_SETS = 5;
const MIN_SETS = 2;
/** Close enough: fewer pushing sets than this over the pulling ones move nothing. */
const FAIR_GAP = 4;
const muscleOf = (/** @type {string} */ n) => getExerciseMetadata(n)?.muscle_target_primary ?? '';
const isPush = (/** @type {string} */ n) => /push-up|\bdip\b/i.test(n) && ['piept', 'umeri', 'triceps'].includes(muscleOf(n));
const isPull = (/** @type {string} */ n) => muscleOf(n) === 'spate';

/**
 * @template {{ name: string, sets: number }} T
 * @param {ReadonlyArray<T>} day
 * @param {{ needs: Record<string, number>, focus: ReadonlySet<string>, allowed: (name: string) => boolean }} o
 *   needs = sets each muscle needs today for its week; a focus muscle gives none
 * @returns {ReadonlyArray<T>} the same array when nothing can move
 */
export function pullForPush(day, { needs, focus, allowed }) {
  const out = day.map((e) => ({ ...e }));
  const setsOf = (/** @type {(n: string) => boolean} */ is) => out.reduce((s, e) => s + (is(e.name) ? e.sets : 0), 0);
  const gap = () => setsOf(isPush) - setsOf(isPull);
  const spare = (/** @type {string} */ n) => (focus.has(muscleOf(n)) || needs[muscleOf(n)] === undefined ? 0
    : setsOf((x) => muscleOf(x) === muscleOf(n)) - Math.ceil(/** @type {number} */ (needs[muscleOf(n)])));
  let moved = false;
  const pushes = out.filter((e) => isPush(e.name)).sort((a, b) => spare(b.name) - spare(a.name));
  // A whole slot nobody needs today becomes a pull.
  const whole = pushes.find((e) => spare(e.name) >= e.sets && gap() >= e.sets);
  const pull = whole && FLOOR_PULLS.find((n) => !out.some((e) => e.name === n) && allowed(n));
  if (whole && pull) {
    whole.name = pull;
    moved = true;
  }
  for (const e of pushes.filter((x) => isPush(x.name))) {
    while (spare(e.name) > 0 && e.sets > MIN_SETS && gap() >= FAIR_GAP) {
      const to = out.filter((x) => isPull(x.name) && x.sets < MAX_SETS)
        .sort((a, b) => Number(/superman/i.test(a.name)) - Number(/superman/i.test(b.name)) || a.sets - b.sets)[0];
      if (!to) break;
      to.sets += 1;
      e.sets -= 1;
      moved = true;
    }
  }
  return moved ? out : day;
}
