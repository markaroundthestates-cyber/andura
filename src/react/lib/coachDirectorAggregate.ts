// ══ COACH DIRECTOR AGGREGATE — Phase 6 Option B Composer Enrich ═══════════
// Per Daniel CEO "quality over speed" 2026-05-18 → Option B Bugatti composer
// React-side pure-function engines direct (stagnationDetector + adherence +
// proactiveEngine + prHistoryAggregate) NU CoachDirector.buildSession
// heavyweight side-effects (CDL write + Sentry capture + Auto-backup).
//
// Phase 5 task_06 thin 4-field bundle (readiness + fatigue + plannedWorkout +
// isRestDay) enriched cu 4 NEW fields composer:
//   - patternsBanner V1 LOCK 2 patterns (STAGNATION + LOW_ADHERENCE)
//   - prWallRecent slice top 3 sorted desc din getPRHistoryAll
//   - alerts via getProactiveAlerts severity 3-tier
//   - source 'engine'|'baseline' aggregate flag
//
// Async signature ALIGNED cu task_02 D027 Option C cascade (await
// getTodayWorkout).

import type {
  ReadinessOutput,
  FatigueOutput,
  PlannedWorkoutOutput,
  PatternBanner,
  ProactiveAlert,
  CoachRestReason,
} from './engineWrappers';
import {
  getReadiness,
  getFatigue,
  getTodayWorkout,
  getPatternsBanner,
  getProactiveAlerts,
  getCoachRestReason,
} from './engineWrappers';
import { getPRHistoryAll } from './prHistoryAggregate';
import { proactiveContext } from './proactiveContext';
import type { PRRecord } from './prHistoryAggregate';
import { composeStep } from '../../engine/composeSteps.js';
import type { ComposeRun } from '../../engine/composeSteps.js';

const PR_WALL_RECENT_LIMIT = 3; // top 3 most recent PRs per Antrenor home

export interface CoachTodayOutput {
  readiness: ReadinessOutput | null;
  fatigue: FatigueOutput | null;
  plannedWorkout: PlannedWorkoutOutput | null;
  isRestDay: boolean;
  patternsBanner: PatternBanner[];
  prWallRecent: PRRecord[];
  alerts: ProactiveAlert[];
  // §F-pass2-coachrest-01 audit fix — engine-driven rest reason for CoachRestCard
  // wire. Null cand zero data (T0 fresh) → CoachRestCard renders generic message.
  restReason: CoachRestReason | null;
  source: 'engine' | 'baseline';
}

/**
 * Phase 6 Option B enrich aggregate per DECISIONS.md §D027. Composes
 * task_02 async planned workout + task_05 sync composer outputs (patterns +
 * alerts) + Phase 5 task_11 PR history slice top 3.
 *
 * `source` flag: 'engine' cand orice composer returns non-empty signal;
 * 'baseline' cand all composers empty (T0 fresh user pre-data).
 */
export async function getCoachToday(
  opts: { isInCut?: boolean; run?: ComposeRun | null } = {},
): Promise<CoachTodayOutput> {
  // The synchronous composers run as compose steps (composeSteps: a yield point, then
  // one storage read scope each) — same calls, same order. opts.run superseded → the
  // next step throws ComposeSuperseded (the plan itself is shared through planCache).
  const { run: runOpt, ...readinessOpts } = opts;
  const run = runOpt ?? null;
  const { readiness, fatigue } = await composeStep(run, 'readiness', () => {
    const readiness = getReadiness(readinessOpts);
    const fatigue = getFatigue();
    return { readiness, fatigue };
  });
  const plannedWorkout = await getTodayWorkout();
  const isRestDay = plannedWorkout === null;
  const { patternsBanner, prWallRecent, alerts, restReason } = await composeStep(run, 'coachExtras', () => {
    const patternsBanner = getPatternsBanner();
    const allPRs = getPRHistoryAll();
    // getPRHistoryAll already sorts reverse-chrono — defensive re-sort + slice
    const prWallRecent = allPRs
      .slice()
      .sort((a, b) => b.sessionTs - a.sessionTs)
      .slice(0, PR_WALL_RECENT_LIMIT);
    const alerts = getProactiveAlerts(proactiveContext(), { home: true });
    const restReason = isRestDay ? getCoachRestReason() : null;
    return { patternsBanner, prWallRecent, alerts, restReason };
  });
  const hasEngineData =
    readiness !== null ||
    fatigue !== null ||
    plannedWorkout !== null ||
    patternsBanner.length > 0 ||
    prWallRecent.length > 0 ||
    alerts.length > 0 ||
    restReason !== null;
  return {
    readiness,
    fatigue,
    plannedWorkout,
    isRestDay,
    patternsBanner,
    prWallRecent,
    alerts,
    restReason,
    source: hasEngineData ? 'engine' : 'baseline',
  };
}
