// The answers to lift proposals (liftProposal.js), synced last-write-wins. Apart from the
// search, so the workout store does not load the whole planner with it.

import { DB } from '../db.js';

export const LIFT_PROPOSAL_KEY = 'dp-lift-proposals';
const KEEP = 20;

/**
 * @typedef {{from: string, to: string, reason: 'better'|'stalled'|'top'|'free'}} LiftProposal
 * @typedef {{swaps: Array<{from: string, to: string, at: number}>, refused: string[], refusals: number, lastAt: number}} ProposalState
 */

/** @returns {ProposalState} */
export function readProposals() {
  const v = /** @type {any} */ (DB.get(LIFT_PROPOSAL_KEY)) ?? {};
  return {
    swaps: Array.isArray(v.swaps) ? v.swaps.filter((/** @type {any} */ s) => typeof s?.from === 'string' && typeof s?.to === 'string') : [],
    refused: Array.isArray(v.refused) ? v.refused : [],
    refusals: Number(v.refusals) || 0,
    lastAt: Number(v.lastAt) || 0,
  };
}

/** @param {LiftProposal} p @param {'yes'|'no'} answer @param {number} [now] */
export function answerProposal(p, answer, now = Date.now()) {
  const s = readProposals();
  if (answer === 'yes') s.swaps = [...s.swaps.filter((x) => x.from !== p.from && x.to !== p.from), { from: p.from, to: p.to, at: now }].slice(-KEEP);
  else s.refused = [...s.refused, p.to].slice(-KEEP);
  s.refusals = answer === 'yes' ? 0 : s.refusals + 1;
  s.lastAt = now;
  DB.set(LIFT_PROPOSAL_KEY, s);
}

// Started without an answer: asked, not refused. Written at the end of the session, because a
// write at the start would make the plan just shown compose again.
let ignored = false;
/** @param {LiftProposal|undefined} p the question still on screen at Start */
export function startedWith(p) { ignored = p !== undefined; }
export function closeIgnored(now = Date.now()) {
  if (!ignored) return;
  ignored = false;
  DB.set(LIFT_PROPOSAL_KEY, { ...readProposals(), lastAt: now });
}
