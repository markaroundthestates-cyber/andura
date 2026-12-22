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
const upTo = (day: string) => ({ weights: weights.filter(([d]) => d <= day), kcal: kcal.filter(([d]) => d <= day) });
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
  const s = scoreForecast(f, upTo(today), [{ date: '2026-12-30', kind: 'creatine_start' }], 2);
  expect(s.weighIns).toEqual(weights.filter(([d]) => d > ORIGIN && d <= '2027-01-04').map(([d, kg]) => [(Date.parse(d) - Date.parse(ORIGIN)) / 864e5, kg]));
  expect(s.intake.every(([h]) => h >= 0 && h <= 13)).toBe(true);
  expect(s.intake.length).toBeGreaterThan(8);
  expect(s.adjusting).toBe(true);
  expect(scoreForecast(f, upTo(today), [], 2).adjusting).toBe(false);
});

it('a food pause of over 15 days inside the window takes no weigh-in, meal or event out of the score', () => {
  const today = addDaysIso(ORIGIN, 17);
  const f = makeForecast(asOf(ORIGIN), [], ORIGIN, 1);
  const events = [{ date: '2026-12-18', kind: 'creatine_start' as const }];
  const full = scoreForecast(f, upTo(today), events, 2);
  // Last meal on the origin, the next one 16 days later.
  const kept = kcal.filter(([d]) => d <= ORIGIN || (d >= addDaysIso(ORIGIN, 16) && d <= today));
  const s = scoreForecast(f, { ...upTo(today), kcal: kept }, events, 2);
  expect(s).toEqual({ ...full, intake: full.intake.filter(([h]) => h === 0) });
  expect(s.weighIns.length).toBeGreaterThan(LEDGER_RULES.minWeighIns);
  expect(s.adjusting).toBe(true);
  expect(ledgerReport({ forecasts: [f], scores: [s] }, today).windows[0]!.state).toBe('counted');
});

describe('a forecast already written (stored text from commit 429c8353, before the scoring repair)', () => {
  const STORED = '{"id":"2026-12-21|p1","createdAt":1797930000000,"origin":"2026-12-21","protocol":1,"model":"v2.1","regime":"TRANSITION","b2":{"w0":82.085,"maintenance":2520,"path":[81.981,81.876,81.771,81.667,81.562,81.457,81.352,81.248,81.143,81.038,80.934,80.829,80.724,80.62],"shown":false},"v2":{"w0":82.17,"tdee":2320,"mean":[82.097,82.023,81.95,81.877,81.803,81.73,81.657,81.584,81.51,81.437,81.364,81.291,81.217,81.144],"lo80":[80.98,80.902,80.824,80.745,80.666,80.585,80.504,80.422,80.339,80.254,80.169,80.082,79.993,79.904],"hi80":[83.213,83.144,83.076,83.008,82.941,82.875,82.81,82.745,82.682,82.62,82.559,82.499,82.441,82.384]}}';
  const SCORED = '{"id":"2026-12-21|p1","createdAt":1799310000000,"weighIns":[[1,81.8],[2,83.1],[3,81.7],[4,82.5],[5,82.2],[7,82.3],[8,81.3],[9,81.3],[10,80],[11,80.8],[12,81.2],[13,81.3]],"intake":[[0,1853],[1,1924],[2,1448],[3,1696],[4,1655],[5,1240],[6,1690],[7,1703],[8,1207],[9,1748],[10,2035],[11,2041],[12,2154],[13,1448]],"adjusting":true}';
  const events = [{ date: '2026-12-10', kind: 'intake_step' as const }];
  it('the same data still writes the same record, byte for byte', () => {
    expect(JSON.stringify(makeForecast(asOf(ORIGIN), events, ORIGIN, 1797930000000))).toBe(STORED);
  });
  it('it is due, scored and counted; without a pause the score is the one the old code gave', () => {
    const f = JSON.parse(STORED) as MetabolicForecast;
    const today = '2027-01-07';
    expect(ledgerDue({ forecasts: [f], scores: [] }, today).score).toEqual([f]);
    const s = scoreForecast(f, upTo(today), events, 1799310000000);
    expect(JSON.stringify(s)).toBe(SCORED);
    expect(ledgerReport({ forecasts: [f], scores: [s] }, today)).toMatchObject({ counted: 1, windows: [{ state: 'counted' }, { state: 'missed' }] });
    expect(JSON.stringify(f)).toBe(STORED);
  });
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
