// ══ LIFT PROPOSAL (dp_lift_proposal_v1) ══════════════════════════════════════════
// Andura never changes a lift he does regularly by itself (regularLifts.js); every seven weeks
// or so it asks. One accessory of today's session against a new lift of the same movement, only
// with a reason: clearly better, or he stopped progressing on his. Yes: the new lift takes the
// place of the old one among his regular lifts. No: quiet, and each refusal stretches the wait.

import { EXERCISE_METADATA, getExerciseMetadata } from './exerciseLibrary.js';
import { movementKey } from './sessionBuilder.js';
import { consensusScore, clearlyBetter, isReviewed, SCORE_TIE } from './exerciseConsensus.js';
import { isSharedSession, WINDOW_DAYS } from './regularLifts.js';
import { usedVariantTwins } from './dp/usedVariant.js';
import { isEnabled } from '../util/featureFlags.js';

const DAY_MS = 86400000;
const HISTORY_DAYS = 42;
const EVERY_DAYS = 49;
const STALLED_WEEKS = 4;

/** @typedef {import('./liftProposalStorage.js').LiftProposal} LiftProposal */
/** @typedef {import('./liftProposalStorage.js').ProposalState} ProposalState */

/**
 * His regular lifts with the accepted swaps: the new one stands in the old one's place until
 * his own sessions say so. Back on the old one for two days after the yes: his pick, it stays.
 * @param {Map<string, number>} regular @param {ReadonlyArray<any>} sessions
 * @param {ProposalState['swaps']} swaps @param {number} nowMs
 */
export function withAcceptedSwaps(regular, sessions, swaps, nowMs) {
  const live = swaps.filter((s) => nowMs - s.at < WINDOW_DAYS * DAY_MS && nowMs >= s.at);
  if (!live.length) return regular;
  const out = new Map(regular);
  for (const { from, to, at } of live) {
    const back = (Array.isArray(sessions) ? sessions : []).filter((s) => Number(s?.ts) > at && !isSharedSession(s)
      && s.exercises?.some((/** @type {any} */ e) => (e?.engineName ?? e?.exerciseName) === from && e.sets?.length > 0));
    // Two sessions in one day are one day (dp_proposal_back_days_v1, audit R4-111).
    const times = isEnabled('dp_proposal_back_days_v1') ? new Set(back.map((s) => new Date(Number(s.ts)).toDateString())).size : back.length;
    if (times >= 2) continue;
    out.set(to, Math.max(out.get(to) ?? 0, out.get(from) ?? 2));
    out.delete(from);
  }
  return out;
}

/**
 * The one swap worth asking about today, or null. PURE.
 * @param {ReadonlyArray<string>} today engine names of today's session
 * @param {{
 *   nowMs: number, firstMs: number, state: ProposalState, regular: Map<string, number>,
 *   lastDone: Map<string, number>, advanced: boolean, allowed: (name: string) => boolean,
 *   stalledWeeks: (name: string) => number, maxedOut?: (name: string) => boolean,
 * }} o firstMs = his first session
 * @returns {LiftProposal|null}
 */
export function findProposal(today, { nowMs, firstMs, state, regular, lastDone, advanced, allowed, stalledWeeks, maxedOut }) {
  if (!(nowMs - firstMs >= HISTORY_DAYS * DAY_MS)) return null;
  if (nowMs - state.lastAt < EVERY_DAYS * DAY_MS * (1 + state.refusals)) return null;
  /** @type {(LiftProposal & {gain: number})|null} */
  let best = null;
  for (const from of today) {
    const meta = getExerciseMetadata(from);
    if (!regular.has(from) || !meta || !(Number(meta.tier) > 1)) continue; // never a main lift
    const move = movementKey(from, meta, true);
    const mine = consensusScore(from, advanced);
    const twins = usedVariantTwins(from);
    const maxed = maxedOut?.(from) === true; // the machine has no more to give (dp/stackTop.js)
    const stalled = maxed || stalledWeeks(from) >= STALLED_WEEKS;
    for (const [to, m] of Object.entries(EXERCISE_METADATA)) {
      if (m.status !== 'CORE_AUTO' || !isReviewed(to) || m.tier !== meta.tier || m.muscle_target_primary !== meta.muscle_target_primary) continue;
      if (to === from || today.includes(to) || regular.has(to) || twins.includes(to) || state.refused.includes(to)) continue;
      if (nowMs - (lastDone.get(to) ?? 0) < WINDOW_DAYS * DAY_MS || movementKey(to, m, true) !== move || !allowed(to)) continue;
      const score = consensusScore(to, advanced);
      const better = isReviewed(from) && clearlyBetter(score, mine);
      if (!better && !(stalled && mine - score < SCORE_TIE)) continue;
      const gain = score - mine;
      if (!best || gain > best.gain || (gain === best.gain && to < best.to)) best = { from, to, reason: better ? 'better' : maxed ? 'top' : 'stalled', gain };
    }
  }
  return best && { from: best.from, to: best.to, reason: best.reason };
}
