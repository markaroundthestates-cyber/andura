// Metabolic Engine V2 — Private Metabolic Events & normalized variance kernels.
// Pure, offline, zero pharmacological/water signed constants. Events stay private
// and must NEVER be serialized into public Crimson feeds.

export type MetabolicEventKind =
  | 'creatine_start'
  | 'creatine_stop'
  | 'intake_step'
  | 'reverse_start'
  | 'medication_change'
  | 'illness'
  | 'travel_deload';

export interface MetabolicEvent {
  /** Calendar index in `days` (0-based). */
  dayIndex: number;
  kind: MetabolicEventKind;
}

export interface ChannelSpec {
  /** Total additional variance distributed across the kernel (kg^2 for W, kcal^2 for T). */
  totalVar: number;
  /** Delay in days before channel starts (0 = immediate). */
  delayDays: number;
  /** Total active duration in days (smooth raised-cosine bell, sum of weights = 1). */
  durationDays: number;
}

export interface EventKernelSpec {
  massStep?: ChannelSpec;
  tdeeRegime?: ChannelSpec;
}

/**
 * Default normalized variance specs per event kind.
 * Total variance is parameterized directly (not unnormalized per-day random walk),
 * with smooth raised-cosine weights summing to 1.0 over `durationDays`.
 */
export const EVENT_SPECS: Readonly<Record<MetabolicEventKind, EventKernelSpec>> = {
  creatine_start: {
    massStep: { totalVar: 2.25, delayDays: 0, durationDays: 14 }, // ~1.5 kg total SD
  },
  creatine_stop: {
    massStep: { totalVar: 2.25, delayDays: 0, durationDays: 14 },
  },
  intake_step: {
    massStep: { totalVar: 1.44, delayDays: 0, durationDays: 10 }, // ~1.2 kg glycogen/gut SD
    tdeeRegime: { totalVar: 62500, delayDays: 5, durationDays: 28 }, // ~250 kcal total TDEE SD
  },
  reverse_start: {
    massStep: { totalVar: 2.25, delayDays: 0, durationDays: 12 }, // ~1.5 kg glycogen/water SD
    tdeeRegime: { totalVar: 122500, delayDays: 5, durationDays: 35 }, // ~350 kcal total TDEE SD
  },
  medication_change: {
    tdeeRegime: { totalVar: 160000, delayDays: 0, durationDays: 42 }, // ~400 kcal total TDEE SD
  },
  illness: {
    massStep: { totalVar: 1.44, delayDays: 0, durationDays: 10 },
    tdeeRegime: { totalVar: 40000, delayDays: 0, durationDays: 14 },
  },
  travel_deload: {
    massStep: { totalVar: 1.0, delayDays: 0, durationDays: 10 },
    tdeeRegime: { totalVar: 40000, delayDays: 0, durationDays: 14 },
  },
};

export interface EventScheduleCaps {
  /** Cap on total extra W variance per day (kg^2) when multiple events overlap. */
  maxMassVarPerDay: number;
  /** Cap on total extra T variance per day (kcal^2) when multiple events overlap. */
  maxTdeeVarPerDay: number;
  /** Optional ablation parameter (0 = no damping, default per Council review). */
  tdeeDampingDuringMassStep: number;
}

export const DEFAULT_EVENT_CAPS: EventScheduleCaps = {
  maxMassVarPerDay: 1.5,
  maxTdeeVarPerDay: 25000,
  tdeeDampingDuringMassStep: 0,
};

/**
 * Smooth raised-cosine bell over d = 0 .. L-1 that starts smoothly from 0 at d = -1,
 * ends smoothly at 0 at d = L, and normalizes so sum_{d=0}^{L-1} w(d) = 1.
 */
export function normalizedBellWeight(d: number, durationDays: number): number {
  if (durationDays <= 0 || d < 0 || d >= durationDays) return 0;
  if (durationDays === 1) return 1;
  // sum_{k=0}^{L-1} 0.5 * (1 - cos(2*pi*(k+1)/(L+1))) = (L + 1) / 2
  const raw = 0.5 * (1 - Math.cos((2 * Math.PI * (d + 1)) / (durationDays + 1)));
  return raw / ((durationDays + 1) / 2);
}

export interface EventNoiseSchedule {
  /** Extra process variance qW_event[t] (kg^2) for transition t -> t+1. */
  qW: number[];
  /** Extra process variance qT_event[t] (kcal^2) for transition t -> t+1. */
  qT: number[];
  /** True on any day inside an active event kernel. */
  active: boolean[];
}

/**
 * Build per-day diagonal PSD extra process variance from private events.
 * Independent overlapping events combine via capped sum (not max).
 * Strictly causal when caller passes only events with `dayIndex <= origin`.
 */
export function buildEventSchedule(
  numDays: number,
  events: readonly MetabolicEvent[],
  caps: Partial<EventScheduleCaps> = {},
  specs: Readonly<Record<MetabolicEventKind, EventKernelSpec>> = EVENT_SPECS,
): EventNoiseSchedule {
  const c: EventScheduleCaps = { ...DEFAULT_EVENT_CAPS, ...caps };
  const qW = new Array<number>(numDays).fill(0);
  const qT = new Array<number>(numDays).fill(0);
  const active = new Array<boolean>(numDays).fill(false);

  for (const ev of events) {
    const spec = specs[ev.kind];
    if (!spec) continue;
    if (spec.massStep) {
      const { totalVar, delayDays, durationDays } = spec.massStep;
      for (let d = 0; d < durationDays; d++) {
        const t = ev.dayIndex + delayDays + d;
        if (t < 0 || t >= numDays) continue;
        const w = normalizedBellWeight(d, durationDays);
        qW[t] = Math.min(c.maxMassVarPerDay, (qW[t] ?? 0) + totalVar * w);
        active[t] = true;
      }
    }
    if (spec.tdeeRegime) {
      const { totalVar, delayDays, durationDays } = spec.tdeeRegime;
      for (let d = 0; d < durationDays; d++) {
        const t = ev.dayIndex + delayDays + d;
        if (t < 0 || t >= numDays) continue;
        const w = normalizedBellWeight(d, durationDays);
        qT[t] = Math.min(c.maxTdeeVarPerDay, (qT[t] ?? 0) + totalVar * w);
        active[t] = true;
      }
    }
  }

  if (c.tdeeDampingDuringMassStep > 0) {
    for (let t = 0; t < numDays; t++) {
      const wFrac = Math.min(1, (qW[t] ?? 0) / Math.max(1e-9, c.maxMassVarPerDay));
      qT[t] = (qT[t] ?? 0) * Math.max(0, 1 - c.tdeeDampingDuringMassStep * wFrac);
    }
  }

  return { qW, qT, active };
}
