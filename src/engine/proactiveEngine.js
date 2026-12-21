// ══ PROACTIVE ENGINE — 10 verificari proactive ════════════════════════════
// Returneaza alerte actionabile pentru user (proteina, somn, PR, recuperare etc.)
//
// i18n boundary: the engine stays locale-agnostic — each check emits a stable
// semantic `messageKey` (proactive.*) + `messageParams` (numbers/strings only,
// NO localized copy). Text is resolved via t() at the React render boundary
// (engineWrappers.getProactiveAlerts). Mirrors the PrFlash key-emit pattern.
import { KCAL_TARGET } from '../constants.js';
import { tod, todDate, todTs } from '../db.js';
import { READINESS_PR, READINESS_MED } from './readiness.js';
import { now as clockNow } from './clock.js';

// §07.198-204: each check accepts an optional trailing `nowMs` that DEFAULTS to
// the real clock (clock.js → Date.now). Production callers pass nothing, so the
// computed windows ("last N days", staleness) are byte-identical to the prior
// inline `new Date()` / `Date.now()`. Injection exists only to make the
// date-dependent branches deterministically testable. NOTE: checks that anchor
// on db.js tod()/todDate() ("today") still read the db.js clock for that anchor.

/**
 * Resolve a Date from optional injected epoch ms, defaulting to the real clock.
 * @param {number} [nowMs]
 * @returns {Date}
 */
function _nowDate(nowMs) {
  return nowMs == null ? new Date(clockNow()) : new Date(nowMs);
}

/** @typedef {Record<string, number>} DateMap */
/** @typedef {Record<string, number | {score?: number} | null>} ReadinessMap */
/** @typedef {Array<{baseline?: boolean, ex?: string, date?: string, ts?: number, rpe?: number, w?: number, reps?: number}>} PaLog */
/** @typedef {Record<string, number>} HourCounts */
/** @typedef {{warning?: number, info?: number, success?: number}} SeverityOrderMap */

/**
 * Check 1: Deficit de proteina.
 * Tinta: 2.2g/kg corp. Alerta daca media ultimelor 3 zile e sub 80% din tinta.
 */
/**
 * @param {DateMap | null | undefined} prots
 * @param {number | null | undefined} bodyweightKg
 * @param {number} [nowMs] Injected epoch ms; defaults to real clock.
 * @param {number | null} [targetG] the app's own protein target (g/day); defaults to 2.2 g/kg.
 */
export function checkProteinDeficit(prots, bodyweightKg, nowMs, targetG) {
  if (!prots || !bodyweightKg) return null;
  const last3 = Array.from({ length: 3 }, (_, i) => {
    const d = _nowDate(nowMs);
    d.setDate(d.getDate() - i);
    return todDate(d);
  });
  const values = last3.map((d) => prots[d]).filter((v) => v !== undefined && v !== null);
  if (values.length === 0) return null;
  const avgProt = values.reduce((a, b) => a + Number(b), 0) / values.length;
  const target = targetG != null && targetG > 0 ? targetG : bodyweightKg * 2.2;
  if (avgProt < target * 0.8) {
    return {
      type: 'protein_deficit',
      severity: 'warning',
      messageKey: 'proactive.proteinDeficit',
      messageParams: { days: values.length, avg: Math.round(avgProt), target: Math.round(target) },
      avgProtein: Math.round(avgProt),
      target: Math.round(target),
    };
  }
  return null;
}

/**
 * Check 2: Sleep debt proxy — readiness trend descrescator.
 * 3+ zile consecutive cu readiness < 60.
 */
/**
 * @param {ReadinessMap | null | undefined} readiness
 * @param {number} [nowMs] Injected epoch ms; defaults to real clock.
 */
