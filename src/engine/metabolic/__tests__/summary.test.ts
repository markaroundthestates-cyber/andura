import { describe, expect, it } from 'vitest';
import { fitB2, predictB2 } from '../baselines';
import type { DatedValue } from '../summary';
import type { MetabolicSummary } from '../summary';
import { B2_RULES, LOGGING_GAP_DAYS, addDaysIso, buildSeries, energyBand, guardedB2, loggingStart, predictPlan, summarize, todayFigures } from '../summary';
import { synthesize } from './synth';

const TODAY = '2026-12-16';

/** Synthetic days -> dated lists ending today (synthetic values only). */
function dated(n = 140, seed = 3): { weights: DatedValue[]; kcal: DatedValue[] } {
  const s = synthesize({ seed, days: n, tdee: () => 2780 });
  const weights: DatedValue[] = [];
  const kcal: DatedValue[] = [];
  s.days.forEach((d, i) => {
    const date = addDaysIso(TODAY, i - (n - 1));
    if (d.weight !== null) weights.push([date, d.weight]);
    if (d.intake !== null) kcal.push([date, d.intake]);
  });
  return { weights, kcal };
}

describe('addDaysIso', () => {
  it('crosses months, years and DST weekends', () => {
    expect(addDaysIso('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDaysIso('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDaysIso('2026-10-24', 2)).toBe('2026-10-26');
  });
});

describe('buildSeries', () => {
  it('one day per date from the first data day to today; last value per date wins; today intake left out', () => {
    const s = buildSeries(
      [['2026-12-10', 86.4], ['2026-12-12', 86.1], ['2026-12-12', 85.9]],
      [['2026-12-11', 2210], ['2026-12-16', 900]],
      TODAY,
    );
    expect(s.dates[0]).toBe('2026-12-10');
    expect(s.dates[s.dates.length - 1]).toBe(TODAY);
    expect(s.days).toHaveLength(7);
    expect(s.days[2]).toEqual({ intake: null, weight: 85.9 });
    expect(s.days[1]).toEqual({ intake: 2210, weight: null });
    expect(s.days[6]).toEqual({ intake: null, weight: null });
  });

  it('drops dates outside the 365-day window, future dates and junk', () => {
    const s = buildSeries(
      [['2025-12-16', 92.3], ['2025-12-17', 92.1], ['2026-12-20', 80], ['bad', 81], ['2026-12-01', Number.NaN]],
      [['2026-12-01', 0]],
      TODAY,
    );
    expect(s.dates[0]).toBe('2025-12-17');
    expect(s.dates).toHaveLength(365);
  });

  it('empty input -> empty series', () => {
    expect(buildSeries([], [], TODAY)).toEqual({ dates: [], days: [] });
  });
});

describe('summarize', () => {
  it('Calibrare with too little data, no throw', () => {
    const s = summarize(buildSeries([['2026-12-14', 86.4], ['2026-12-15', 86.2]], [['2026-12-14', 2200]], TODAY));
    expect(s.status).toBe('Calibrare');
    expect(s.validation).toBeNull();
    expect(s.weighIns).toBe(2);
  });

  it('B2 maintenance matches predictB2 at the same origin and the engine runs in shadow', () => {
    const { weights, kcal } = dated();
    const s = summarize(buildSeries(weights, kcal, TODAY));
    expect(s.status).not.toBe('Calibrare');
    const origin = s.series.days.length - 1;
    const b2 = fitB2(s.series.days, origin)!;
    expect(s.b2?.maintenance).toBeCloseTo(b2.maintenance, 9);
    // predictB2 one day ahead at intake = M stays flat at the regression weight.
    expect(predictB2(s.series.days, origin, [b2.maintenance], 1)[0]).toBeCloseTo(b2.atOrigin, 9);
    expect(s.b2!.lo80).toBeLessThan(s.b2!.maintenance);
    expect(s.b2!.hi80).toBeGreaterThan(s.b2!.maintenance);
    expect(s.engine?.trend).toHaveLength(s.series.days.length);
    expect(s.validation?.horizons.length).toBeGreaterThan(0);
  });

  it('predictPlan: more kcal -> heavier, deterministic', () => {
    const { weights, kcal } = dated();
    const s = summarize(buildSeries(weights, kcal, TODAY));
    const lo = predictPlan(s, 1800, 28);
    const hi = predictPlan(s, 2600, 28);
    expect(hi.b2!.mean).toBeGreaterThan(lo.b2!.mean);
    expect(hi.engine!.mean).toBeGreaterThan(lo.engine!.mean);
    expect(hi.engine!.lo80).toBeLessThan(hi.engine!.mean);
    expect(predictPlan(s, 2600, 28)).toEqual(hi);
  });
});

describe('energyBand', () => {
  it('±150 kcal band around maintenance', () => {
    expect(energyBand(2349, 2500)).toBe('deficit');
    expect(energyBand(2350, 2500)).toBe('mentenanta');
    expect(energyBand(2650, 2500)).toBe('mentenanta');
    expect(energyBand(2651, 2500)).toBe('surplus');
    expect(energyBand(null, 2500)).toBeNull();
  });
});

describe('loggingStart', () => {
  it('starts the series at the latest continuous logging stretch', () => {
    // A lone kcal day months earlier must not pull pre-logging weigh-ins into the model.
    const weights: [string, number][] = [['2026-03-01', 100], ['2026-06-01', 95], ['2026-12-01', 80], ['2026-12-10', 79]];
    const kcal: [string, number][] = [['2026-06-24', 2000], ['2026-11-20', 1500], ['2026-11-30', 1500], ['2026-12-12', 1600]];
    const s = buildSeries(weights, kcal, TODAY);
    expect(s.dates[0]).toBe('2026-11-20');
    expect(s.days.filter((d) => d.weight !== null)).toHaveLength(2);
  });
  it('keeps the first data day when nothing is logged', () => {
    expect(loggingStart([])).toBeNull();
    const s = buildSeries([['2026-12-01', 80], ['2026-12-10', 79]], [], TODAY);
    expect(s.dates[0]).toBe('2026-12-01');
  });
});

/** Daily weigh-ins + daily kcal for `n` closed days ending yesterday, steady cut (synthetic). */
function steady(n: number, opts: { kcalFrom?: number; kcalTo?: number; weighEvery?: number } = {}): { weights: DatedValue[]; kcal: DatedValue[] } {
  const weights: DatedValue[] = [];
  const kcal: DatedValue[] = [];
  for (let i = n; i >= 0; i--) {
    const d = addDaysIso(TODAY, -i);
    const t = n - i;
    if (t % (opts.weighEvery ?? 2) === 0) weights.push([d, Math.round((88 - 0.06 * t + 0.3 * Math.sin(t * 1.9)) * 10) / 10]);
    if (i > 0 && i >= (opts.kcalTo ?? 0) && i <= (opts.kcalFrom ?? n)) kcal.push([d, 2100 + ((t * 41) % 160)]);
  }
  return { weights, kcal };
}

describe('food-log gate (Codex review 12-16)', () => {
  it('no logged intake at all: no engine TDEE, no B2, no backtest; weigh-ins still in the series', () => {
    const { weights } = steady(80);
    const s = summarize(buildSeries(weights, [], TODAY));
    expect(s.foodLog).toBe('short');
    expect(s.status).toBe('Calibrare');
    expect(s.engine).toBeNull();
    expect(s.b2).toBeNull();
    expect(s.validation).toBeNull();
    expect(s.weighIns).toBe(weights.length);
    expect(predictPlan(s, 2000, 28)).toEqual({ b2: null, engine: null });
    expect(todayFigures(s)).toMatchObject({ maintenance: null, trendKgWeek: null, engine: null, verdict: null, accuracy: null });
  });

  it('fewer than 14 closed logged days: Calibrare', () => {
    const { weights, kcal } = steady(60, { kcalFrom: 13 });
    const s = summarize(buildSeries(weights, kcal, TODAY));
    expect(s.loggedDays).toBe(13);
    expect(s.foodLog).toBe('short');
    expect(s.engine).toBeNull();
  });

  it('food logging stopped more than LOGGING_GAP_DAYS ago: paused, every estimate suspended', () => {
    // Logged until 15 days ago, weigh-ins continue to today.
    const { weights, kcal } = steady(100, { kcalTo: LOGGING_GAP_DAYS + 1 });
    const s = summarize(buildSeries(weights, kcal, TODAY));
    expect(s.foodLog).toBe('paused');
    expect(s.status).toBe('Calibrare');
    expect(s.b2).toBeNull();
    expect(s.engine).toBeNull();
    expect(s.validation).toBeNull();
    // Exactly LOGGING_GAP_DAYS ago is still inside the stretch.
    const ok = steady(100, { kcalTo: LOGGING_GAP_DAYS });
    expect(summarize(buildSeries(ok.weights, ok.kcal, TODAY)).foodLog).toBe('ok');
  });

  it("today's partial intake never starts a new stretch (nor ends a pause)", () => {
    const { weights, kcal } = steady(100, { kcalTo: 40 });
    const before = buildSeries(weights, kcal, TODAY);
    const withToday = buildSeries(weights, [...kcal, [TODAY, 900]], TODAY);
    expect(withToday.dates[0]).toBe(before.dates[0]);
    expect(summarize(withToday).foodLog).toBe('paused');
    // Tomorrow the day is closed: a new stretch starts there, still too short for numbers.
    const tomorrow = addDaysIso(TODAY, 1);
    const next = buildSeries(weights, [...kcal, [TODAY, 1900]], tomorrow);
    expect((next.dates[0] ?? '') >= addDaysIso(TODAY, -7)).toBe(true);
    expect(summarize(next).foodLog).toBe('short');
  });
});

describe('B2 guards (Codex review 12-16)', () => {
  it('a steady daily logger passes', () => {
    const { weights, kcal } = steady(60);
    const s = summarize(buildSeries(weights, kcal, TODAY));
    expect(s.foodLog).toBe('ok');
    expect(s.b2).not.toBeNull();
    expect(s.b2!.maintenance).toBeGreaterThan(B2_RULES.minKcal);
  });

  it('only two recent weigh-ins (80 → 81 on consecutive days) after a long history: no B2', () => {
    const { kcal } = steady(90);
    const weights: DatedValue[] = steady(90).weights.filter(([d]) => d < addDaysIso(TODAY, -40));
    weights.push([addDaysIso(TODAY, -2), 80], [addDaysIso(TODAY, -1), 81]);
    const s = summarize(buildSeries(weights, kcal, TODAY));
    expect(s.weighIns).toBeGreaterThanOrEqual(6);
    expect(s.b2).toBeNull();
    expect(todayFigures(s).maintenance).toBeNull();
    expect(todayFigures(s).trendKgWeek).toBeNull();
    expect(predictPlan(s, 2000, 28).b2).toBeNull();
  });

  it('4 weigh-ins spanning under 14 days: no B2', () => {
    const { kcal } = steady(60);
    const weights: DatedValue[] = [-12, -8, -4, -1].map((o) => [addDaysIso(TODAY, o), 85 + o * 0.01]);
    const series = buildSeries([...steady(60).weights.filter(([d]) => d < addDaysIso(TODAY, -30)), ...weights], kcal, TODAY);
    expect(guardedB2(series.days, series.days.length - 1)).toBeNull();
  });

  it('food logged on under 70% of the window: no B2', () => {
    const { weights, kcal } = steady(60);
    const sparse = kcal.filter(([d]) => d < addDaysIso(TODAY, -28) || Number(d.slice(8)) % 2 === 0);
    const series = buildSeries(weights, sparse, TODAY);
    expect(guardedB2(series.days, series.days.length - 1)).toBeNull();
  });

  it('implausible maintenance (fast weight gain on 2,000 kcal → negative M): no B2', () => {
    const { kcal } = steady(60);
    const weights: DatedValue[] = [];
    for (let i = 27; i >= 0; i -= 3) weights.push([addDaysIso(TODAY, -i), 80 + (27 - i) * 0.4]);
    const series = buildSeries(weights, kcal, TODAY);
    const days = series.days;
    expect(guardedB2(days, days.length - 1)).toBeNull();
  });

  it('an unknown B2 range stays null, never a zero-width range', () => {
    const { weights, kcal } = steady(60);
    const s = summarize(buildSeries(weights, kcal, TODAY));
    const unknown: MetabolicSummary = { ...s, b2: { ...s.b2!, lo80: Number.NaN, hi80: Number.NaN } };
    const m = todayFigures(unknown).maintenance!;
    expect(m.value).toBe(s.b2!.maintenance);
    expect(m.lo).toBeNull();
    expect(m.hi).toBeNull();
    const p = predictPlan(unknown, 2000, 28).b2!;
    expect(p.lo).toBeNull();
    expect(p.hi).toBeNull();
  });
});
