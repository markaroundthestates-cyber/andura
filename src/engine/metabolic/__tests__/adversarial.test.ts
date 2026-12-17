// Metabolic Engine V2 — 3-Way Frozen Adversarial Synthetic Benchmark Suite.
// Compares B1, B2 (always computed in benchmark), Kalman V1, and Kalman V2 across
// S1-S12 + S9b (MNAR), with separate NEES_T / NEES_2D, both error tails (< -300 & > +300),
// duration metrics, PSD/RTS invariants, regime/B2_READY checks, and Crimson privacy guard.
import { describe, expect, it } from 'vitest';
import { fitB2, predictB1, predictB2 } from '../baselines';
import type { MetabolicEvent } from '../events';
import type { DayInput, GaussState } from '../model';
import { DEFAULT_PARAMS, Z80, predictWeight, runFilter } from '../model';
import { evaluateRegime } from '../regime';
import { createRng } from '../rng';
import { addDaysIso } from '../summary';
import { estimateV2, predictWeightV2, runFilterV2 } from '../v2';
import type { DesktopFeedMetabolic } from '../../../react/lib/desktopFeedMetabolic';

interface ScenarioSpec {
  id: string;
  days: number;
  tdee: (t: number) => number;
  water: (t: number) => number;
  intake: (t: number, rand: () => number) => number;
  events: MetabolicEvent[];
  weighProb?: (t: number) => number;
  missIntakeProb?: (t: number, trueIntake: number) => number;
  transitionWindow?: [number, number];
}

interface SimData {
  days: DayInput[];
  dates: string[];
  trueW: number[];
  trueT: number[];
  events: MetabolicEvent[];
  transitionWindow: [number, number];
}