export function checkSleepDebt(readiness, nowMs) {
  if (!readiness) return null;
  const last5 = Array.from({ length: 5 }, (_, i) => {
    const d = _nowDate(nowMs);
    d.setDate(d.getDate() - i);
    return todDate(d);
  });
  const values = last5
    .map(d => {
      const r = readiness[d];
      return typeof r === 'object' ? r?.score : (typeof r === 'number' ? r : null);
    })
    .filter(v => v !== null);

  if (values.length < 3) return null;
  const consecutiveLow = values.slice(0, 3).every((v) => v != null && v < READINESS_MED);
  if (consecutiveLow) {
    return {
      type: 'sleep_debt',
      severity: 'warning',
      messageKey: 'proactive.sleepDebt',
      messageParams: { threshold: READINESS_MED, days: values.slice(0, 3).length },
      values: values.slice(0, 3),
    };
  }
  return null;
}

/**
 * Check 3: Oportunitate PR — readiness >= 85 si nu a mai fost PR in 14 zile.
 */
/**
 * @param {ReadinessMap | null | undefined} readiness
 * @param {Array<{baseline?: boolean, ex?: string, ts?: number, isPR?: boolean}> | null | undefined} logs
 * @param {number} [nowMs] Injected epoch ms; defaults to real clock.
 */
export function checkPROpportunity(readiness, logs, nowMs) {
  if (!readiness || !logs) return null;
  const today = tod();
  const todayScore = (() => {
    const r = readiness[today];
    return typeof r === 'object' ? r?.score : (typeof r === 'number' ? r : null);
  })();
  if (!todayScore || todayScore < READINESS_PR) return null;

  // Check last PR
  const twoWeeksAgo = (nowMs == null ? clockNow() : nowMs) - 14 * 24 * 3600 * 1000;
  const recentPR = logs.some((l) => l.isPR && (l.ts ?? 0) > twoWeeksAgo);
  if (!recentPR) {
    return {
      type: 'pr_opportunity',
      severity: 'info',
      messageKey: 'proactive.prOpportunity',
      messageParams: { score: todayScore },
      readinessScore: todayScore,
    };
  }
  return null;
}

/**
 * Check 4: Grupe musculare neantronate 5+ zile.
 * Computes daysSinceLast from logs directly (getMuscleState returns {muscle:0-100}).
 */
/**
 * @param {PaLog | null | undefined} logs
 * @param {Record<string, any> | null | undefined} muscleState
 * @param {Record<string, string[]> | null | undefined} muscleExercises
 * @param {number} [nowMs] Injected epoch ms; defaults to real clock.
 * @param {number} [minDays] untrained for more than this many days; default 5.
 */
export function checkRecoveryGroups(logs, muscleState, muscleExercises, nowMs, minDays = 5) {
  if (!logs || logs.length === 0) return null;
  if (!muscleExercises) return null;

  const now = nowMs == null ? clockNow() : nowMs;
  /** @type {Record<string, number>} */
  const daysSinceLast = {};

  for (const [muscle, exercises] of Object.entries(muscleExercises)) {
    const relevant = logs.filter((l) => l.ex && exercises.includes(l.ex) && !l.baseline);
    if (relevant.length === 0) {
      daysSinceLast[muscle] = Infinity;
    } else {
      const lastTs = Math.max(...relevant.map((l) => l.ts || (l.date ? new Date(l.date).getTime() : 0)));
      daysSinceLast[muscle] = (now - lastTs) / 86400000;
    }
  }

  const undertrained = Object.entries(daysSinceLast)
    .filter(([, days]) => days > minDays)
    .map(([group]) => group);

  if (undertrained.length > 0) {
    return {
      type: 'undertrained_groups',
      severity: 'info',
      messageKey: 'proactive.undertrainedGroups',
      messageParams: { groups: undertrained.join(', '), days: minDays },
      groups: undertrained,
    };
  }
  return null;
}

/**
 * Check 5: Streak de antrenament — motivational.
 */
/**
 * @param {PaLog | null | undefined} logs
 * @param {number} [nowMs] Injected epoch ms; defaults to real clock.
 */
