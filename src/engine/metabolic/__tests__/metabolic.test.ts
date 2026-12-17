import { describe, expect, it } from 'vitest';
import { predictB1, predictB2 } from '../baselines';
import type { DayInput } from '../model';
import { Z80, estimate, predictWeight, resolveIntakes, runFilter } from '../model';
import { metabolicStatus } from '../status';
import { blockBootstrapCI90, validate } from '../validate';
import { synthesize } from './synth';

const SEEDS = [1, 2, 3, 4, 5, 6];
const SCENARIOS: Record<string, (t: number) => number> = {
  constant: () => 2780,
  step: (t) => (t < 50 ? 2780 : 2480),
  adaptation: (t) => 2780 - (5 / 7) * t,
};

function coverage(tdee: (t: number) => number): { covered: number; total: number } {
  let covered = 0;
  let total = 0;
  for (const seed of SEEDS) {
    const s = synthesize({ seed, tdee });
    const e = estimate(s.days);
    for (let t = 28; t < s.days.length; t++) {
      const d = e.smoothed[t];
      const truth = s.trueTLogged[t];
      if (!d || truth === undefined) continue;
      total++;
      if (Math.abs(d.tMean - truth) <= Z80 * d.tSd) covered++;
    }
  }
  return { covered, total };
}

describe('metabolic engine — TDEE recovery (synthetic, logged-kcal units)', () => {
  it('80% interval covers the true logged-unit TDEE in 65-95% of post-calibration days (pooled)', () => {
    let covered = 0;
    let total = 0;
    for (const [name, f] of Object.entries(SCENARIOS)) {
      const c = coverage(f);
      // Per scenario: the step under-covers for a few weeks after the jump (random-walk prior).
      expect(c.covered / c.total, name).toBeGreaterThan(0.55);
      expect(c.covered / c.total, name).toBeLessThan(0.99);
      covered += c.covered;
      total += c.total;
    }
    const share = covered / total;
    expect(share).toBeGreaterThanOrEqual(0.65);
    expect(share).toBeLessThanOrEqual(0.95);
  });

  it('absorbs a 0.7 under-log: estimate sits near TDEE - unlogged kcal, far from the real TDEE', () => {
    const s = synthesize({ seed: 11, tdee: () => 2780 });
    const e = estimate(s.days);
    const last = e.filtered[e.filtered.length - 1];
    const truth = s.trueTLogged[s.trueTLogged.length - 1] ?? 0;
    expect(last).toBeDefined();
    expect(Math.abs((last?.tMean ?? 0) - truth)).toBeLessThan(200);
    expect(last?.tMean ?? 0).toBeLessThan(2780 - 300);
  });

  it('tracks a -300 kcal step within ~6 weeks', () => {
    let before = 0;
    let after = 0;
    let err = 0;
    for (const seed of SEEDS) {
      const s = synthesize({ seed, tdee: SCENARIOS.step as (t: number) => number });
      const e = estimate(s.days);
      before += e.filtered[49]?.tMean ?? 0;
      after += e.filtered[92]?.tMean ?? 0;
      err += Math.abs((e.filtered[92]?.tMean ?? 0) - (s.trueTLogged[92] ?? 0));
    }
    const n = SEEDS.length;
    expect(before / n - after / n).toBeGreaterThan(150);
    expect(err / n).toBeLessThan(150);
  });

  it('missing and estimate days are kept with inflated variance, never dropped', () => {
    const days: DayInput[] = [
      { intake: 1180, weight: 96.2 },
      { intake: 1260, weight: null },
      { intake: null, weight: null },
      { intake: 1340, estimate: true, weight: 95.9 },
    ];
    const r = resolveIntakes(days);
    expect(r.intake[2]).toBeCloseTo(1220, 6);
    expect(r.variance[2]).toBeGreaterThan(r.variance[0] ?? 0);
    expect(r.variance[3]).toBeGreaterThan(r.variance[0] ?? 0);
    const e = estimate(days);
    expect(e.smoothed).toHaveLength(4);
    for (const d of e.smoothed) {
      expect(Number.isFinite(d.wMean) && Number.isFinite(d.tMean) && d.wSd > 0 && d.tSd > 0).toBe(true);
    }
  });
});

