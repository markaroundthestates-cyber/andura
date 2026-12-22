// Metabolic M1: weigh-in slips and the one official reading. Synthetic values only.
import { describe, expect, it } from 'vitest';
import { cleanWeighIns } from '../clean';
import { readMetabolic } from '../reading';
import { createRng } from '../rng';
import type { DatedEvent } from '../reading';
import type { DatedValue } from '../summary';
import { addDaysIso, buildSeries, guardedB2 } from '../summary';

const TODAY = '2026-12-20';
const day = (back: number): string => addDaysIso(TODAY, -back);

/** A slow cut with daily logs; `kg` may bend the scale, n days up to today. */
function person(n: number, kg: (back: number) => number = () => 0): { w: DatedValue[]; k: DatedValue[] } {
  const w: DatedValue[] = [];
  const k: DatedValue[] = [];
  for (let b = n - 1; b >= 0; b--) {
    w.push([day(b), Math.round((78.4 + 0.05 * b + 0.35 * Math.sin(b * 2.1) + kg(b)) * 10) / 10]);
    if (b > 0) k.push([day(b), 1840 + ((b * 53) % 210)]);
  }
  return { w, k };
}
const read = (p: { w: DatedValue[]; k: DatedValue[] }, events: DatedEvent[] = [], honest = true) =>
  readMetabolic(buildSeries(p.w, p.k, TODAY), events, { honest });

describe('cleanWeighIns', () => {
  it('clean data goes through untouched', () => {
    const { w } = person(60);
    expect(cleanWeighIns(w)).toEqual({ kept: w, held: [] });
  });

  it('87.4 typed for 78.4 is held and no longer moves the maintenance', () => {
    const { w, k } = person(60);
    const typo = w.map(([d, kg]): DatedValue => (d === day(3) ? [d, kg + 9] : [d, kg]));
    const b2 = (x: readonly DatedValue[]) => guardedB2(buildSeries(x, k, TODAY).days, 59)!.maintenance;
    const { kept, held } = cleanWeighIns(typo);
    expect(held).toEqual([{ date: day(3), reason: 'unconfirmed' }]);
    expect(Math.abs(b2(typo) - b2(w))).toBeGreaterThan(200);
    expect(Math.abs(b2(kept) - b2(w))).toBeLessThan(60);
  });

  it('a slip today is held; the normal days beside a slip stay', () => {
    const { w } = person(3);
    w[2] = [TODAY, 69.1];
    expect(cleanWeighIns(w).held).toEqual([{ date: TODAY, reason: 'unconfirmed' }]);
    expect(cleanWeighIns([[day(4), 78.6], [day(2), 87.9], [day(0), 78.3]]).held.map((x) => x.date)).toEqual([day(2)]);
  });

  it('a second weigh-in at the new level brings both back', () => {
    const { w } = person(20);
    const moved = [...w.slice(0, -2), [day(1), 69.4], [day(0), 69.2]] as DatedValue[];
    expect(cleanWeighIns(moved).held).toEqual([]);
  });

  it('a real change after months off the scale is not a slip', () => {
    expect(cleanWeighIns([[day(200), 91.2], [day(198), 90.8], [day(196), 91], [day(0), 78.4]]).held).toEqual([]);
  });

  it('impossible values are held even alone; leap day and year end count as calendar days', () => {
    expect(cleanWeighIns([[day(0), 7.8]]).held).toEqual([{ date: day(0), reason: 'out-of-range' }]);
    const leap: DatedValue[] = [['2028-02-27', 78.2], ['2028-02-28', 78], ['2028-02-29', 88.1], ['2028-03-01', 78.1]];
    expect(cleanWeighIns(leap).held.map((x) => x.date)).toEqual(['2028-02-29']);
  });
});

describe('readMetabolic — honest', () => {
  it('no declared change: same numbers as before', () => {
    const p = person(70);
    const now = read(p);
    expect(now.hold).toBeNull();
    expect(now.figures.maintenance).toEqual(read(p, [], false).figures.maintenance);
    expect(now.figures.maintenance).not.toBeNull();
    expect(readMetabolic(buildSeries(p.w, p.k, TODAY), [], { honest: true, backtest: false }).figures.maintenance).toEqual(now.figures.maintenance);
  });

  it('winning the backtest never reads as validated', () => {
    // Three noisy weigh-ins a week, steady needs: the case the engine is best at.
    let won = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const rng = createRng(seed);
      const gauss = () => Math.sqrt(-2 * Math.log(Math.max(1e-9, rng.next()))) * Math.cos(2 * Math.PI * rng.next());
      const p = person(330, () => 0.7 * gauss());
      p.w = p.w.filter((_, i) => i % 7 === 0 || i % 7 === 2 || i % 7 === 5);
      if (read(p, [], false).status === 'Validat') won++;
      expect(read(p).status).not.toBe('Validat');
    }
    expect(won).toBeGreaterThan(0);
  });

  it('a declared change holds all three numbers and keeps the last stable one', () => {
    const p = person(90);
    const r = read(p, [{ date: day(4), kind: 'reverse_start' }]);
    expect(r.hold?.regime).toBe('TRANSITION');
    expect(r.figures).toMatchObject({ maintenance: null, trendKgWeek: null, engine: null });
    expect(r.hold?.lastStableMaintenance?.asOfDate).toBe(day(5));
    expect(read(p, [{ date: day(4), kind: 'reverse_start' }], false).figures.trendKgWeek).not.toBeNull();
  });

  it('after the change only clean days count: the creatine water is not read as food', () => {
    // 14 days of kernel from day 34; +1.5 kg of water arrives inside it, then nothing.
    const water = (b: number) => (b > 34 ? 0 : b > 24 ? (34 - b) * 0.15 : 1.5);
    const event: DatedEvent[] = [{ date: day(34), kind: 'creatine_start' }];
    const truth = read(person(90)).figures.maintenance!.value;
    const honest = read(person(90, water), event);
    expect(honest.hold).toBeNull();
    const err = (v: number) => Math.abs(v - truth);
    expect(err(honest.figures.maintenance!.value)).toBeLessThan(err(read(person(90, water), event, false).figures.maintenance?.value ?? 9999));
  });

  it('an old change never turns the noisy alarm on, nor takes the blame for missing weigh-ins', () => {
    const noisy = person(150, (b) => 1.5 * Math.sin(b * 12.9898) + (b % 11 === 0 ? 1.8 : 0));
    const old: DatedEvent[] = [{ date: day(140), kind: 'creatine_start' }];
    expect(read(noisy, old).hold).toBeNull();
    const thin = person(120);
    thin.w = thin.w.filter(([d]) => d < day(26));
    const r = read(thin, [{ date: day(110), kind: 'creatine_start' }]);
    expect(r.hold).toBeNull();
    expect(r.figures.maintenance).toBeNull();
  });

  it('too little data is calibration, not a hold', () => {
    const p = person(20);
    p.w = p.w.slice(-3);
    const r = read(p, [{ date: day(2), kind: 'travel_deload' }]);
    expect(r.status).toBe('Calibrare');
    expect(r.hold).toBeNull();
  });
});
