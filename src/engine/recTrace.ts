// ══ REC TRACE — which rules moved one exercise's load, in order (idea #6) ═══════
// The status carried today names ONE rule (the branch that opened the recommendation),
// while calibration, the proven floor, fatigue, a break or the rack can move the kg after
// it. This lists every step that changed kg or reps, and ends on the prescribed numbers.
// PURE: it compares results the engine already returned and never feeds back into them. A
// change no known rule explains is reported as 'other', never dressed up as a reason.

/** The fields read off DP._recommendRaw / DP.recommend / DP.getSmartRecommendation. */
export interface RecLike {
  kg?: number;
  repsTarget?: number;
  status?: string;
  synergistDiscount?: number;
  synergistKgBefore?: number;
  preFatigueKgBefore?: number;
  preFatigueRepsBefore?: number;
  returnDeload?: unknown;
  mpc?: { from: number; to: number };
  intensityCorridorApplied?: { kg: number };
}

export interface RecStep {
  /** 'start:<engine status>' or the rule that moved the numbers. */
  rule: string;
  kg: number;
  reps: number;
}

const CLIMB = new Set(['INCREASE', 'CATCH UP']);
const num = (n: unknown): number => (Number.isFinite(Number(n)) ? Number(n) : 0);

export function buildRecTrace(args: {
  raw: RecLike | null;
  base: RecLike | null;
  final: RecLike;
  /** What the plan shows once the load is on the real rack (kg) and the metric applied (reps). */
  plan: { kg: number; reps: number };
  readinessScore?: number | null;
}): RecStep[] {
  const { raw, base, final, plan } = args;
  if (!raw || !base) return [];
  let kg = num(raw.kg);
  let reps = num(raw.repsTarget);
  const steps: RecStep[] = [{ rule: `start:${raw.status ?? ''}`, kg, reps }];
  const to = (rule: string, nextKg: number, nextReps: number): void => {
    if (nextKg === kg && nextReps === reps) return;
    kg = nextKg;
    reps = nextReps;
    steps.push({ rule, kg, reps });
  };
  // Calibration, safety cap, proven floor, ladder step: all inside DP.recommend.
  to('ownCapacity', num(base.kg), num(base.repsTarget));

  // The kg each later rule started from, latest first; what is left is the final kg.
  const end = num(final.kg);
  const beforeCorridor = final.intensityCorridorApplied ? final.mpc?.to : end;
  const beforeMpc = final.mpc ? final.mpc.from : beforeCorridor;
  const fatigueFrom = final.preFatigueKgBefore ?? final.synergistKgBefore;

  if (final.status === 'CONSOLIDATE' && CLIMB.has(base.status ?? '')) {
    const held = fatigueFrom ?? (final.returnDeload ? undefined : beforeMpc);
    if (held !== undefined) to(args.readinessScore != null && args.readinessScore < 60 ? 'lowReadiness' : 'hardSession', held, reps);
  }
  if (fatigueFrom !== undefined && !final.returnDeload && beforeMpc !== undefined) to('preFatigue', beforeMpc, reps);
  if (final.returnDeload) to('returnDeload', beforeMpc ?? end, reps);
  if (final.mpc) to('lookAhead', final.mpc.to, reps);
  if (final.intensityCorridorApplied) to('goalIntensity', num(final.intensityCorridorApplied.kg), reps);
  if (kg !== end) to('other', end, reps);
  // Goal band, recent reps and the plateau nudge only touch reps.
  if (final.preFatigueRepsBefore !== undefined) to('repTarget', kg, num(final.preFatigueRepsBefore));
  to(final.preFatigueRepsBefore !== undefined ? 'preFatigue' : 'repTarget', kg, num(final.repsTarget));
  to('rack', plan.kg, plan.reps);
  return steps;
}

/** The DP methods the watcher sits on (each calls the next through `this`). */
interface DpLike {
  _sex?: unknown;
  _recommendRaw: (...args: never[]) => unknown;
  recommend: (...args: never[]) => unknown;
}

/**
 * Runs one recommendation on a stand-in that inherits everything from `dp` and notes what
 * the two inner stages returned. The engine runs exactly ONCE: a second call would not be
 * neutral, the plateau branch writes storage each time it is read.
 */
export function watchRec<D extends DpLike, T>(dp: D, call: (watched: D) => T): { rec: T; raw: RecLike | null; base: RecLike | null } {
  let raw: RecLike | null = null;
  let base: RecLike | null = null;
  const copy = (r: unknown): RecLike | null => (r && typeof r === 'object' ? { ...(r as RecLike) } : null);
  const watched = Object.create(dp) as D;
  watched._recommendRaw = ((...args: never[]) => {
    const r = dp._recommendRaw.apply(watched, args);
    raw = copy(r);
    return r;
  }) as D['_recommendRaw'];
  watched.recommend = ((...args: never[]) => {
    const r = dp.recommend.apply(watched, args);
    base = copy(r);
    return r;
  }) as D['recommend'];
  const rec = call(watched);
  // getSmartRecommendation leaves the user's sex on DP for the later ceiling reads.
  if (Object.prototype.hasOwnProperty.call(watched, '_sex')) dp._sex = watched._sex;
  return { rec, raw, base };
}