export function checkTrainingStreak(logs, nowMs) {
  if (!logs || logs.length === 0) return null;
  const days = new Set(
    logs.map((l) => {
      const ts = l.ts ?? (l.date ? new Date(l.date).getTime() : null);
      return ts ? todTs(ts) : null;
    }).filter(Boolean)
  );
  let streak = 0;
  const today = _nowDate(nowMs);
  for (let i = 0; ; i++) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    if (days.has(todDate(d))) streak++;
    else break;
  }
  if (streak >= 5) {
    return {
      type: 'training_streak',
      severity: 'success',
      messageKey: 'proactive.trainingStreak',
      messageParams: { streak },
      streak,
    };
  }
  return null;
}

/**
 * Check 6: Kcal sub tinta (KCAL_TARGET) — prea mult deficit.
 */
/**
 * @param {DateMap | null | undefined} kcals
 * @param {number | null | undefined} currentKcalTarget
 * @param {number} [nowMs] Injected epoch ms; defaults to real clock.
 */
export function checkKcalDeficit(kcals, currentKcalTarget, nowMs) {
  if (!kcals || !currentKcalTarget) return null;
  const last3 = Array.from({ length: 3 }, (_, i) => {
    const d = _nowDate(nowMs);
    d.setDate(d.getDate() - i);
    return todDate(d);
  });
  const values = last3.map((d) => kcals[d]).filter((v) => v !== undefined && v !== null);
  if (values.length === 0) return null;
  const avgKcal = values.reduce((a, b) => a + Number(b), 0) / values.length;
  if (avgKcal < KCAL_TARGET) {
    return {
      type: 'kcal_too_low',
      severity: 'warning',
      messageKey: 'proactive.kcalTooLow',
      messageParams: { days: values.length, avg: Math.round(avgKcal), target: KCAL_TARGET },
      avgKcal: Math.round(avgKcal),
    };
  }
  return null;
}

/**
 * Check 7: Sesiune planificata dar ore de varf depasite.
 */
/**
 * @param {Record<number, number> | null | undefined} peakHours
 * @param {number} [nowMs] Injected epoch ms; defaults to real clock.
 */
export function checkPeakHours(peakHours, nowMs) {
  if (!peakHours || Object.keys(peakHours).length === 0) return null;
  const _d = _nowDate(nowMs);
  const hour = _d.getHours();
  const today = _d.getDay(); // 0-6
  const peakStart = peakHours[today];
  if (peakStart !== undefined && hour > peakStart + 2) {
    return {
      type: 'past_peak_hours',
      severity: 'info',
      messageKey: 'proactive.pastPeakHours',
      messageParams: { start: peakStart, end: peakStart + 2 },
    };
  }
  return null;
}

/**
 * Check 8: Greutate corporala in crestere la CUT.
 */
/**
 * @param {DateMap | null | undefined} weights
 * @param {boolean | null | undefined} isInCut
 * @param {number} [nowMs] Injected epoch ms; defaults to real clock.
 */
export function checkWeightTrend(weights, isInCut, nowMs) {
  if (!isInCut || !weights) return null;
  const last7 = Array.from({ length: 7 }, (_, i) => {
    const d = _nowDate(nowMs);
    d.setDate(d.getDate() - i);
    return todDate(d);
  });
  const values = last7.map((d) => weights[d]).filter((v) => v !== undefined && v !== null).map(Number);
  if (values.length < 4) return null;
  const firstHalf = values.slice(Math.floor(values.length / 2));
  const secondHalf = values.slice(0, Math.floor(values.length / 2));
  const avgOld = firstHalf.reduce((a, b) => a + b, 0) / firstHalf.length;
  const avgNew = secondHalf.reduce((a, b) => a + b, 0) / secondHalf.length;
  if (avgNew > avgOld + 0.3) {
    return {
      type: 'weight_increasing_in_cut',
      severity: 'warning',
      messageKey: 'proactive.weightIncreasingInCut',
      messageParams: { delta: (avgNew - avgOld).toFixed(1) },
      trend: +(avgNew - avgOld).toFixed(2),
    };
  }
  return null;
}

