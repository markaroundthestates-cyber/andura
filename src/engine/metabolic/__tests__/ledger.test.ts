// The prospective ledger: frozen before the outcome, nothing dropped, one verdict.
import { describe, expect, it } from 'vitest';
import {
  HORIZON, LEDGER_MODEL, LEDGER_RULES, addDaysIso, buildSeries, forecastId, ledgerDue, ledgerReport,
  makeForecast, predictB1, predictB2, scoreForecast,
} from '../index';
import type { MetabolicForecast, MetabolicScore } from '../index';
import { synthesize } from './synth';

const ORIGIN = '2026-12-21';
const START = addDaysIso(ORIGIN, -89);
const synth = synthesize({ seed: 7, days: 120, tdee: () => 2400, weighInsPerWeek: 4, bias: 1, w0: 90 });
const weights = synth.days.flatMap((d, i) => (d.weight === null ? [] : [[addDaysIso(START, i), d.weight] as [string, number]]));
const kcal = synth.days.flatMap((d, i) => (d.intake === null ? [] : [[addDaysIso(START, i), d.intake] as [string, number]]));
const asOf = (day: string) => buildSeries(weights.filter(([d]) => d <= day), kcal.filter(([d]) => d <= day), day);

describe('calendar', () => {
  const empty = { forecasts: [], scores: [] };
  it('first origin is Monday 2026-12-21, written on the 22nd or 23rd, then every 14 days', () => {
    const days = Array.from({ length: 32 }, (_, i) => addDaysIso('2026-12-20', i));
    const open = days.filter((d) => ledgerDue(empty, d).freeze !== null).map((d) => [d, ledgerDue(empty, d).freeze]);
    expect(open).toEqual([
      ['2026-12-22', '2026-12-21'], ['2026-12-23', '2026-12-21'],
      ['2027-01-05', '2027-01-04'], ['2027-01-06', '2027-01-04'],
      ['2027-01-19', '2027-01-18'], ['2027-01-20', '2027-01-18'],
    ]);
  });
  it('never asks twice, and scores only a closed window with a forecast', () => {
    const f = makeForecast(asOf(ORIGIN), [], ORIGIN, 1);
    const l = { forecasts: [f], scores: [] as MetabolicScore[] };
    expect(ledgerDue(l, '2026-12-22')).toEqual({ freeze: null, score: [] });
    expect(ledgerDue(l, addDaysIso(ORIGIN, 16)).score).toEqual([]);
    expect(ledgerDue(l, addDaysIso(ORIGIN, 17)).score).toEqual([f]);
    l.scores.push({ id: f.id, createdAt: 2, weighIns: [], intake: [], adjusting: false });
    expect(ledgerDue(l, addDaysIso(ORIGIN, 17)).score).toEqual([]);
    const skipped = { ...f, skipped: 'short' as const };
    expect(ledgerDue({ forecasts: [skipped], scores: [] }, addDaysIso(ORIGIN, 17)).score).toEqual([]);
  });
});

describe('the forecast', () => {
  it('GOLDEN: a change here means LEDGER_MODEL must change too (the count restarts)', () => {
    const f = makeForecast(asOf(ORIGIN), [{ date: '2026-12-10', kind: 'intake_step' }], ORIGIN, 1);
    expect({ model: f.model, b2: [f.b2!.w0, f.b2!.maintenance, f.b2!.path[13]], v2: [f.v2!.w0, f.v2!.tdee, f.v2!.mean[13], f.v2!.lo80[13], f.v2!.hi80[13]] }).toMatchInlineSnapshot(`
      {
        "b2": [
          82.085,
          2520,
          80.62,
        ],
        "model": "v2.1",
        "v2": [
          82.17,
          2320,
          81.144,
          79.904,
          82.384,
        ],
      }
    `);
  });
  it('a series that runs past the origin is refused', () => {
    expect(() => makeForecast(asOf('2026-12-22'), [], ORIGIN, 1)).toThrow();
  });
  it('with unknown food the maintenance model is exactly the trend line: one simple model, not two', () => {
    const { days } = asOf(ORIGIN);
    const b1 = predictB1(days, days.length - 1, HORIZON);
    predictB2(days, days.length - 1, new Array<null>(HORIZON).fill(null), HORIZON).forEach((w, i) => expect(w).toBeCloseTo(b1[i]!, 9));
  });
  it('an event after the origin changes nothing; one before it does', () => {
    const plain = makeForecast(asOf(ORIGIN), [], ORIGIN, 1);
    expect(makeForecast(asOf(ORIGIN), [{ date: '2026-12-22', kind: 'reverse_start' }], ORIGIN, 1)).toEqual(plain);
    const held = makeForecast(asOf(ORIGIN), [{ date: '2026-12-18', kind: 'reverse_start' }], ORIGIN, 1);
    expect(held.regime).toBe('TRANSITION');
    expect(held.b2).toEqual({ ...plain.b2, shown: false }); // still written: no skipping the hard windows
    expect(held.v2).not.toEqual(plain.v2);
    expect(JSON.stringify(held)).not.toContain('reverse');
  });
  it('too little data or a paused food log is kept as a skipped window', () => {
    expect(makeForecast({ dates: [], days: [] }, [], ORIGIN, 1)).toMatchObject({ skipped: 'short' });
    const paused = buildSeries(weights.filter(([d]) => d <= ORIGIN), kcal.filter(([d]) => d <= '2026-12-01'), ORIGIN);
    expect(makeForecast(paused, [], ORIGIN, 1)).toMatchObject({ skipped: 'paused' });
  });
});

