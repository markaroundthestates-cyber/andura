// dp_stack_top_v1 — at the heaviest load of the machine the reps are the progression: never a
// load the stack does not have, never the same target for good, never called stagnant for it.
// Without an entered stack there is no top.

import { describe, it, expect, beforeEach } from 'vitest';
import { DP } from '../dp.js';
import { upsertGym, setGymStack } from '../dp/gymProfile.js';
import { detectStagnation } from '../stagnationDetector.js';
import { findProposal } from '../liftProposal.js';
import { stackMaxedOut } from '../dp/stackTop.js';
import { roundToEquipmentWeight } from '../../config/weights.js';
import { whyForExercise } from '../../react/lib/whyReason';
import { isReviewed } from '../exerciseConsensus.js';

const DAY = 86400000;
const T0 = new Date('2026-06-01T18:00:00').getTime();
const STACK = Array.from({ length: 15 }, (_, i) => 10 + 5 * i); // 10..80

const flags = (/** @type {boolean} */ on) => localStorage.setItem('_devFlags', JSON.stringify({ dp_stack_top_v1: on }));
function gym(type = 'bailib_stack', stack = STACK) {
  upsertGym({ id: 'g', name: 'g', stacks: {} });
  setGymStack('g', type, stack);
}
/** @param {Array<any>} sessions [kg, reps[], rpe], oldest first, 4 days apart */
function log(ex, sessions) {
  const rows = sessions.flatMap(([w, reps, rpe = 7.5], s) => reps.map((/** @type {number} */ r, /** @type {number} */ i) => ({
    ex, w, reps: r, rpe, ts: T0 + s * 4 * DAY + i * 180000, session: s + 1,
  })));
  localStorage.setItem('logs', JSON.stringify(rows.reverse()));
  return T0 + sessions.length * 4 * DAY;
}
const rec = (/** @type {string} */ ex, /** @type {number} */ ts) => DP.getSmartRecommendation(ex, null, null, ts, null, [], {});

/** 20 sessions of somebody who follows the coach and gets a little stronger. */
function follow(ex, start, sessions = 20) {
  const done = [[start.kg, [start.reps, start.reps, start.reps - 1]]];
  const asked = [];
  let able = start.kg * (1 + (start.reps + 2.5) / 30);
  for (let s = 0; s < sessions; s++) {
    const r = rec(ex, log(ex, done));
    asked.push(r);
    const can = Math.floor((able / r.kg - 1) * 30 - 1e-4);
    const reps = Math.min(r.repsTarget, can);
    done.push([r.kg, [reps, reps, reps - 1], reps < r.repsTarget ? 9.5 : can - reps >= 3 ? 6.5 : can > reps ? 7.5 : 8.5]);
    able *= 1.008;
  }
  return { asked, done };
}

beforeEach(() => localStorage.clear());

