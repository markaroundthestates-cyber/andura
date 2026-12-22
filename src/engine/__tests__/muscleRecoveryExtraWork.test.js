// dp_recovery_extra_work_v1 (audit R4-042) — eight chest sets on Monday, one more on Tuesday:
// chest read rested sooner on Thursday than without the extra set.
import { afterEach, describe, expect, it } from 'vitest';
import { buildDoseScaledRecoveryHours, getRecoveryByGroup } from '../muscleRecovery.js';
import { MUSCLE_HEADS } from '../muscleMap.js';

const H = 3600000;
const DAY = 24 * H;
const MON = new Date('2026-12-14T18:00:00').getTime();
const chest = (n, ts) => Array.from({ length: n }, (_, i) => ({ ex: 'Flat Chest Press Machine', w: 50, reps: 10, rpe: 7.5, ts: ts + i * 150000 }));
// Six weeks of a normal four-set chest day, twice a week, up to the Thursday before.
const USUAL = [1, 2, 3, 4, 5, 6].flatMap((w) => [...chest(4, MON - w * 7 * DAY), ...chest(4, MON - w * 7 * DAY + 3 * DAY)]);
const RANK = { recovered: 0, partial: 1, fatigued: 2 };
const stateAt = (logs, now) => RANK[getRecoveryByGroup(logs, undefined, now, { doseScaling: true }).piept];
const off = () => localStorage.setItem('_devFlags', JSON.stringify({ dp_recovery_extra_work_v1: false }));
afterEach(() => localStorage.clear());

describe('extra work never shortens the recovery', () => {
  const big = [...USUAL, ...chest(8, MON)];
  const more = [...big, ...chest(1, MON + DAY)];

  it('one more set on Tuesday: chest is never read fresher, hour by hour', () => {
    for (let h = 25; h <= 14 * 24; h += 1) expect(stateAt(more, MON + h * H)).toBeGreaterThanOrEqual(stateAt(big, MON + h * H));
  });

  it('off: Thursday morning reads fresher with the extra set', () => {
    off();
    const hours = Array.from({ length: 120 }, (_, i) => MON + (25 + i) * H);
    expect(hours.some((t) => stateAt(more, t) < stateAt(big, t))).toBe(true);
  });

  it('a light day after a long break keeps the break in view', () => {
    const back = [...chest(4, MON - 30 * DAY), ...chest(4, MON)];
    const now = MON + 2 * DAY;
    const head = Object.keys(MUSCLE_HEADS).find((m) => buildDoseScaledRecoveryHours(back, now)[m] > MUSCLE_HEADS[m].recoveryHours);
    expect(buildDoseScaledRecoveryHours([...back, ...chest(1, MON + DAY)], now)[head])
      .toBeGreaterThanOrEqual(buildDoseScaledRecoveryHours(back, now)[head]);
  });

  it('a usual week keeps the plain hours', () => {
    const hours = buildDoseScaledRecoveryHours([...USUAL, ...chest(4, MON), ...chest(4, MON + 3 * DAY)], MON + 4 * DAY);
    for (const m of Object.keys(MUSCLE_HEADS)) expect(hours[m]).toBe(MUSCLE_HEADS[m].recoveryHours);
  });
});