describe('metabolic engine — 14-day prediction', () => {
  it('is finite, follows the planned intake, and the interval widens with the horizon', () => {
    const s = synthesize({ seed: 7, tdee: () => 2780 });
    const origin = 70;
    const plan = Array.from({ length: 14 }, () => 1190);
    const p = predictWeight(s.days, origin, plan);
    expect(p).toHaveLength(14);
    for (const x of p) {
      expect(Number.isFinite(x.mean) && Number.isFinite(x.sd)).toBe(true);
      expect(x.lo80).toBeLessThan(x.mean);
      expect(x.hi80).toBeGreaterThan(x.mean);
    }
    expect((p[13]?.sd ?? 0) > (p[0]?.sd ?? 0)).toBe(true);
    // ~1 kg/week deficit -> about 2 kg down over 14 days.
    const drop = (p[0]?.mean ?? 0) - (p[13]?.mean ?? 0);
    expect(drop).toBeGreaterThan(1);
    expect(drop).toBeLessThan(3);
    // Eating more than planned predicts a smaller drop.
    const more = predictWeight(s.days, origin, plan.map((i) => i + 500));
    expect((more[13]?.mean ?? 0) > (p[13]?.mean ?? 0)).toBe(true);
  });

  it('baselines return finite 14-day paths', () => {
    const s = synthesize({ seed: 8, tdee: () => 2780 });
    const plan = Array.from({ length: 14 }, () => 1190);
    for (const v of [...predictB1(s.days, 56), ...predictB2(s.days, 56, plan)]) {
      expect(Number.isFinite(v)).toBe(true);
    }
  });
});

describe('metabolic engine — status', () => {
  it('Calibrare -> Provizoriu -> Validat only from verified predictions', () => {
    expect(metabolicStatus({ days: 10, weighIns: 8 })).toBe('Calibrare');
    expect(metabolicStatus({ days: 30, weighIns: 5 })).toBe('Calibrare');
    expect(metabolicStatus({ days: 30, weighIns: 9 })).toBe('Provizoriu');
    const ok = { windows: 4, coverage80: 0.78, maeEngine: 0.61, maeB2: 0.7 };
    expect(metabolicStatus({ days: 90, weighIns: 30, verification: ok })).toBe('Validat');
    expect(metabolicStatus({ days: 90, weighIns: 30, verification: { ...ok, windows: 3 } })).toBe('Provizoriu');
    expect(metabolicStatus({ days: 90, weighIns: 30, verification: { ...ok, coverage80: 0.97 } })).toBe('Provizoriu');
    expect(metabolicStatus({ days: 90, weighIns: 30, verification: { ...ok, maeEngine: 0.72 } })).toBe('Provizoriu');
    // D180 promotion guard: 2% fluke (<10% margin) or non-winning verdict must stay Provizoriu.
    expect(metabolicStatus({ days: 90, weighIns: 30, verification: { ...ok, maeEngine: 0.68 } })).toBe('Provizoriu');
    expect(metabolicStatus({ days: 90, weighIns: 30, verification: { ...ok, verdict: 'ship the simple model' } })).toBe('Provizoriu');
    expect(metabolicStatus({ days: 90, weighIns: 30, verification: { ...ok, verdict: 'engine better' } })).toBe('Validat');
    expect(metabolicStatus({ days: 12, weighIns: 30, verification: ok })).toBe('Calibrare');
  });
});