describe('at the top of an entered stack', () => {
  it('Cable Row 80 kg, the last pin: the reps go on, the load never does', () => {
    flags(true); gym();
    const { asked, done } = follow('Cable Row', { kg: 80, reps: 11 });
    expect(asked.every((r) => r.kg <= 80)).toBe(true);
    expect(asked.at(-1).repsTarget).toBeGreaterThanOrEqual(15);
    expect(asked.map((r) => r.status)).not.toContain('STAGNANT +SET');
    log('Cable Row', done);
    expect(detectStagnation('Cable Row', JSON.parse(localStorage.getItem('logs'))).stagnationWeeks).toBe(0);
  });

  it('before: 80 x 12 for good, called stagnant', () => {
    flags(false); gym();
    const { asked } = follow('Cable Row', { kg: 80, reps: 11 });
    expect(Math.max(...asked.map((r) => r.repsTarget))).toBe(12);
    expect(asked.map((r) => r.status)).toContain('STAGNANT +SET');
  });

  it('one more than the middle set; the same after a hard session; the range shown follows', () => {
    flags(true); gym();
    const easy = rec('Cable Row', log('Cable Row', [[80, [12, 12, 11]], [80, [14, 14, 12]]]));
    expect([easy.kg, easy.repsTarget, easy.repsRange, easy.status]).toEqual([80, 15, '14–16', 'TOP REPS']);
    const hard = rec('Cable Row', log('Cable Row', [[80, [13, 13, 12]], [80, [14, 14, 12], 8.5]]));
    expect([hard.kg, hard.repsTarget, hard.status]).toEqual([80, 14, 'TOP HOLD']);
  });

  it('back on the last pin after a lighter session: near his reps, not from 8 again', () => {
    flags(true); gym();
    const r = rec('Cable Row', log('Cable Row', [[80, [16, 16, 15]], [75, [16, 16, 16], 6.5]]));
    expect([r.kg, r.repsTarget]).toEqual([80, 15]);
  });

  it('Leg Extension 100 kg goes past 20 reps; 30 is enough, then another lift is offered', () => {
    flags(true); gym('leg_extension', [20, 40, 60, 70, 80, 90, 100]);
    expect(rec('Leg Extension', log('Leg Extension', [[100, [20, 20, 19]], [100, [22, 22, 21]]])).repsTarget).toBe(23);
    const ts = log('Leg Extension', [[100, [30, 30, 28]], [100, [30, 30, 29]]]);
    const r = rec('Leg Extension', ts);
    expect([r.kg, r.repsTarget, r.status]).toEqual([100, 30, 'TOP SLOW']);
    expect(stackMaxedOut('Leg Extension', DP.getLogs('Leg Extension', 24))).toBe(true);
  });

  it('a lift out of reps on its machine is a reason to ask about another one', () => {
    const ask = (/** @type {boolean} */ maxed) => findProposal(['Cable Curl'], {
      nowMs: T0, firstMs: T0 - 90 * DAY, state: { swaps: [], refused: [], refusals: 0, lastAt: 0 },
      regular: new Map([['Cable Curl', 5]]), lastDone: new Map(), advanced: false, allowed: () => true,
      stalledWeeks: () => 0, maxedOut: () => maxed,
    });
    expect(isReviewed('Cable Curl')).toBe(true);
    expect([ask(false), ask(true)]).toEqual([null, { from: 'Cable Curl', to: 'Machine Seated Curl', reason: 'top' }]);
  });

  it('the reason he reads', () => {
    flags(true); gym();
    const r = rec('Cable Row', log('Cable Row', [[80, [12, 12, 12]], [80, [13, 13, 13]]]));
    expect(whyForExercise({ name: 'Cable Row', targetKg: r.kg, recReason: { status: r.status, note: r.progressionNote } })).toBe('why.reason.stackTop');
  });
});

describe('no entered stack, no top', () => {
  it('80 kg is only where the generic list ends: 80 x 12 is followed by 85', () => {
    gym('dumbbell', [10, 20, 30]); // a gym, but not this station
    const ts = log('Cable Row', [[80, [12, 12, 12]], [80, [12, 12, 12]], [80, [12, 12, 12]]]);
    flags(false);
    expect(rec('Cable Row', ts).kg).toBe(80);
    flags(true);
    const r = rec('Cable Row', ts);
    expect([r.kg, r.repsTarget]).toEqual([85, 8]);
    expect(roundToEquipmentWeight(85, 'Cable Row')).toBe(85);
  });

  it('never lifted more than 60 of a stack to 80: 65 comes next', () => {
    flags(true); gym();
    expect(rec('Cable Row', log('Cable Row', [[60, [12, 12, 12]], [60, [12, 12, 12]]])).kg).toBe(65);
  });
});

it('everybody under the top of the machine gets the same recommendation as before', () => {
  let seed = 7;
  const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const lifts = [['Cable Row', 40], ['Lat Pulldown', 45], ['Leg Extension', 50], ['Leg Curl', 40], ['Flat DB Press', 22.5], ['Pec Deck', 35], ['Barbell Back Squat (High Bar)', 80], ['Cable Curl', 20]];
  let compared = 0;
  for (let n = 0; n < 48; n++) {
    const [ex, base] = lifts[n % lifts.length];
    localStorage.clear();
    if (n % 2) gym('bailib_stack', [...STACK, 85, 90, 95, 100]);
    const sessions = Array.from({ length: 3 + (n % 5) }, () => {
      const reps = 7 + Math.floor(rnd() * 7);
      return [base + (rnd() < 0.3 ? 5 : 0), [reps, reps, reps - 1], [6.5, 7.5, 7.5, 8.5, 9.5][Math.floor(rnd() * 5)]];
    });
    const ts = log(ex, sessions);
    const stored = localStorage.getItem('logs');
    const run = (/** @type {boolean} */ on) => { flags(on); localStorage.removeItem(`ex-extra-sets-${ex}`); localStorage.setItem('logs', stored); return rec(ex, ts); };
    expect(run(true), `${ex} ${JSON.stringify(sessions)}`).toEqual(run(false));
    compared++;
  }
  expect(compared).toBe(48);
});