it('the score keeps the window only: days 1..14 of weigh-ins, 0..13 of food', () => {
  const today = addDaysIso(ORIGIN, 17);
  const f = makeForecast(asOf(ORIGIN), [], ORIGIN, 1);
  const s = scoreForecast(f, asOf(today), [{ date: '2026-12-30', kind: 'creatine_start' }], 2);
  expect(s.weighIns).toEqual(weights.filter(([d]) => d > ORIGIN && d <= '2027-01-04').map(([d, kg]) => [(Date.parse(d) - Date.parse(ORIGIN)) / 864e5, kg]));
  expect(s.intake.every(([h]) => h >= 0 && h <= 13)).toBe(true);
  expect(s.intake.length).toBeGreaterThan(8);
  expect(s.adjusting).toBe(true);
  expect(scoreForecast(f, asOf(today), [], 2).adjusting).toBe(false);
});

describe('the report', () => {
  const path = (slope: number) => Array.from({ length: HORIZON }, (_, i) => 90 + slope * (i + 1));
  // Truth: flat at 90. The engine says flat; the simple model drifts by `drift` kg/day.
  const pair = (k: number, drift: number, over: Partial<MetabolicForecast> = {}, n = 4): [MetabolicForecast, MetabolicScore] => {
    const origin = addDaysIso(ORIGIN, 14 * k);
    const mean = path(0);
    return [
      {
        id: forecastId(origin), createdAt: 1, origin, protocol: 1, model: LEDGER_MODEL, regime: 'STABLE',
        b2: { w0: 90, maintenance: 2000, path: path(drift), shown: true },
        v2: { w0: 90, tdee: 2000, mean, lo80: mean.map((w) => w - 1), hi80: mean.map((w) => w + 1) }, ...over,
      },
      { id: forecastId(origin), createdAt: 2, weighIns: [2, 6, 10, 14].slice(0, n).map((h) => [h, 90.1] as [number, number]), intake: [], adjusting: k === 3 },
    ];
  };
  const build = (ps: Array<[MetabolicForecast, MetabolicScore]>) => ({ forecasts: ps.map((p) => p[0]), scores: ps.map((p) => p[1]) });
  const END = addDaysIso(ORIGIN, 14 * 30);

  it('no verdict before 12 counted windows, and the report does not say who leads', () => {
    const r = ledgerReport(build(Array.from({ length: 11 }, (_, k) => pair(k, -0.1))), addDaysIso(ORIGIN, 14 * 11));
    expect(r).toMatchObject({ counted: 11, needed: 12, verdict: null });
    expect(Object.keys(r).sort()).toEqual(['counted', 'needed', 'verdict', 'windows']);
  });
  it('at 12 the rule speaks, and later windows never change it', () => {
    const won = Array.from({ length: 12 }, (_, k) => pair(k, -0.1));
    const v = ledgerReport(build(won), END).verdict!;
    expect(v.proven).toBe(true);
    expect(v.adjustingWindows).toBe(1);
    expect(v.track.coverage80).toBe(1);
    expect(v.withFood.engine).toBeCloseTo(0.1, 6);
    const later = [...won, ...Array.from({ length: 5 }, (_, k) => pair(12 + k, 0))];
    expect(ledgerReport(build(later), END).verdict).toEqual(v);
  });
  it('equal models → not proven', () => {
    expect(ledgerReport(build(Array.from({ length: 12 }, (_, k) => pair(k, 0))), END).verdict!.proven).toBe(false);
  });
  it('lost, skipped, thin and other-model windows stay visible and never count', () => {
    const ps = [pair(0, 0), pair(2, 0, { skipped: 'paused' }), pair(3, 0, {}, 2), pair(4, 0, { model: 'v1' }), pair(5, 0)];
    const l = build(ps);
    l.scores.pop();
    const r = ledgerReport(l, addDaysIso(ORIGIN, 14 * 5 + 3));
    expect(r.windows.map((w) => w.state)).toEqual(['counted', 'missed', 'skipped', 'few-weigh-ins', 'other-model', 'open']);
    expect(r.counted).toBe(1);
  });
});

it('the rules as declared (README, D188)', () => {
  expect(LEDGER_RULES).toEqual({ phase: 4, freezeDays: 2, scoreAfterDays: 17, minWeighIns: 3, windows: 12 });
});
