// Founder 2026-12-21, live with Dan: he marked DB Hammer Curl busy to do Incline DB Curl
// first; Dan's app kept Hammer Curl current and they logged each other's sets. A friend's
// order change must find the same exercise on MY list — by host slot or canonical name,
// not by exact engineName — and only on what I have not started.
import { describe, it, expect } from 'vitest';
import { partnerDeferMove, partnerNowMove, sameLiveExercise, sameLiveName, moveSlot, type OrderCtx } from '../../lib/liveOrder';
import type { PlannedExercise } from '../../lib/engineWrappers';

const ex = (engineName: string, extra: Partial<PlannedExercise> = {}): PlannedExercise =>
  ({ id: engineName, name: engineName, engineName, sets: 3, targetReps: 10, targetKg: 10, restSec: 90, ...extra }) as PlannedExercise;

const LIST = [ex('Lat Pulldown'), ex('Hammer Curl'), ex('Incline DB Curl'), ex('Cable Triceps Pushdown Straight Bar')];
const ctx = (over: Partial<OrderCtx> = {}): OrderCtx => ({ list: LIST, safeExIdx: 0, history: {}, dropped: {}, ...over });

describe('live order — the same exercise on both phones', () => {
  it('the alias of a lift is the lift: DB Hammer Curl Standing = Hammer Curl', () => {
    expect(sameLiveExercise(['DB Hammer Curl Standing'], ex('Hammer Curl'))).toBe(true);
    expect(sameLiveExercise(['Hammer Curl'], ex('DB Hammer Curl Standing'))).toBe(true);
    expect(sameLiveExercise(['Incline DB Curl'], ex('Hammer Curl'))).toBe(false);
  });

  it('a slot that became his alternative still answers to the host lift it runs for', () => {
    const alt = ex('Cable Hammer Curl Rope', { liveOf: 'DB Hammer Curl Standing' });
    expect(sameLiveExercise(['DB Hammer Curl Standing'], alt)).toBe(true);
    // ...and his mark (alternative + the host lift) finds the host's slot.
    expect(sameLiveExercise(['Cable Hammer Curl Rope', 'DB Hammer Curl Standing'], ex('DB Hammer Curl Standing'))).toBe(true);
  });
});

describe('live order — a friend deferred a lift', () => {
  it('not my current one yet: it lands right behind the exercise he put first', () => {
    const m = partnerDeferMove({ engineName: 'DB Hammer Curl Standing', at: 1, after: 'Incline DB Curl' }, ctx());
    expect(m).toEqual({ from: 1, to: 2 });
    expect(moveSlot(LIST, 1, 2).map((e) => e.engineName)).toEqual(['Lat Pulldown', 'Incline DB Curl', 'Hammer Curl', 'Cable Triceps Pushdown Straight Bar']);
  });

  it('my current one, not started: same landing; with no landing I know → my own muscle-safe defer', () => {
    expect(partnerDeferMove({ engineName: 'Hammer Curl', at: 1, after: 'Incline DB Curl' }, ctx({ safeExIdx: 1 }))).toEqual({ from: 1, to: 2 });
    expect(partnerDeferMove({ engineName: 'Hammer Curl', at: 1 }, ctx({ safeExIdx: 1 }))).toBe('current');
  });

  it('started, dropped, already behind, or not on my list → nothing moves', () => {
    expect(partnerDeferMove({ engineName: 'Hammer Curl', at: 1, after: 'Incline DB Curl' }, ctx({ safeExIdx: 1, history: { 1: [{}] } }))).toBeNull();
    expect(partnerDeferMove({ engineName: 'Hammer Curl', at: 1, after: 'Incline DB Curl' }, ctx({ dropped: { 1: true } }))).toBeNull();
    expect(partnerDeferMove({ engineName: 'Incline DB Curl', at: 1, after: 'Hammer Curl' }, ctx())).toBeNull();
    expect(partnerDeferMove({ engineName: 'Leg Press', at: 1 }, ctx())).toBeNull();
  });
});

describe('live order — a friend pulled a lift forward ("Fa-l acum")', () => {
  it('my current not started → it becomes current; started → it comes next, the set in progress stays', () => {
    expect(partnerNowMove({ engineName: 'Pushdown', at: 1 }, ctx(), 0)).toEqual({ from: 3, to: 0 });
    expect(partnerNowMove({ engineName: 'Pushdown', at: 1 }, ctx({ history: { 0: [{}] } }), 1)).toEqual({ from: 3, to: 1 });
  });

  it('already my current / already next / started / not mine → nothing moves', () => {
    expect(partnerNowMove({ engineName: 'Lat Pulldown', at: 1 }, ctx(), 0)).toBeNull();
    expect(partnerNowMove({ engineName: 'Hammer Curl', at: 1 }, ctx({ history: { 0: [{}] } }), 1)).toBeNull();
    expect(partnerNowMove({ engineName: 'Incline DB Curl', at: 1 }, ctx({ history: { 2: [{}] } }), 0)).toBeNull();
    expect(partnerNowMove({ engineName: 'Leg Press', at: 1 }, ctx(), 0)).toBeNull();
  });
});

describe('sameLiveName — "Treci si tu" / "Randul tau" across the two phones', () => {
  it('the friend\'s Hammer Curl is my DB Hammer Curl Standing', () => {
    expect(sameLiveName('Hammer Curl', 'DB Hammer Curl Standing')).toBe(true);
    expect(sameLiveName('DB Hammer Curl Standing', 'Hammer Curl')).toBe(true);
  });
  it('different lifts stay different', () => {
    expect(sameLiveName('Hammer Curl', 'Incline DB Curl')).toBe(false);
    expect(sameLiveName(undefined, 'Hammer Curl')).toBe(false);
  });
});
