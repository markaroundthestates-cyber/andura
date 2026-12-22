import { describe, it, expect } from 'vitest';
import { scaleEnergyBalance } from '../scaleEnergyBalance.js';

// The founder's real weigh-ins (account dump 2026-12-14).
const DANIEL = [
  ['2026-09-02', 94], ['2026-09-15', 91.3], ['2026-09-28', 89.5], ['2026-09-29', 88.7],
  ['2026-10-01', 88.2], ['2026-10-03', 88], ['2026-10-09', 87], ['2026-10-13', 86.6],
  ['2026-10-14', 86.5], ['2026-11-03', 83.3], ['2026-11-05', 82.9], ['2026-11-06', 82.2],
  ['2026-11-16', 81.8], ['2026-11-17', 81.4], ['2026-11-19', 80.8], ['2026-12-03', 79.1],
  ['2026-12-07', 79],
].map(([date, kg]) => ({ date, kg }));
const DEC14 = Date.parse('2026-12-14T08:00:00Z');

describe('scaleEnergyBalance', () => {
  it('reads his 6-week cut off the scale (~0.9 kg/week ≈ 1000 kcal/day)', () => {
    const r = scaleEnergyBalance(DANIEL, { nowMs: DEC14 });
    expect(r).not.toBeNull();
    expect(r.weighIns).toBe(8);
    expect(r.kcalPerDay).toBeGreaterThan(850);
    expect(r.kcalPerDay).toBeLessThan(1150);
  });

  it('ignores the 14 days after a phase change (his 11-17 switch leaves 2 weigh-ins → plan)', () => {
    expect(scaleEnergyBalance(DANIEL, { nowMs: DEC14, phaseChangeDate: '2026-11-17' })).toBeNull();
  });

  it('an abandoned scale falls back: last weigh-in older than 14 days', () => {
    expect(scaleEnergyBalance(DANIEL, { nowMs: Date.parse('2026-12-22T08:00:00Z') })).toBeNull();
  });

  it('a 7.7-for-77 slip is dropped, the trend is unchanged', () => {
    const slip = [...DANIEL, { date: '2026-12-10', kg: 7.9 }];
    expect(scaleEnergyBalance(slip, { nowMs: DEC14 })).toEqual(scaleEnergyBalance(DANIEL, { nowMs: DEC14 }));
  });

  it('one salty day does not move the trend much (Theil-Sen)', () => {
    const salty = DANIEL.map((e) => (e.date === '2026-11-16' ? { ...e, kg: 83.6 } : e));
    const base = scaleEnergyBalance(DANIEL, { nowMs: DEC14 }).kcalPerDay;
    expect(Math.abs(scaleEnergyBalance(salty, { nowMs: DEC14 }).kcalPerDay - base)).toBeLessThan(150);
  });

  it('a short burst of weigh-ins (span < 3 weeks) is not a trend', () => {
    const burst = ['2026-12-01', '2026-12-03', '2026-12-05', '2026-12-08', '2026-12-10']
      .map((date, i) => ({ date, kg: 80 - i * 0.4 }));
    expect(scaleEnergyBalance(burst, { nowMs: DEC14 })).toBeNull();
  });

  it('a gaining scale reads as a surplus (negative kcal)', () => {
    const gain = [0, 7, 14, 21, 28, 35].map((d, i) => ({
      date: new Date(Date.parse('2026-11-04') + d * 86400000).toISOString().slice(0, 10),
      kg: 80 + i * 0.25,
    }));
    const r = scaleEnergyBalance(gain, { nowMs: DEC14 });
    expect(r.kcalPerDay).toBeLessThan(-200);
  });

  it('ten daily weigh-ins do not outvote the month (dp_scale_week_pairs_v1, audit R5-017)', () => {
    // 82 → 80.5 in 30 days (0.35 kg a week); the last ten days, weighed daily, drop faster.
    const day = (ago) => new Date(Date.parse('2026-12-14') - ago * 86400000).toISOString().slice(0, 10);
    const log = [[30, 82], [23, 81.8], [16, 81.5], ...Array.from({ length: 10 }, (_, i) => [9 - i, 81.4 - i * 0.1])]
      .map(([ago, kg]) => ({ date: day(ago), kg }));
    const perWeek = (weekPairs) => (scaleEnergyBalance(log, { nowMs: DEC14, weekPairs }).kcalPerDay * 7) / 7700;
    expect(perWeek(false)).toBeCloseTo(0.7, 1);
    expect(perWeek(true)).toBeGreaterThan(0.25);
    expect(perWeek(true)).toBeLessThan(0.45);
  });

  it('an implausible rate (> 1.5% bodyweight/week) is not trusted', () => {
    const crash = [0, 7, 14, 21, 28].map((d, i) => ({
      date: new Date(Date.parse('2026-11-12') + d * 86400000).toISOString().slice(0, 10),
      kg: 90 - i * 1.6,
    }));
    expect(scaleEnergyBalance(crash, { nowMs: DEC14 })).toBeNull();
  });
});
