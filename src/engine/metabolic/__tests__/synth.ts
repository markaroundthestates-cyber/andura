// Synthetic data generator for the metabolic tests. Synthetic values only.
import type { DayInput } from '../model';
import { createRng } from '../rng';

export interface SynthOptions {
  seed: number;
  days?: number;
  /** True TDEE (real kcal) on day t. */
  tdee: (t: number) => number;
  /** Planned true intake (real kcal). */
  plannedIntake?: number;
  /** Logged = bias x true intake + noise. */
  bias?: number;
  logNoiseSd?: number;
  sigmaV?: number;
  weighInsPerWeek?: number;
  missingShare?: number;
  estimateShare?: number;
  w0?: number;
}

export interface Synth {
  days: DayInput[];
  trueW: number[];
  /** Truth in logged units: TDEE - (1 - bias) x planned intake (README "Units"). */
  trueTLogged: number[];
}

export function synthesize(o: SynthOptions): Synth {
  const n = o.days ?? 140;
  const planned = o.plannedIntake ?? 1700;
  const bias = o.bias ?? 0.7;
  const logSd = o.logNoiseSd ?? 120;
  const sigmaV = o.sigmaV ?? 0.7;
  const pWeigh = (o.weighInsPerWeek ?? 2.5) / 7;
  const rng = createRng(o.seed);
  const days: DayInput[] = [];
  const trueW: number[] = [];
  const trueTLogged: number[] = [];
  let w = o.w0 ?? 98.4;
  for (let t = 0; t < n; t++) {
    trueW.push(w);
    trueTLogged.push(o.tdee(t) - (1 - bias) * planned);
    const iTrue = planned + 150 * rng.normal();
    const u = rng.next();
    const missing = u < (o.missingShare ?? 0.08);
    const est = !missing && u < (o.missingShare ?? 0.08) + (o.estimateShare ?? 0.05);
    const logged = bias * iTrue + (est ? 3 : 1) * logSd * rng.normal();
    const weighed = t === 0 || rng.next() < pWeigh;
    const day: DayInput = {
      intake: missing ? null : Math.round(logged),
      weight: weighed ? Math.round((w + sigmaV * rng.normal()) * 10) / 10 : null,
    };
    if (est) day.estimate = true;
    days.push(day);
    w += (iTrue - o.tdee(t)) / 7700;
  }
  return { days, trueW, trueTLogged };
}
