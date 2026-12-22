// proactive_connected_v1 (D189 #9, 2026-12-21) — the real data behind proactiveEngine.
// Every caller passed `{}`, so the checks never saw a log, a meal or an energy answer.
// This reads what each check expects from the stores the app writes today:
//   - protein   ← nutritionStore.dailyLog, completed days only (today is still being
//                 logged), against the app's own target (1.8 g/kg, userProfile)
//   - readiness ← the daily energy answers, scored like the readiness card (the answer
//                 plus the food of the day before, against what he usually eats)
//   - logs      ← the training log plus the logged classes (streak, inactivity, untrained groups)
//   - groups    ← only the big groups he has trained before, so a group the plan never
//                 gave him is not "untrained"
// Not passed on purpose (see getProactiveAlerts): kcals (compared with a flat constant,
// every cut day fired), water and peak hours (nothing writes them any more; both would
// nag by the clock), the noisy 7-day weight halves (the cut alert reads the scale trend).

import { DB, todDate } from '../../db.js';
import { now as clockNow } from '../../engine/clock.js';
import { getReadinessScore } from '../../engine/readiness.js';
import { getExerciseMetadata } from '../../engine/exerciseLibrary.js';
import { resolveCanonical } from '../../engine/exerciseAliases.js';
import { isEnabled } from '../../util/featureFlags.js';
import { useNutritionStore } from '../stores/nutritionStore';
import { useOnboardingStore } from '../stores/onboardingStore';
import { useAerobicStore } from '../stores/aerobicStore';
import { computeProteinTargetG, readUserWeightKg } from './userProfile';
import { readPlannedSessionsPerWeek } from './userTdee';
import { usualKcalBefore } from './fuel';

const MAJOR_GROUPS = new Set(['piept', 'spate', 'umeri', 'picioare-quads', 'picioare-hamstrings', 'fese']);
// "Untrained" means more than a week: a group trained once a week is on plan.
const UNTRAINED_MIN_DAYS = 8;
const DAY_MS = 86400000;

function dayISO(nowMs: number, back: number): string {
  const d = new Date(nowMs);
  d.setDate(d.getDate() - back);
  return todDate(d);
}

/** Days without training that are off plan: the usual gap between sessions + 3, at least 4. */
export function inactivityMinDays(perWeek: number | null): number {
  if (perWeek == null || !(perWeek > 0)) return 4;
  return Math.max(4, Math.ceil(7 / perWeek) + 3);
}

/** The context runProactiveChecks reads; `{}` with the flag off (the historical call). */
export function proactiveContext(nowMs: number = clockNow()): Record<string, unknown> {
  if (!isEnabled('proactive_connected_v1')) return {};
  const weight = readUserWeightKg();
  const proteinTargetG = computeProteinTargetG(weight);
  const getDaily = useNutritionStore.getState().getDaily;

  // Protein: yesterday and the day before, only when both were logged.
  const prots: Record<string, number> = {};
  for (const back of [1, 2]) {
    const date = dayISO(nowMs, back);
    const p = getDaily(date)?.protein;
    if (typeof p === 'number' && p > 0) prots[date] = p;
  }

  // Readiness: the energy answers of the last 5 days, as the score the app shows.
  const answers = (DB.get('readiness') as Record<string, unknown> | null) ?? {};
  const readiness: Record<string, number> = {};
  for (let back = 0; back < 5; back++) {
    const date = dayISO(nowMs, back);
    const raw = Number(answers[date]);
    if (!Number.isFinite(raw) || raw < 1) continue;
    const prev = dayISO(nowMs, back + 1);
    const ate = getDaily(prev);
    const score = getReadinessScore(raw, ate?.kcal ?? null, ate?.protein ?? null,
      usualKcalBefore(prev), proteinTargetG, nowMs - back * DAY_MS);
    if (typeof score === 'number') readiness[date] = score;
  }

  const logsRaw = (DB.getShared ? DB.getShared('logs') : DB.get('logs')) as unknown;
  const logs = Array.isArray(logsRaw) ? (logsRaw as Array<{ ex?: string; baseline?: boolean }>) : [];
  const muscleExercises: Record<string, string[]> = {};
  const seen = new Set<string>();
  // Classes only: no gym plan, so no lifting group is "untrained".
  const classesOnly = useOnboardingStore.getState().data.trainingType === 'aerobic';
  for (const l of classesOnly ? [] : logs) {
    if (!l || typeof l.ex !== 'string' || l.baseline || seen.has(l.ex)) continue;
    seen.add(l.ex);
    const group = getExerciseMetadata(resolveCanonical(l.ex))?.muscle_target_primary;
    if (typeof group !== 'string' || !MAJOR_GROUPS.has(group)) continue;
    (muscleExercises[group] ??= []).push(l.ex);
  }

  // A class is training: it ends a break and keeps a streak. Anchored on its own day
  // (a class can be logged days later).
  const trained = logs.length === 0 ? logs : [...logs, ...useAerobicStore.getState().sessions.map((c) => {
    const sameDay = todDate(new Date(c.ts)) === c.date;
    return { date: c.date, ts: sameDay ? c.ts : new Date(`${c.date}T12:00:00`).getTime() };
  })];

  return {
    nowMs,
    user: { weight, proteinTargetG },
    prots: Object.keys(prots).length === 2 ? prots : null,
    readiness,
    logs: trained,
    muscleExercises,
    undertrainedMinDays: UNTRAINED_MIN_DAYS,
    inactivityMinDays: inactivityMinDays(readPlannedSessionsPerWeek()),
  };
}