/**
 * Check 9: Nu s-a antrenat 4+ zile.
 */
/**
 * @param {PaLog | null | undefined} logs
 * @param {number} [nowMs] Injected epoch ms; defaults to real clock.
 * @param {number} [minDays] fires from this many days without training; default 4.
 */
export function checkInactivity(logs, nowMs, minDays = 4) {
  if (!logs || logs.length === 0) return null;
  const lastTs = Math.max(...logs.map((l) => l.ts ?? 0).filter(Boolean));
  // No usable ts (empty filter → Math.max() === -Infinity) → cannot compute.
  if (!Number.isFinite(lastTs) || lastTs <= 0) return null;
  const daysSinceLast = ((nowMs == null ? clockNow() : nowMs) - lastTs) / (24 * 3600 * 1000);
  if (daysSinceLast >= minDays) {
    return {
      type: 'inactivity',
      severity: 'warning',
      messageKey: 'proactive.inactivity',
      messageParams: { days: Math.floor(daysSinceLast) },
      daysSinceLast: Math.floor(daysSinceLast),
    };
  }
  return null;
}

/**
 * Check 10: Hidratare insuficienta (waters < 2L).
 */
/** @param {DateMap | null | undefined} waters */
export function checkHydration(waters) {
  if (!waters) return null;
  const today = tod();
  const todayWater = waters[today];
  if (todayWater !== undefined && todayWater !== null && Number(todayWater) < 2000) {
    return {
      type: 'low_hydration',
      severity: 'info',
      messageKey: 'proactive.lowHydration',
      messageParams: { ml: Number(todayWater), target: 2000 },
      ml: Number(todayWater),
    };
  }
  return null;
}

/**
 * Ruleaza toate cele 10 verificari si returneaza alertele active.
 * @param {Record<string, any> | null | undefined} ctx - CoachContext + extra fields
 * @returns {Array<any>} alerts sorted by severity (warning first, then info, then success)
 */
export function runProactiveChecks(ctx) {
  /** @type {Record<string, any>} */
  const safe = ctx ?? {};
  const {
    prots, weights, kcals, waters, readiness, logs,
    muscleState, isInCut, peakHours,
    user, nowMs,
  } = safe;

  const bodyweightKg = user?.weight ?? weights?.[tod()] ?? null;
  const currentKcalTarget = user?.kcalTarget ?? null;
  // proactive_connected_v1 (D189 #9) — the React context passes the app's own protein
  // target and the per-user day thresholds; absent → the historical defaults.
  const proteinTargetG = user?.proteinTargetG ?? null;

  // §07.198-204: ctx.nowMs (optional) is threaded into every clock-reading check;
  // omitted in production → each check falls back to the real clock (byte-identical).
  const checks = [
    checkProteinDeficit(prots, bodyweightKg, nowMs, proteinTargetG),
    checkSleepDebt(readiness, nowMs),
    checkPROpportunity(readiness, logs, nowMs),
    checkRecoveryGroups(logs, muscleState, safe.muscleExercises, nowMs, safe.undertrainedMinDays),
    checkTrainingStreak(logs, nowMs),
    checkKcalDeficit(kcals, currentKcalTarget, nowMs),
    checkPeakHours(peakHours, nowMs),
    checkWeightTrend(weights, isInCut, nowMs),
    checkInactivity(logs, nowMs, safe.inactivityMinDays),
    checkHydration(waters),
  ];

  /** @type {Record<string, number>} */
  const SEVERITY_ORDER = { warning: 0, info: 1, success: 2 };
  const filtered = /** @type {Array<{severity?: string}>} */ (checks.filter(Boolean));
  return filtered
    .sort((a, b) => (SEVERITY_ORDER[a.severity ?? ''] ?? 9) - (SEVERITY_ORDER[b.severity ?? ''] ?? 9));
}