describe('metabolic validation harness', () => {
  it('uses non-overlapping horizons after 28 days and reports every model', () => {
    const s = synthesize({ seed: 3, tdee: SCENARIOS.adaptation as (t: number) => number });
    const r = validate(s.days);
    expect(r.horizons.length).toBeGreaterThanOrEqual(5);
    expect(r.horizons[0]?.origin).toBe(28);
    for (let i = 1; i < r.horizons.length; i++) {
      expect((r.horizons[i]?.origin ?? 0) - (r.horizons[i - 1]?.origin ?? 0)).toBeGreaterThanOrEqual(14);
    }
    for (const v of [r.maeEngine, r.maeB1, r.maeB2, r.coverage80, r.meanDiff]) expect(Number.isFinite(v)).toBe(true);
    expect(r.ci90).not.toBeNull();
    expect(['engine better', 'ship the simple model']).toContain(r.verdict);
  });

  it('applies the pre-declared win rule', () => {
    const s = synthesize({ seed: 5, tdee: SCENARIOS.constant as (t: number) => number });
    const r = validate(s.days);
    const maeBest = Math.min(r.maeB1, r.maeB2);
    const wins = r.maeEngine <= 0.9 * maeBest && (r.ci90?.[1] ?? 0) < 0;
    expect(r.verdict).toBe(wins ? 'engine better' : 'ship the simple model');
  });

  it('too little history gives "insufficient data"', () => {
    const s = synthesize({ seed: 9, days: 50, tdee: () => 2780 });
    expect(validate(s.days).verdict).toBe('insufficient data');
  });

  it('block bootstrap is seeded and brackets the mean', () => {
    const d = [-0.12, 0.05, -0.2, -0.08, 0.02, -0.15, -0.11];
    const a = blockBootstrapCI90(d, 42);
    const b = blockBootstrapCI90(d, 42);
    expect(a).toEqual(b);
    const m = d.reduce((x, y) => x + y, 0) / d.length;
    expect(a?.[0] ?? 0).toBeLessThan(m);
    expect(a?.[1] ?? 0).toBeGreaterThan(m);
    expect(blockBootstrapCI90([0.1], 42)).toBeNull();
  });

  it('two contradicting horizons: no CI, "insufficient data" (amendment 2026-12-16)', () => {
    // n = 2, block 2 → one block start: every resample was [-0.5, 0.1], CI [-0.2, -0.2].
    expect(blockBootstrapCI90([-0.5, 0.1], 1216)).toBeNull();
    expect(blockBootstrapCI90([-0.5, 0.1, -0.4], 1216)).toBeNull();
    expect(blockBootstrapCI90([-0.5, 0.1, -0.4, -0.3], 1216)).not.toBeNull();
    expect(blockBootstrapCI90([-0.5, 0.1, -0.4, -0.3], 1216, 4)).toBeNull(); // block = n → one start
    // 59 days → 2 horizons (origins 28, 42): never a verdict.
    const s = synthesize({ seed: 3, days: 59, tdee: () => 2780 });
    const r = validate(s.days);
    expect(r.horizons).toHaveLength(2);
    expect(r.ci90).toBeNull();
    expect(r.verdict).toBe('insufficient data');
  });

  it('strictly causal: future days never leak into resolveIntakes, runFilter or prospective track', () => {
    const a: DayInput[] = [
      { intake: null, weight: null },
      { intake: null, weight: 80.2 },
      { intake: 1800, weight: null },
      { intake: 1900, weight: 79.8 },
    ];
    const b: DayInput[] = [
      { intake: null, weight: null },
      { intake: null, weight: 80.2 },
      { intake: 3600, weight: null },
      { intake: 4200, weight: 84.5 },
    ];
    const ra = resolveIntakes(a);
    const rb = resolveIntakes(b);
    expect(ra.intake.slice(0, 2)).toEqual(rb.intake.slice(0, 2));
    const fa = runFilter(a);
    const fb = runFilter(b);
    expect(fa.filtered.slice(0, 2)).toEqual(fb.filtered.slice(0, 2));

    // Prospective track uses zero ex-post future intakes.
    const s = synthesize({ seed: 4, days: 110, tdee: () => 2780 });
    const r = validate(s.days);
    expect(r.prospective.horizons.length).toBe(r.horizons.length);
    expect(Number.isFinite(r.prospective.maeEngine)).toBe(true);
    expect(Number.isFinite(r.prospective.maeB2)).toBe(true);
    expect(r.prospective.maeB1).toBeCloseTo(r.maeB1, 12);
  });
});
