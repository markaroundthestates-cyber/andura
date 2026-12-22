// ══ CRIMSON ATHLETE WIDGET — snapshot writer (Android home-screen widget) ═══
// The widget never runs JS and never computes: it draws the last snapshot this
// module hands over (modules/athlete-widget). The snapshot is built from values the
// app already has (today's plan from the plan cache, readiness, the Progres calorie
// target, today's logged kcal, the last weigh-in) and written only when it changed.
// Triggers are events only: launch/foreground when the snapshot is from another day
// or account, data changes (session saved/started, meal, weight, energy check, sync
// pull), the background Health Connect job once a day, sign-out (cleared).

import {
  athleteWidgetAvailable,
  clearAthleteWidget,
  ensureAthleteWidgetMidnight,
  getAthleteWidgetSnapshot,
  setAthleteWidgetSnapshot,
} from '../modules/athlete-widget';
import {
  getTodayWorkout,
  getNutritionTargetsToday,
  getUserReadinessScore,
  resolveSessionTitle,
} from '../../src/react/lib/engineWrappers';
import type { PlannedWorkoutOutput } from '../../src/react/lib/engineWrappers';
import { currentSessionPlanOptions } from '../../src/react/lib/sessionPlan';
import { getPlanAllocationByGroup } from '../../src/react/lib/coachInsight';
import { readBayesianNutritionContext } from '../../src/react/lib/nutritionObservations';
import { guardDisplayTarget } from '../../src/react/lib/displayTargetGuard';
import { readUserMaintenanceTDEE } from '../../src/react/lib/userTdee';
import { sessionGroupType } from '../../src/react/lib/sessionTitle';
import { localKey } from '../../src/react/lib/useSessionsByDate';
import { useWorkoutStore } from '../../src/react/stores/workoutStore';
import { useNutritionStore } from '../../src/react/stores/nutritionStore';
import { useProgresStore } from '../../src/react/stores/progresStore';
import { useScheduleStore } from '../../src/react/stores/scheduleStore';
import { useOnboardingStore } from '../../src/react/stores/onboardingStore';
import { getAuthState } from '../../src/auth.js';
import { t, getCurrentLocale } from '../../src/i18n/index.js';
import { tod } from '../../src/db.js';

export type WidgetWorkoutState = 'planned' | 'active' | 'done' | 'rest' | 'unknown';

export interface AthleteWidgetSnapshot {
  v: 1;
  uid: string;
  date: string;
  lang: string;
  readiness: number | null;
  workout: { state: WidgetWorkoutState; title?: string; sub?: string };
  weight: { kg: number | null; date: string | null };
  kcal: { consumed: number | null; target: number | null };
  labels: Record<string, string>;
}

const REFRESH_DEBOUNCE_MS = 3000;

let _last: AthleteWidgetSnapshot | null = null;
let _lastJson: string | null = null;
let _timer: ReturnType<typeof setTimeout> | null = null;
// The pending timer rebuilds everything (vs. the light patch after a sync).
let _timerFull = false;
let _inFlight: Promise<void> | null = null;
let _again = false;
let _listening = false;
let _loaded = false;
// Sessions the last full build saw: a new one (e.g. from another device) re-plans.
let _sessionsSig: string | null = null;

function sessionsSignature(): string {
  const h = useWorkoutStore.getState().sessionsHistory ?? [];
  const last = h[h.length - 1];
  return `${h.length}:${last && typeof last.ts === 'number' ? last.ts : 0}:${useWorkoutStore.getState().sessionStart ?? 0}`;
}

function loadLast(): void {
  if (_loaded) return;
  _loaded = true;
  try {
    // Read back from the widget's own store (not localStorage: a new key there would
    // change the plan-cache fingerprint and cost a cold re-plan).
    const raw = getAthleteWidgetSnapshot();
    if (raw) { _last = JSON.parse(raw) as AthleteWidgetSnapshot; _lastJson = raw; }
  } catch {
    _last = null;
    _lastJson = null;
  }
}

/** "Push (chest and shoulders)" -> "Push": the widget's big title. */
function shortTitle(full: string): string {
  const i = full.indexOf(' (');
  return (i > 0 ? full.slice(0, i) : full).trim();
}

