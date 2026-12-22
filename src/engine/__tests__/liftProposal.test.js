// dp_lift_proposal_v1 — Andura asks before it changes a regular accessory, rarely and with a reason.

import { describe, it, expect, beforeEach } from 'vitest';
import { findProposal, withAcceptedSwaps } from '../liftProposal.js';
import { answerProposal, readProposals } from '../liftProposalStorage.js';
import { consensusScore } from '../exerciseConsensus.js';
import { getExerciseMetadata } from '../exerciseLibrary.js';
import { movementKey } from '../sessionBuilder.js';

const NOW = new Date('2026-12-14T18:00:00').getTime();
const DAY = 86400000;
const TODAY = ['Flat DB Press', 'DB Lateral Raise', 'Cable Triceps Pushdown Rope'];
const NONE = { swaps: [], refused: [], refusals: 0, lastAt: 0 };
const ask = (o = {}, today = TODAY) => findProposal(today, {
  nowMs: NOW, firstMs: NOW - 63 * DAY, state: NONE, lastDone: new Map(), advanced: false,
  regular: new Map(today.map((n) => [n, 6])), allowed: () => true, stalledWeeks: () => 0, ...o,
});
const move = (n) => movementKey(n, getExerciseMetadata(n), true);

describe('findProposal', () => {
  it('a clearly better accessory of the same movement, never for the main lift', () => {
    const p = ask();
    expect(p.reason).toBe('better');
    expect(p.from).not.toBe('Flat DB Press');
    expect(move(p.to)).toBe(move(p.from));
    expect(consensusScore(p.to) - consensusScore(p.from)).toBeGreaterThanOrEqual(4);
    expect(ask({}, ['Flat DB Press'])).toBeNull();
  });

  it('an equal lift only when he stopped progressing', () => {
    const day = ['Cable Lateral Raise'];
    expect(ask({}, day)).toBeNull();
    expect(ask({ stalledWeeks: () => 3 }, day)).toBeNull();
    expect(ask({ stalledWeeks: () => 5 }, day)).toMatchObject({ from: 'Cable Lateral Raise', reason: 'stalled' });
  });

  it('never a lift he may not do, did lately, or refused', () => {
    const { to } = ask();
    expect(ask({ allowed: (n) => n !== to })?.to).not.toBe(to);
    expect(ask({ lastDone: new Map([[to, NOW - 9 * DAY]]) })?.to).not.toBe(to);
    expect(ask({ state: { ...NONE, refused: [to] } })?.to).not.toBe(to);
    expect(ask({ allowed: () => false })).toBeNull();
  });

  it('nothing under six weeks of history, or for a lift that is not regular', () => {
    expect(ask({ firstMs: NOW - 39 * DAY })).toBeNull();
    expect(ask({ regular: new Map() })).toBeNull();
  });

  it('every seven weeks, and each refusal makes it rarer', () => {
    const after = (days, refusals = 0) => ask({ state: { ...NONE, refusals, lastAt: NOW - days * DAY } });
    expect(after(45)).toBeNull();
    expect(after(50)).not.toBeNull();
    expect(after(50, 1)).toBeNull();
    expect(after(99, 1)).not.toBeNull();
    expect(after(99, 2)).toBeNull();
  });
});

describe('the answer', () => {
  beforeEach(() => localStorage.clear());
  const p = { from: 'Overhead Triceps', to: 'Cable Overhead Triceps Extension Rope', reason: 'better' };
  const did = (daysAgo, engineName, extra = {}) => ({ ts: NOW - daysAgo * DAY, exercises: [{ engineName, sets: [{ kg: 22.5, reps: 11 }] }], ...extra });

  it('yes: the new one stands in for the old among his regular lifts', () => {
    answerProposal(p, 'yes', NOW - 10 * DAY);
    const { swaps } = readProposals();
    const got = withAcceptedSwaps(new Map([['Overhead Triceps', 7], ['Pec Deck / Cable Fly', 4]]), [], swaps, NOW);
    expect([...got]).toEqual([['Pec Deck / Cable Fly', 4], [p.to, 7]]);
  });

  it('back on the old one for two days: his pick stays; with a friend it does not count', () => {
    const swaps = [{ from: p.from, to: p.to, at: NOW - 20 * DAY }];
    const regular = new Map([[p.from, 7]]);
    expect(withAcceptedSwaps(regular, [did(12, p.from), did(5, p.from)], swaps, NOW).has(p.from)).toBe(true);
    expect(withAcceptedSwaps(regular, [did(12, p.from, { withFriends: true }), did(5, p.from)], swaps, NOW).has(p.to)).toBe(true);
  });

  it('two sessions on the old one in ONE day are one day (dp_proposal_back_days_v1)', () => {
    const swaps = [{ from: p.from, to: p.to, at: NOW - 20 * DAY }];
    const twice = [did(5, p.from), did(5 + 8 / 24, p.from)];
    const has = () => withAcceptedSwaps(new Map([[p.from, 7]]), twice, swaps, NOW).has(p.to);
    expect(has()).toBe(true);
    localStorage.setItem('_devFlags', JSON.stringify({ dp_proposal_back_days_v1: false }));
    expect(has()).toBe(false);
  });

  it('no counts up and is remembered, yes starts over', () => {
    answerProposal(p, 'no', NOW - 200 * DAY);
    answerProposal(p, 'no', NOW - 100 * DAY);
    expect(readProposals()).toMatchObject({ refusals: 2, refused: [p.to, p.to], lastAt: NOW - 100 * DAY, swaps: [] });
    answerProposal(p, 'yes', NOW);
    expect(readProposals()).toMatchObject({ refusals: 0, swaps: [{ from: p.from, to: p.to, at: NOW }] });
  });
});
