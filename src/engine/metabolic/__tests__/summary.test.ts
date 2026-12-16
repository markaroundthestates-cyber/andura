import { describe, expect, it } from 'vitest';
import { fitB2, predictB2 } from '../baselines';
import type { DatedValue } from '../summary';
import { addDaysIso, buildSeries, energyBand, loggingStart, predictPlan, summarize } from '../summary';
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