/** The plan's focus groups, biggest first, localized: "Chest & Shoulders". */
function focusGroups(plan: PlannedWorkoutOutput): string | undefined {
  const alloc = getPlanAllocationByGroup(plan.exercises);
  const groups = [...alloc.focusGroups]
    .sort((a, b) => (alloc.setsByGroup[b] ?? 0) - (alloc.setsByGroup[a] ?? 0))
    .slice(0, 3)
    .map((g) => t(`coachEngine.muscleGroupsBare.${g}`));
  if (groups.length === 0) return undefined;
  if (groups.length === 1) return groups[0];
  return `${groups.slice(0, -1).join(', ')} & ${groups[groups.length - 1]}`;
}

export function athleteWidgetLabels(): Record<string, string> {
  return {
    readiness: t('readinessVerdict.label'),
    feed: t('athleteWidget.feed'),
    rest: t('athleteWidget.rest'),
    restSub: t('athleteWidget.restSub'),
    done: t('athleteWidget.done'),
    active: t('athleteWidget.active'),
    remaining: t('athleteWidget.remaining'),
    over: t('athleteWidget.over'),
    overShort: t('athleteWidget.overShort'),
    kcal: 'kcal',
    kg: 'kg',
  };
}

function lastWeight(): { kg: number | null; date: string | null } {
  let best: { kg: number; date: string; ts: number } | null = null;
  for (const e of useProgresStore.getState().weightLog ?? []) {
    if (!e || !(Number.isFinite(e.kg) && e.kg > 0) || typeof e.date !== 'string') continue;
    if (!best || e.date > best.date || (e.date === best.date && (e.ts ?? 0) > best.ts)) best = { kg: e.kg, date: e.date, ts: e.ts ?? 0 };
  }
  return best ? { kg: Math.round(best.kg * 10) / 10, date: best.date } : { kg: null, date: null };
}

async function kcalTarget(): Promise<number | null> {
  try {
    const target = await getNutritionTargetsToday(readBayesianNutritionContext());
    if (!Number.isFinite(target.kcalTarget)) return null;
    // Same stable hero number the Progres TDEEStrip shows.
    const kcal = guardDisplayTarget(target.kcalTarget, target.kcalTarget, readUserMaintenanceTDEE()).kcal;
    return Number.isFinite(kcal) && kcal > 0 ? Math.round(kcal) : null;
  } catch {
    return null;
  }
}

/** Today's snapshot for the signed-in account, from values the app already has. */
export async function buildAthleteWidgetSnapshot(): Promise<AthleteWidgetSnapshot | null> {
  const uid = getAuthState()?.uid;
  if (!uid) return null;
  const today = tod();
  const ws = useWorkoutStore.getState();
  const active = ws.sessionStart != null;
  const history = ws.sessionsHistory ?? [];
  let doneToday: (typeof history)[number] | undefined;
  for (let i = history.length - 1; i >= 0; i--) {
    const s = history[i];
    if (s && typeof s.ts === 'number' && localKey(s.ts) === today) { doneToday = s; break; }
  }
  const restDay = useScheduleStore.getState().days?.[(new Date().getDay() + 6) % 7] === 'rest';

  let workout: AthleteWidgetSnapshot['workout'] = { state: 'unknown' };
  if (active) {
    const plan = await getTodayWorkout(currentSessionPlanOptions());
    workout = { state: 'active', ...(plan ? { title: shortTitle(resolveSessionTitle(plan.sessionType)) } : {}) };
  } else if (doneToday) {
    const type = sessionGroupType(doneToday);
    workout = { state: 'done', ...(type ? { title: shortTitle(t(`workout.sessionTitle.${type}`)) } : {}) };
  } else if (useOnboardingStore.getState().data.trainingType === 'aerobic') {
    // Classes only: no gym plan and no gym calendar, so neither a workout nor a rest day.
  } else if (restDay) {
    workout = { state: 'rest' };
  } else {
    const plan = await getTodayWorkout({});
    if (plan) {
      const sub = focusGroups(plan);
      workout = { state: 'planned', title: shortTitle(resolveSessionTitle(plan.sessionType)), ...(sub ? { sub } : {}) };
    }
  }

  const readiness = getUserReadinessScore();
  const consumed = useNutritionStore.getState().getDaily(today)?.kcal;
  return {
    v: 1,
    uid,
    date: today,
    lang: getCurrentLocale(),
    readiness: typeof readiness === 'number' && Number.isFinite(readiness) ? Math.round(readiness) : null,
    workout,
    weight: lastWeight(),
    kcal: {
      consumed: typeof consumed === 'number' && Number.isFinite(consumed) && consumed >= 0 ? Math.round(consumed) : null,
      target: await kcalTarget(),
    },
    labels: athleteWidgetLabels(),
  };
}

