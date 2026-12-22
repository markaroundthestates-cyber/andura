// The "80%" range of the shown maintenance must hold the truth about 80% of the time.
// Synthetic people only: truth is known, water carries over from one day to the next.
import { describe, expect, it } from 'vitest';
import { addDaysIso, createRng, fitB2, guardedB2, makeForecast } from '../index';
import type { DayInput } from '../index';

const DAYS = 60;

function person(seed: number, weighInsPerWeek: number, carry: number): { days: DayInput[]; maintenance: number } {
  const r = createRng(seed);
  const maintenance = 2400 + 150 * r.normal();
  let trend = 90;
  let water = 0.7 * r.normal();
  const days: DayInput[] = [];
  for (let t = 0; t < DAYS; t++) {
    const eaten = 1900 + 200 * r.normal();
    const weighed = r.next() < weighInsPerWeek / 7;
    days.push({ intake: t === DAYS - 1 ? null : Math.round(eaten), weight: weighed ? Math.round((trend + water) * 10) / 10 : null });
    trend += (eaten - maintenance) / 7700;
    water = carry * water + Math.sqrt(1 - carry * carry) * 0.7 * r.normal();
  }
  return { days, maintenance };
}

function coverage(weighInsPerWeek: number, carry: number): number {
  let shown = 0;
  let held = 0;
  for (let i = 1; i <= 600; i++) {
    const p = person(i * 7919, weighInsPerWeek, carry);
    const fit = guardedB2(p.days, DAYS - 1);
    if (!fit) continue;
    shown++;
    if (p.maintenance >= fit.lo80 && p.maintenance <= fit.hi80) held++;
  }
  expect(shown).toBeGreaterThan(500);
  return held / shown;
}

describe('the 80% range of B2', () => {
  // The plain standard error gave about 57% and 46% here.
  it.each([3, 7])('%i weigh-ins a week, water that carries over: about 80%%', (perWeek) => {
    const c = coverage(perWeek, 0.6);
    expect(c).toBeGreaterThan(0.74);
    expect(c).toBeLessThan(0.86);
  });
  it('water that does not carry over: wider than needed, never narrower', () => {
    expect(coverage(3, 0)).toBeGreaterThan(0.8);
  });
  it('is symmetric around the number, and still unknown with fewer than 3 weigh-ins', () => {
    const { days } = person(7919, 3, 0.6);
    const fit = fitB2(days, DAYS - 1)!;
    expect(fit.hi80 - fit.maintenance).toBeCloseTo(fit.maintenance - fit.lo80, 6);
    const two = days.map((d, t) => ({ ...d, weight: t === 40 ? 90 : t === 55 ? 89 : null }));
    expect(fitB2(two, DAYS - 1)!.lo80).toBeNaN();
  });
  it('a written forecast holds the number and never this range', () => {
    const { days } = person(7919, 3, 0.6);
    const first = '2026-10-23';
    const origin = addDaysIso(first, DAYS - 1);
    const f = makeForecast({ days, dates: days.map((_, i) => addDaysIso(first, i)) }, [], origin, 1);
    expect(Object.keys(f.b2!)).toEqual(['w0', 'maintenance', 'path', 'shown']);
  });
});