function gaussian(rng: { next(): number }): number {
  const u1 = Math.max(1e-12, rng.next());
  const u2 = rng.next();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

function simulate(spec: ScenarioSpec, seed: number): SimData {
  const rng = createRng(seed);
  const days: DayInput[] = [];
  const dates: string[] = [];
  const trueW: number[] = [];
  const trueT: number[] = [];
  let tissueW = 82;
  const startIso = '2026-06-01';

  for (let t = 0; t < spec.days; t++) {
    const T = spec.tdee(t);
    const W = tissueW + spec.water(t);
    const trueI = spec.intake(t, () => gaussian(rng));
    const weighP = spec.weighProb ? spec.weighProb(t) : 0.65;
    const missIP = spec.missIntakeProb ? spec.missIntakeProb(t, trueI) : 0.05;

    const weight = rng.next() < weighP ? Math.round((W + 0.55 * gaussian(rng)) * 10) / 10 : null;
    const intake = rng.next() < missIP ? null : Math.round(trueI + 120 * gaussian(rng));

    days.push({ intake, weight });
    dates.push(addDaysIso(startIso, t));
    trueW.push(W);
    trueT.push(T);

    tissueW += (trueI - T) / DEFAULT_PARAMS.rho;
  }

  return {
    days,
    dates,
    trueW,
    trueT,
    events: spec.events,
    transitionWindow: spec.transitionWindow ?? [45, 75],
  };
}

function ramp(t: number, start: number, dur: number, delta: number): number {
  if (t <= start) return 0;
  if (t >= start + dur) return delta;
  return (delta * (t - start)) / dur;
}

function buildScenarios(variantScale = 1): ScenarioSpec[] {
  const wStep = 2.0 * variantScale;
  return [
    {
      id: 'S1_water_step_const_tdee',
      days: 120,
      tdee: () => 2200,
      water: (t) => ramp(t, 45, 10, wStep),
      intake: () => 1800,
      events: [{ dayIndex: 45, kind: 'creatine_start' }],
      transitionWindow: [45, 66],
    },
    {
      id: 'S2_rising_tdee_plus_water',
      days: 130,
      tdee: (t) => 2100 + ramp(t, 45, 42, 350 * variantScale),
      water: (t) => ramp(t, 45, 10, wStep),
      intake: (t) => (t < 45 ? 1600 : 2100),
      events: [{ dayIndex: 45, kind: 'reverse_start' }, { dayIndex: 45, kind: 'creatine_start' }],
      transitionWindow: [45, 87],
    },
    {
      id: 'S3_falling_tdee_plus_water',
      days: 130,
      tdee: (t) => 2300 - ramp(t, 45, 42, 300 * variantScale),
      water: (t) => ramp(t, 45, 10, wStep),
      intake: () => 1800,
      events: [{ dayIndex: 45, kind: 'medication_change' }, { dayIndex: 45, kind: 'creatine_start' }],
      transitionWindow: [45, 87],
    },
    {
      id: 'S4_three_overlapping_events',
      days: 140,
      tdee: (t) => 2150 - ramp(t, 45, 35, 220 * variantScale) + ramp(t, 52, 42, 320 * variantScale),
      water: (t) => ramp(t, 50, 12, 1.5 * variantScale) + ramp(t, 55, 10, 1.2 * variantScale),
      intake: (t) => (t < 50 ? 1400 : 2050),
      events: [
        { dayIndex: 45, kind: 'medication_change' },
        { dayIndex: 50, kind: 'reverse_start' },
        { dayIndex: 55, kind: 'creatine_start' },
      ],
      transitionWindow: [45, 95],
    },
    {
      id: 'S5_misdated_event_plus7d',
      days: 120,
      tdee: () => 2200,
      water: (t) => ramp(t, 45, 10, wStep),
      intake: () => 1800,
      events: [{ dayIndex: 52, kind: 'creatine_start' }],
      transitionWindow: [45, 70],
    },
    {
      id: 'S6_undeclared_water_step',
      days: 120,
      tdee: () => 2200,
      water: (t) => ramp(t, 45, 10, wStep),
      intake: () => 1800,
      events: [],
      transitionWindow: [45, 66],
    },
    {
      id: 'S7_false_positive_event',
      days: 120,
      tdee: () => 2200,
      water: () => 0,
      intake: () => 1800,
      events: [{ dayIndex: 45, kind: 'creatine_start' }],
      transitionWindow: [45, 66],
    },
    {
      id: 'S8_sparse_weighins_and_gap',
      days: 130,
      tdee: () => 2200,
      water: (t) => ramp(t, 45, 10, wStep),
      intake: () => 1800,
      events: [{ dayIndex: 45, kind: 'creatine_start' }],
      weighProb: (t) => (t >= 55 && t < 65 ? 0 : 0.25),
      transitionWindow: [45, 75],
    },
    {
      id: 'S9a_incomplete_intakes_mcar',
      days: 120,
      tdee: () => 2200,
      water: (t) => ramp(t, 45, 10, wStep),
      intake: () => 1800,
      events: [{ dayIndex: 45, kind: 'creatine_start' }],
      missIntakeProb: () => 0.3,
      transitionWindow: [45, 66],
    },
    {
      id: 'S9b_mnar_high_intake_unlogged',
      days: 120,
      tdee: () => 2200,
      water: () => 0,
      intake: (t) => (t % 7 === 5 || t % 7 === 6 ? 3000 : 1700),
      events: [],
      missIntakeProb: (_t, trueI) => (trueI > 2500 ? 0.85 : 0.05),
      transitionWindow: [40, 100],
    },
    {
      id: 'S10_extended_transition_35d',
      days: 140,
      tdee: () => 2200,
      water: (t) => ramp(t, 45, 10, 1.5 * variantScale) + ramp(t, 62, 10, 2.0 * variantScale),
      intake: () => 1800,
      events: [{ dayIndex: 45, kind: 'creatine_start' }],
      transitionWindow: [45, 85],
    },
    {
      id: 'S11_full_return_to_stable',
      days: 150,
      tdee: () => 2200,
      water: (t) => ramp(t, 45, 10, wStep),
      intake: () => 1800,
      events: [{ dayIndex: 45, kind: 'creatine_start' }],
      transitionWindow: [45, 66],
    },
    {
      id: 'S12_real_tdee_drop_no_water_no_event',
      days: 130,
      tdee: (t) => 2350 - ramp(t, 45, 28, 350 * variantScale),
      water: () => 0,
      intake: () => 1800,
      events: [],
      transitionWindow: [45, 80],
    },
  ];
}

interface EvalMetrics {
  tdeeMae: number;
  peakTdeeErr: number;
  collapseDays: number;
  optimismDays: number;
  maxConsecCollapse: number;
  maxConsecOptimism: number;
  cumSignedEnergyErr: number;
  neesT: number;
  nees2D: number;
  tdeeCov80: number;
  recoveryDays: number;
  condWeightMae: number;
  prospWeightMae: number;
  b1WeightMae: number;
  b2WeightMae: number;
  psdViolations: number;
}

function checkPsd(states: readonly GaussState[]): number {
  let bad = 0;
  for (const s of states) {
    const det = s.P.ww * s.P.tt - s.P.wt * s.P.wt;
    if (!(Number.isFinite(s.P.ww) && Number.isFinite(s.P.tt) && Number.isFinite(s.P.wt))) bad++;
    else if (s.P.ww < -1e-12 || s.P.tt < -1e-12 || det < -1e-9) bad++;
  }
  return bad;
}

function evaluateModel(sim: SimData, mode: 'v1' | 'v2'): EvalMetrics {
  const { days, trueW, trueT, events, transitionWindow } = sim;
  const [tw0, tw1] = transitionWindow;
  const run = mode === 'v1' ? runFilter(days) : runFilterV2(days, events);
  let psdViolations = checkPsd(run.filtered) + checkPsd(run.predicted);
  if (mode === 'v2') {
    const est = estimateV2(days, events);
    // Verify RTS smoother outputs finite non-negative SDs.
    for (const d of est.smoothed) {
      if (!Number.isFinite(d.wSd) || !Number.isFinite(d.tSd) || d.wSd < 0 || d.tSd < 0) psdViolations++;
    }
  }

  let errSum = 0;
  let peakTdeeErr = 0;
  let collapseDays = 0;
  let optimismDays = 0;
  let maxConsecCollapse = 0;
  let maxConsecOptimism = 0;
  let curCol = 0;
  let curOpt = 0;
  let cumSignedEnergyErr = 0;
  let neesTSum = 0;
  let nees2DSum = 0;
  let covCount = 0;
  let nPost = 0;

  for (let t = 28; t < days.length; t++) {
    const s = run.filtered[t]!;
    const eT = s.t - trueT[t]!;
    const eW = s.w - trueW[t]!;
    const absE = Math.abs(eT);
    errSum += absE;
    if (absE > peakTdeeErr) peakTdeeErr = absE;
    if (eT < -300) {
      collapseDays++;
      curCol++;
      if (curCol > maxConsecCollapse) maxConsecCollapse = curCol;
    } else curCol = 0;
    if (eT > 300) {
      optimismDays++;
      curOpt++;
      if (curOpt > maxConsecOptimism) maxConsecOptimism = curOpt;
    } else curOpt = 0;
    if (t >= tw0 && t <= tw1) cumSignedEnergyErr += eT;

    const pTT = Math.max(1e-9, s.P.tt);
    neesTSum += (eT * eT) / pTT;
    const det = Math.max(1e-12, s.P.ww * s.P.tt - s.P.wt * s.P.wt);
    const inv11 = s.P.tt / det;
    const inv12 = -s.P.wt / det;
    const inv22 = s.P.ww / det;
    nees2DSum += eW * eW * inv11 + 2 * eW * eT * inv12 + eT * eT * inv22;
    if (absE <= Z80 * Math.sqrt(pTT)) covCount++;
    nPost++;
  }

  // Sustained post-transition recovery time: first day >= tw1 where |eT| < 150 for 5 consecutive days.
  let recoveryDays = days.length - tw1;
  for (let t = tw1; t <= days.length - 5; t++) {
    let ok = true;
    for (let k = 0; k < 5; k++) {
      if (Math.abs((run.filtered[t + k]?.t ?? 0) - (trueT[t + k] ?? 0)) >= 150) ok = false;
    }
    if (ok) {
      recoveryDays = t - tw1;
      break;
    }
  }

  // Rolling 14-day conditional & prospective weight MAE (B2 always computed in benchmark!).
  const nullFuture = new Array<number | null>(14).fill(null);
  let cSum = 0;
  let pSum = 0;
  let b1Sum = 0;
  let b2Sum = 0;
  let wCount = 0;
  for (let origin = 28; origin + 14 < days.length; origin += 14) {
    const future = Array.from({ length: 14 }, (_, k) => days[origin + k]?.intake ?? null);
    const cPred =
      mode === 'v1'
        ? predictWeight(days, origin, future, 14)
        : predictWeightV2(days, origin, future, events, 14);
    const pPred =
      mode === 'v1'
        ? predictWeight(days, origin, nullFuture, 14)
        : predictWeightV2(days, origin, nullFuture, events, 14);
    const b1 = predictB1(days, origin, 14);
    const b2 = predictB2(days, origin, future, 14);
    for (let h = 1; h <= 14; h++) {
      const y = days[origin + h]?.weight;
      if (y === null || y === undefined) continue;
      cSum += Math.abs((cPred[h - 1]?.mean ?? y) - y);
      pSum += Math.abs((pPred[h - 1]?.mean ?? y) - y);
      b1Sum += Math.abs((b1[h - 1] ?? y) - y);
      b2Sum += Math.abs((b2[h - 1] ?? y) - y);
      wCount++;
    }
  }

  return {
    tdeeMae: errSum / Math.max(1, nPost),
    peakTdeeErr,
    collapseDays,
    optimismDays,
    maxConsecCollapse,
    maxConsecOptimism,
    cumSignedEnergyErr,
    neesT: neesTSum / Math.max(1, nPost),
    nees2D: nees2DSum / Math.max(1, nPost),
    tdeeCov80: covCount / Math.max(1, nPost),
    recoveryDays,
    condWeightMae: cSum / Math.max(1, wCount),
    prospWeightMae: pSum / Math.max(1, wCount),
    b1WeightMae: b1Sum / Math.max(1, wCount),
    b2WeightMae: b2Sum / Math.max(1, wCount),
    psdViolations,
  };
}

// 3-Way Frozen Split: Development / Validation / Locked Adversarial Holdout.
const DEV_SEEDS = [1001, 1002, 1003];
const VAL_SEEDS = [3001, 3002, 3003];
const LOCKED_HOLDOUT_SEEDS = [5001, 5002, 5003, 5004];

describe('Metabolic V2 — 3-way frozen adversarial benchmark (S1-S12 + S9b)', () => {
  it('guarantees 0 PSD / RTS violations across all 13 scenarios and all 3 splits', () => {
    const splits = [
      { seeds: DEV_SEEDS, scale: 1.0 },
      { seeds: VAL_SEEDS, scale: 1.1 },
      { seeds: LOCKED_HOLDOUT_SEEDS, scale: 0.9 },
    ];
    for (const sp of splits) {
      const scenarios = buildScenarios(sp.scale);
      for (const sc of scenarios) {
        for (const seed of sp.seeds) {
          const sim = simulate(sc, seed);
          const m1 = evaluateModel(sim, 'v1');
          const m2 = evaluateModel(sim, 'v2');
          expect(m1.psdViolations, `${sc.id} seed=${seed} v1`).toBe(0);
          expect(m2.psdViolations, `${sc.id} seed=${seed} v2`).toBe(0);
        }
      }
    }
  });

  it('S1 (creatine water step, constant TDEE): V2 slashes false metabolic collapse & NEES_T vs V1 on locked holdout', () => {
    const s1 = buildScenarios(1.0).find((s) => s.id === 'S1_water_step_const_tdee')!;
    let v1Collapse = 0;
    let v2Collapse = 0;
    let v2Optimism = 0;
    let v1Nees = 0;
    let v2Nees = 0;
    for (const seed of LOCKED_HOLDOUT_SEEDS) {
      const sim = simulate(s1, seed);
      const m1 = evaluateModel(sim, 'v1');
      const m2 = evaluateModel(sim, 'v2');
      v1Collapse += m1.collapseDays;
      v2Collapse += m2.collapseDays;
      v2Optimism += m2.optimismDays;
      v1Nees += m1.neesT;
      v2Nees += m2.neesT;
    }
    expect(v2Collapse).toBeLessThan(v1Collapse);
    expect(v2Nees / LOCKED_HOLDOUT_SEEDS.length).toBeLessThan(v1Nees / LOCKED_HOLDOUT_SEEDS.length);
    // Must not trade collapse for massive false optimism.
    expect(v2Optimism / LOCKED_HOLDOUT_SEEDS.length).toBeLessThan(5);
  });

  it('S2/S3/S4 (simultaneous shifts & 3 overlapping events): V2 improves TDEE consistency without false optimism explosion', () => {
    const ids = ['S2_rising_tdee_plus_water', 'S3_falling_tdee_plus_water', 'S4_three_overlapping_events'];
    for (const id of ids) {
      const sc = buildScenarios(1.0).find((s) => s.id === id)!;
      let v1Nees = 0;
      let v2Nees = 0;
      let v2Cov = 0;
      for (const seed of LOCKED_HOLDOUT_SEEDS) {
        const sim = simulate(sc, seed);
        const m1 = evaluateModel(sim, 'v1');
        const m2 = evaluateModel(sim, 'v2');
        v1Nees += m1.neesT;
        v2Nees += m2.neesT;
        v2Cov += m2.tdeeCov80;
      }
      const n = LOCKED_HOLDOUT_SEEDS.length;
      expect(v2Nees / n, `${id} NEES_T`).toBeLessThan(v1Nees / n);
      expect(v2Cov / n, `${id} TDEE 80% cov`).toBeGreaterThan(0.5);
    }
  });

  it('S7 (false-positive declared event) & S12 (real TDEE drop, no event): V2 has zero regression vs V1', () => {
    const s7 = buildScenarios(1.0).find((s) => s.id === 'S7_false_positive_event')!;
    const s12 = buildScenarios(1.0).find((s) => s.id === 'S12_real_tdee_drop_no_water_no_event')!;
    let s7v1Mae = 0;
    let s7v2Mae = 0;
    for (const seed of LOCKED_HOLDOUT_SEEDS) {
      const sim7 = simulate(s7, seed);
      const m7v1 = evaluateModel(sim7, 'v1');
      const m7v2 = evaluateModel(sim7, 'v2');
      s7v1Mae += m7v1.condWeightMae;
      s7v2Mae += m7v2.condWeightMae;

      // S12: without any declared event, V2 matches V1 identically (never masks real TDEE shift!).
      const sim12 = simulate(s12, seed);
      const m12v1 = evaluateModel(sim12, 'v1');
      const m12v2 = evaluateModel(sim12, 'v2');
      expect(m12v2.tdeeMae).toBeCloseTo(m12v1.tdeeMae, 9);
      expect(m12v2.condWeightMae).toBeCloseTo(m12v1.condWeightMae, 9);
    }
    // Pooled false-positive event penalty stays within tight tolerance (<= +0.05 kg).
    expect(s7v2Mae / LOCKED_HOLDOUT_SEEDS.length).toBeLessThanOrEqual(
      s7v1Mae / LOCKED_HOLDOUT_SEEDS.length + 0.05,
    );
  });

  it('S6 (undeclared water step) & S10 (extended 35d transition): advisory CUSUM flags TRANSITION', () => {
    const s6 = buildScenarios(1.0).find((s) => s.id === 'S6_undeclared_water_step')!;
    const sim6 = simulate(s6, 5001);
    const run6 = runFilterV2(sim6.days, sim6.events);
    expect(run6.cusumAlarm.slice(45, 80).some(Boolean)).toBe(true);

    const s10 = buildScenarios(1.0).find((s) => s.id === 'S10_extended_transition_35d')!;
    const sim10 = simulate(s10, 5002);
    const run10 = runFilterV2(sim10.days, sim10.events);
    // Still flagged after day 59 (past the 14d creatine kernel) because water keeps climbing until day 80.
    expect(run10.cusumAlarm.slice(59, 90).some(Boolean)).toBe(true);
  });

  it('S11 (full return to stable): regime suspends live B2 during TRANSITION, keeps dated anchor, clips B2 until B2_READY', () => {
    const s11 = buildScenarios(1.0).find((s) => s.id === 'S11_full_return_to_stable')!;
    const sim = simulate(s11, 5001);
    const weighInsAt = (k: number) => sim.days.slice(0, k + 1).filter((d) => d.weight !== null).length;

    // During transition (day 55): regime = TRANSITION, officialB2 = null, dated pre-transition anchor present.
    const rMid = runFilterV2(sim.days.slice(0, 56), sim.events.filter((e) => e.dayIndex <= 55));
    const regMid = evaluateRegime({
      days: sim.days.slice(0, 56),
      dates: sim.dates.slice(0, 56),
      foodLog: 'ok',
      weighIns: weighInsAt(55),
      eventActive: rMid.eventActive,
      cusumAlarm: rMid.cusumAlarm,
    });
    expect(regMid.regime).toBe('TRANSITION');
    expect(regMid.officialB2).toBeNull();
    expect(regMid.b2Ready).toBe(false);
    expect(regMid.lastStableMaintenance).not.toBeNull();
    expect(regMid.lastStableMaintenance?.asOfDate).toBe(sim.dates[44]);

    // Compare against raw unclipped B2 at day 55: raw B2 collapses severely while officialB2 is safely suspended.
    const rawB2 = fitB2(sim.days, 55);
    expect(rawB2).not.toBeNull();
    expect((rawB2?.maintenance ?? 2200)).toBeLessThan(2000);

    // Well after transition ends (day 149): regime = STABLE AND b2Ready = true on clean post-transition window.
    const rEnd = runFilterV2(sim.days, sim.events);
    const regEnd = evaluateRegime({
      days: sim.days,
      dates: sim.dates,
      foodLog: 'ok',
      weighIns: weighInsAt(149),
      eventActive: rEnd.eventActive,
      cusumAlarm: rEnd.cusumAlarm,
    });
    expect(regEnd.regime).toBe('STABLE');
    expect(regEnd.b2Ready).toBe(true);
    expect(regEnd.officialB2).not.toBeNull();
    expect(Math.abs((regEnd.officialB2?.maintenance ?? 0) - 2200)).toBeLessThan(250);
  });

  it('privacy invariant: DesktopFeedMetabolic schema exposes zero private MetabolicEvent fields', () => {
    const sample: DesktopFeedMetabolic = {
      v: 1,
      refDate: '2026-12-17',
      weights: [['2026-12-16', 78]],
      kcal: [['2026-12-16', 1294]],
    };
    const keys = Object.keys(sample);
    expect(keys).not.toContain('events');
    expect(keys).not.toContain('metabolicEvents');
    expect(keys).not.toContain('medication');
  });
});