async function write(snap: AthleteWidgetSnapshot): Promise<void> {
  // Built for an account that has since signed out (or switched): never hand it over.
  if (getAuthState()?.uid !== snap.uid) return;
  const json = JSON.stringify(snap);
  loadLast();
  if (json === _lastJson) return; // unchanged: no write, no redraw
  _last = snap;
  _lastJson = json;
  await setAthleteWidgetSnapshot(json);
}

/** Build and hand over today's snapshot now (coalesces concurrent calls). */
export async function refreshAthleteWidget(): Promise<void> {
  if (!athleteWidgetAvailable()) return;
  if (_inFlight) { _again = true; return _inFlight; }
  _inFlight = (async () => {
    try {
      do {
        _again = false;
        const sig = sessionsSignature();
        const snap = await buildAthleteWidgetSnapshot();
        _sessionsSig = sig;
        if (snap) await write(snap);
        else await resetAthleteWidget();
      } while (_again);
    } catch {
      // best effort: the widget keeps its last snapshot
    } finally {
      _inFlight = null;
    }
  })();
  return _inFlight;
}

/** Debounced refresh for data-change call sites (meal, weight, sync, energy check). */
export function scheduleAthleteWidgetRefresh(delayMs: number = REFRESH_DEBOUNCE_MS): void {
  if (!athleteWidgetAvailable()) return;
  if (_timer) clearTimeout(_timer);
  _timerFull = true;
  _timer = setTimeout(() => { _timer = null; void refreshAthleteWidget(); }, delayMs);
}

/** True when what the widget shows belongs to another day or account. */
export function athleteWidgetStale(): boolean {
  if (!athleteWidgetAvailable()) return false; // no widget module (iOS/web/tests)
  loadLast();
  const uid = getAuthState()?.uid ?? null;
  return !_last || _last.date !== tod() || _last.uid !== uid;
}

/** A session just started: flip the workout block without re-planning. */
export function markAthleteWidgetActive(): void {
  loadLast();
  // The next light patch must not trust the pre-session signature (a pause or a
  // discard puts sessionStart back to null): rebuild in full instead.
  _sessionsSig = null;
  if (!_last || !athleteWidgetAvailable()) { scheduleAthleteWidgetRefresh(); return; }
  if (_last.workout.state === 'active') return;
  const { title } = _last.workout;
  void write({ ..._last, workout: { state: 'active', ...(title ? { title } : {}) } }).catch(() => {});
}

/**
 * Readiness, the last weigh-in or today's logged kcal may have changed (sync pull,
 * Health Connect import): patch those cheap values into today's snapshot without
 * re-planning. Another day/account, or a session that appeared (another device),
 * gets the full rebuild instead.
 */
export async function refreshAthleteWidgetLight(): Promise<void> {
  if (!athleteWidgetAvailable()) return;
  loadLast();
  if (athleteWidgetStale() || !_last || sessionsSignature() !== _sessionsSig) { await refreshAthleteWidget(); return; }
  const readiness = getUserReadinessScore();
  const consumed = useNutritionStore.getState().getDaily(_last.date)?.kcal;
  await write({
    ..._last,
    readiness: typeof readiness === 'number' && Number.isFinite(readiness) ? Math.round(readiness) : null,
    weight: lastWeight(),
    kcal: { ..._last.kcal, consumed: typeof consumed === 'number' && Number.isFinite(consumed) && consumed >= 0 ? Math.round(consumed) : null },
  }).catch(() => {});
}

/** Signed out / account wiped: the widget shows the empty plate. */
export async function resetAthleteWidget(): Promise<void> {
  _loaded = true;
  _last = null;
  _lastJson = null;
  if (_timer) { clearTimeout(_timer); _timer = null; }
  await clearAthleteWidget().catch(() => {});
}

/** Once at boot: sync pulls refresh it, sign-out clears it. */
export function installAthleteWidget(): void {
  if (_listening || !athleteWidgetAvailable()) return;
  _listening = true;
  void ensureAthleteWidgetMidnight().catch(() => {});
  const w = globalThis as unknown as { addEventListener?: (type: string, fn: () => void) => void };
  w.addEventListener?.('andura:synced', () => {
    if (_timer && _timerFull) return; // a full rebuild is already due: it covers the sync
    if (_timer) clearTimeout(_timer);
    _timerFull = false;
    _timer = setTimeout(() => { _timer = null; void refreshAthleteWidgetLight(); }, REFRESH_DEBOUNCE_MS);
  });
  w.addEventListener?.('andura:signedout', () => { void resetAthleteWidget(); });
}
