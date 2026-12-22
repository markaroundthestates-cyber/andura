// ══ LIFT ORDER (dp_lift_scores_v1, dp_known_lifts_v1) ════════════════════════════
// Orders a muscle group's candidates by the consensus score, where a difference under
// SCORE_TIE is a tie: the next lift is taken from everything tied with the best one left, by
// what he does already, then by the seed. Lifts he trains regularly (regularLifts.js) come
// first whatever their score: a better one is for a proposal, never a silent change. PURE.

import { clearlyBetter } from './exerciseConsensus.js';

/** Keeps every regular lift above every other one, for callers that compare scores. */
const REGULAR_LEAD = 100;
/** A second vertical pull (or row) waits behind the back work not covered yet. */
const COVERED_PENALTY = 45;

/** @typedef {{ i: number, base: number, primacy: number, times: number, known: number, seed: number, pattern: string, wait: boolean }} Cand */

/** His own lifts between them: squat first, then the one done most, then the better one. */
const hisFirst = (/** @type {Cand} */ a, /** @type {Cand} */ b) =>
  (b.primacy - a.primacy) || (b.times - a.times) || (b.base - a.base) || (a.seed - b.seed);

/**
 * @template {{name: string, meta: object}} T
 * @param {ReadonlyArray<T>} entries
 * @param {{
 *   scoreOf: (name: string) => number,
 *   primacyOf: (e: T) => number,
 *   seedOf: (name: string) => number,
 *   logged: Set<string>,
 *   progressing?: Set<string>|null,
 *   regular?: Map<string, number>|null,
 *   patternOf?: ((e: T) => 'vertical'|'row'|'other')|null,
 *   crowded?: ((name: string) => boolean)|null,
 *   moveOf?: (e: T) => string,
 * }} o regular = days done per lift in the recent window; patternOf = back only;
 *   crowded = its station always has a queue (crowdedStations.js), needs moveOf
 * @returns {Array<T & {score: number}>} best first; `score` never rises along the list and
 *   is equal inside a tie
 */
export function orderLifts(entries, { scoreOf, primacyOf, seedOf, logged, progressing, regular, patternOf, crowded, moveOf }) {
  /** @type {Cand[]} */
  const left = entries.map((e, i) => ({
    i,
    base: scoreOf(e.name),
    primacy: primacyOf(e),
    times: regular?.get(e.name) ?? 0,
    known: progressing?.has(e.name) ? 2 : logged.has(e.name) ? 1 : 0,
    seed: seedOf(e.name),
    pattern: patternOf ? patternOf(e) : 'other',
    wait: false,
  }));
  const covered = new Set();
  /** @type {Array<T & {score: number}>} */
  const out = [];
  let ceiling = Infinity;
  while (left.length > 0) {
    if (covered.size > 0) {
      // His second vertical pull waits only while a row is still to come (and the reverse).
      for (const c of left) {
        c.wait = covered.has(c.pattern)
          && !(c.times > 0 && (covered.size === 2 || !left.some((x) => x.pattern !== 'other' && !covered.has(x.pattern))));
      }
    }
    const score = (/** @type {Cand} */ c) => c.base - (c.wait ? COVERED_PENALTY : 0);
    /** @type {Cand|null} */
    let pick = null;
    for (const c of left) if (c.times > 0 && !c.wait && (!pick || hisFirst(c, pick) < 0)) pick = c;
    let lead;
    if (pick) lead = pick.base + REGULAR_LEAD;
    else {
      let primacy = 0;
      for (const c of left) if (c.primacy > primacy) primacy = c.primacy;
      lead = -Infinity;
      for (const c of left) if (c.primacy === primacy && score(c) > lead) lead = score(c);
      for (const c of left) {
        if (c.primacy !== primacy || clearlyBetter(lead, score(c))) continue;
        if (!pick || c.known > pick.known || (c.known === pick.known && c.seed < pick.seed)) pick = c;
      }
    }
    // Always a queue there: an equally good lift of the same movement goes first.
    if (pick && crowded?.(entries[pick.i].name) && moveOf) {
      const { base, primacy, times, i } = pick;
      const move = moveOf(entries[i]);
      const free = left.filter((c) => !c.wait && c.primacy === primacy && (c.times > 0) === (times > 0)
        && !clearlyBetter(base, c.base) && moveOf(entries[c.i]) === move && !crowded(entries[c.i].name));
      free.sort(times > 0 ? hisFirst : (a, b) => (b.known - a.known) || (a.seed - b.seed));
      pick = free[0] ?? pick;
    }
    const taken = /** @type {Cand} */ (pick);
    left.splice(left.indexOf(taken), 1);
    if (taken.pattern !== 'other') covered.add(taken.pattern);
    ceiling = Math.min(ceiling, lead);
    out.push({ ...entries[taken.i], score: ceiling });
  }
  return out;
}
