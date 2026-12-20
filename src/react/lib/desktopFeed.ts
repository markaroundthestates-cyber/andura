// ══ DESKTOP FEED — Andura -> Crimson snapshot (contract v1) ═══════════════
// Opt-in (Settings > Preferinte > Avansat). Andura computes, the desktop widget
// only displays: this module packs FINISHED values from the existing engine
// wrappers / stores into one snapshot and PUTs it to RTDB feeds/<token>.json,
// which the widget reads with a plain unauthenticated GET.
//
// Contract (Rainmeter/ANDURA_FEED.md):
//   - token = 32 random hex chars, stored at users/<uid>/feedToken (every device
//     of the user writes the same feed); disable deletes feed + token.
//   - exercise names + groups = canonical English engine names; title/coach =
//     app-language prose (`lang`).
//   - NO body weight, NO email, NO uid in the feed — unless the user also turns on
//     "Date metabolice in feed" (separate opt-in, OFF by default, D178): then an
//     optional `metabolic` block carries the dated weight + logged-kcal log for
//     the metabolic.html dashboard (desktopFeedMetabolic.ts, loaded lazily).
//   - written on app launch (max 1/h), session end, nutrition log + weight log (debounced).
//
// Every field is optional (missing = unknown → the widget hides the block).
// Nothing here throws: each block is built in its own try, the network calls
// swallow every failure (mirror notificationPrefsSync.ts).

import { FIREBASE_URL, getUserPath } from '../../firebase.js';
import { getAuthState, getIdToken } from '../../auth.js';
import { exercisesUnderLoad } from './sessionLoad';
import { getCurrentLocale } from '../../i18n/index.js';
import { groupForExerciseBig11 } from '../../engine/muscleRecovery.js';
import { BIG11_RO_TO_EN_MAP } from '../../engine/periodization/constants.js';
import { useWorkoutStore } from '../stores/workoutStore';
import type { LastSessionSummary } from '../stores/workoutStore';
import { useNutritionStore } from '../stores/nutritionStore';
import { useSettingsStore } from '../stores/settingsStore';
import { weekStartIso } from '../stores/scheduleStore';
import {
  getTodayWorkout,
  getNutritionTargetsToday,
  getUserReadinessScore,
  getLaggingSignal,
  getCalibrationMaturity,
  resolveSessionTitle,
} from './engineWrappers';
import type { PlannedWorkoutOutput } from './engineWrappers';
import { ENGINE_WORKOUT_TITLE_FALLBACK } from './scheduleAdapterAggregate';
import { currentSessionPlanOptions } from './sessionPlan';
import { composeCoachInsight, getPlanAllocationByGroup } from './coachInsight';
import { sessionDisplayTitle } from './sessionTitle';
import { localKey } from './useSessionsByDate';
import { readBayesianNutritionContext } from './nutritionObservations';
import { guardDisplayTarget } from './displayTargetGuard';
import { readPlannedSessionsPerWeek, readUserMaintenanceTDEE } from './userTdee';
import type { DesktopFeedMetabolic } from './desktopFeedMetabolic';

export interface DesktopFeedExercise { name: string; sets?: number; reps?: string; kg?: number }
export interface DesktopFeedPR { name: string; kg: number; reps: number; kind: string }

export interface DesktopFeed {
  v: 1;
  ts: number;
  lang?: string;
  today?: {
    date: string;
    planned?: boolean;
    done?: boolean;
    title?: string;
    groups?: string[];
    estMin?: number;
    remindAt?: string;
    exercises?: DesktopFeedExercise[];
    coach?: string[];
  };
  last?: {
    id: string;
    date: string;
    title?: string;
    durationMin?: number;
    sets?: number;
    volumeKg?: number;
    prs?: DesktopFeedPR[];
  };
  week?: { done: number; planned?: number };
  nutrition?: { kcal?: number; protein?: number; loggedKcal?: number; loggedProtein?: number };
  recovery?: { score?: number; deload?: boolean };
  /** Only with the metabolic opt-in ON (D178). */
  metabolic?: DesktopFeedMetabolic;
}

const CACHE_KEY = 'andura-desktop-feed'; // {uid, token} — local cache, never synced
const LAUNCH_TS_KEY = 'andura-desktop-feed-launch-ts';
const METABOLIC_KEY = 'andura-desktop-feed-metabolic'; // {uid, on} — cache of users/<uid>/feedMetabolic
const REVOKE_KEY = 'andura-desktop-feed-metabolic-revoke'; // {uid, token} — an OFF that did not land yet
export const FEED_LAUNCH_THROTTLE_MS = 60 * 60_000;
export const FEED_NUTRITION_DEBOUNCE_MS = 5_000;
const COACH_LINES_MAX = 4;
const TOKEN_RE = /^[0-9a-f]{32}$/;

// ── Token ────────────────────────────────────────────────────────────────

/** 32 random lowercase hex chars (crypto.getRandomValues). */
export function generateFeedToken(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function currentUid(): string | null {
  try {
    return getAuthState()?.uid ?? null;
  } catch {
    return null;
  }
}

function readCachedToken(): string | null {
  try {
    const uid = currentUid();
    if (!uid) return null;
    const raw = JSON.parse(localStorage.getItem(CACHE_KEY) ?? 'null') as { uid?: unknown; token?: unknown } | null;
    if (raw && raw.uid === uid && typeof raw.token === 'string' && TOKEN_RE.test(raw.token)) return raw.token;
    return null;
  } catch {
    return null;
  }
}

function writeCachedToken(token: string | null): void {
  try {
    const uid = currentUid();
    if (token && uid) localStorage.setItem(CACHE_KEY, JSON.stringify({ uid, token }));
    else localStorage.removeItem(CACHE_KEY);
  } catch {
    // storage unavailable — the next launch re-reads the token from the server
  }
}

/** Full public feed URL for the current user, or null when the feed is off. */
export function getDesktopFeedUrl(): string | null {
  const token = readCachedToken();
  return token ? `${FIREBASE_URL}/feeds/${token}.json` : null;
}

/** Metabolic block opt-in (D178), cached per account. OFF by default. */
export function isFeedMetabolicOn(): boolean {
  try {
    const uid = currentUid();
    if (!uid) return false;
    const raw = JSON.parse(localStorage.getItem(METABOLIC_KEY) ?? 'null') as { uid?: unknown; on?: unknown } | null;
    return !!raw && raw.uid === uid && raw.on === true;
  } catch {
    return false;
  }
}

function writeMetabolicCache(on: boolean): void {
  try {
    const uid = currentUid();
    if (on && uid) localStorage.setItem(METABOLIC_KEY, JSON.stringify({ uid, on: true }));
    else localStorage.removeItem(METABOLIC_KEY);
  } catch {
    // storage unavailable — the next publish re-reads the server value
  }
}

/** Dashboard page for the current feed (the token rides in the hash, never sent to a server). */
export function getMetabolicDashboardUrl(): string | null {
  const token = readCachedToken();
  // The native app has no `location` (Hermes throws a ReferenceError on the bare
  // global — it crashed the native Settings > Preferences screen); fall back to the
  // public site like auth.js does.
  const origin =
    typeof window !== 'undefined' && window.location && window.location.origin
      ? window.location.origin
      : 'https://andura.app';
  return token ? `${origin}/metabolic.html#${token}` : null;
}

async function authedUrl(path: string): Promise<string | null> {
  const idToken = await getIdToken();
  if (!idToken) return null;
  return `${FIREBASE_URL}/${path}.json?auth=${encodeURIComponent(idToken)}`;
}

async function rtdb(path: string, method: 'GET' | 'PUT' | 'PATCH' | 'DELETE', body?: unknown): Promise<Response | null> {
  const url = await authedUrl(path);
  if (!url) return null;
  return fetch(url, {
    method,
    ...(body !== undefined ? { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } } : {}),
    signal: AbortSignal.timeout(15000),
  });
}

/**
 * Server token (users/<uid>/feedToken), refreshed into the local cache.
 * undefined = unknown (the GET failed and nothing is cached): a caller must not read
 * that as "no feed" — minting a new token then orphaned the old public feed
 * (Codex fix-review 12-16 auth #4).
 */
async function refreshTokenFromServer(): Promise<string | null | undefined> {
  const userPath = getUserPath();
  if (!userPath) return null;
  const res = await rtdb(`${userPath}/feedToken`, 'GET');
  if (!res || !res.ok) return readCachedToken() ?? undefined; // network/auth trouble → keep cache
  const val: unknown = await res.json();
  const token = typeof val === 'string' && TOKEN_RE.test(val) ? val : null;
  writeCachedToken(token);
  return token;
}

/**
 * Turn the feed on: reuse the account's token when another device already
 * enabled it, else generate + store one. Publishes immediately. Returns the
 * feed URL, or null when anonymous / the write failed. Never throws.
 */
export async function enableDesktopFeed(): Promise<string | null> {
  try {
    const userPath = getUserPath();
    if (!userPath) return null;
    let token = await refreshTokenFromServer();
    if (token === undefined) return null;
    if (!token) {
      token = generateFeedToken();
      // Claim the token for this account first (Codex audit 12-15, auth #4): the feed rule
      // asks feedOwners/<token> who may write, so another account that copies the token
      // into its own feedToken can no longer overwrite or delete this feed.
      const uid = currentUid();
      if (!uid) return null;
      const claim = await rtdb(`feedOwners/${token}`, 'PUT', uid);
      if (!claim || !claim.ok) return null;
      const res = await rtdb(`${userPath}/feedToken`, 'PUT', token);
      if (!res || !res.ok) return null;
      writeCachedToken(token);
    }
    // The URL is shown only for a feed that is really there (Codex fix-review 12-16 auth #4).
    if (!(await publishDesktopFeed())) return null;
    return getDesktopFeedUrl();
  } catch {
    return null;
  }
}

/**
 * Turn the feed off: DELETE the account's token first (from then on the rules refuse
 * any publish, a racing one included), then the feed (the claim still authorizes the
 * DELETE), then the claim. Every DELETE is idempotent, and the local token stays
 * until all three landed, so a retry walks the same path (Codex fix-review 12-16
 * auth #4: releasing the claim before the token locked the owner out).
 * Also called on account deletion: the feed is public-by-token, so it must not outlive the account.
 * A device that never enabled the feed has no cached token: ask the server for it.
 * Returns false when a DELETE did not land (offline / server error): the local
 * token is kept so the feed still reads ON — clearing it first left the feed
 * public and let the next launch re-publish it.
 */
export async function disableDesktopFeed(): Promise<boolean> {
  try {
    const userPath = getUserPath();
    const token = readCachedToken() ?? (userPath ? await refreshTokenFromServer() : null);
    if (token === undefined) return false;
    if (userPath) {
      if (!(await rtdb(`${userPath}/feedToken`, 'DELETE'))?.ok) return false;
      if (token && !(await rtdb(`feeds/${token}`, 'DELETE'))?.ok) return false;
      if (token && !(await rtdb(`feedOwners/${token}`, 'DELETE'))?.ok) return false;
    }
    writeCachedToken(null);
    return true;
  } catch {
    return false;
  }
}

function readPendingRevoke(): string | null {
  try {
    const uid = currentUid();
    if (!uid) return null;
    const raw = JSON.parse(localStorage.getItem(REVOKE_KEY) ?? 'null') as { uid?: unknown; token?: unknown } | null;
    return raw && raw.uid === uid && typeof raw.token === 'string' && TOKEN_RE.test(raw.token) ? raw.token : null;
  } catch {
    return null;
  }
}

function writePendingRevoke(token: string | null): void {
  try {
    const uid = currentUid();
    if (token && uid) localStorage.setItem(REVOKE_KEY, JSON.stringify({ uid, token }));
    else localStorage.removeItem(REVOKE_KEY);
  } catch {
    // storage unavailable
  }
}

/**
 * Revoke the metabolic opt-in in ONE atomic multi-path update (root PATCH): the
 * consent and the public block go together, so there is never a window where the
 * consent is gone but the weight log is still public (or the other way round). From
 * then on the rules refuse any feed write that carries a metabolic block, a racing
 * publish started while ON included. On failure the OFF is remembered and retried on
 * the next publish / launch. Returns whether it landed.
 */
async function revokeMetabolic(userPath: string, token: string): Promise<boolean> {
  writePendingRevoke(token);
  try {
    const res = await rtdb('', 'PATCH', { [`${userPath}/feedMetabolic`]: null, [`feeds/${token}/metabolic`]: null });
    if (!res || !res.ok) return false;
  } catch {
    return false;
  }
  writePendingRevoke(null);
  return true;
}

/**
 * Turn the metabolic block on/off: stored at users/<uid>/feedMetabolic (every device
 * reads it before publishing). ON: write the consent, then publish the block. OFF:
 * one atomic revoke of consent + public block (revokeMetabolic). Returns false when
 * it did not land; a failed OFF stays OFF on this device and is retried.
 */
export async function setFeedMetabolic(on: boolean): Promise<boolean> {
  try {
    const userPath = getUserPath();
    const token = readCachedToken();
    if (!userPath || !token) return false;
    if (!on) {
      writeMetabolicCache(false);
      return await revokeMetabolic(userPath, token);
    }
    const res = await rtdb(`${userPath}/feedMetabolic`, 'PUT', true);
    if (!res || !res.ok) return false;
    writePendingRevoke(null);
    writeMetabolicCache(true);
    return await publishDesktopFeed();
  } catch {
    return false;
  }
}

/**
 * Server value of the opt-in, refreshed into the cache. A failed read counts as OFF:
 * a cached ON must never re-publish the weight log after OFF on another device.
 */
async function refreshMetabolicFromServer(userPath: string): Promise<boolean> {
  try {
    const res = await rtdb(`${userPath}/feedMetabolic`, 'GET');
    if (!res || !res.ok) return false;
    const on = (await res.json()) === true;
    writeMetabolicCache(on);
    return on;
  } catch {
    return false;
  }
}

// ── Build ────────────────────────────────────────────────────────────────

function capitalize(s: string): string {
  return s.length > 0 ? s[0]!.toUpperCase() + s.slice(1) : s;
}

/** Canonical EN Big-11 groups ("Chest") an exercise primarily trains. */
function enGroupsFor(engineName: string): string[] {
  const map = BIG11_RO_TO_EN_MAP as Readonly<Record<string, string>>;
  return (groupForExerciseBig11(engineName) as string[]).map((g) => capitalize(map[g] ?? g));
}

function planTitle(plan: PlannedWorkoutOutput): string {
  const raw = plan.workoutTitle;
  if (raw && raw !== ENGINE_WORKOUT_TITLE_FALLBACK) return raw;
  return resolveSessionTitle(plan.sessionType);
}

function coachLines(plan: PlannedWorkoutOutput, lang: string): string[] {
  const lines: string[] = [];
  try {
    const allocation = getPlanAllocationByGroup(plan.exercises);
    const why = composeCoachInsight(plan.coachAdaptations, {
      allocation,
      calibrationImmature: getCalibrationMaturity() !== null,
    });
    if (why) lines.push(why);
    const cutGroups = new Set(
      (plan.coachAdaptations ?? [])
        .filter((a) => a?.kind === 'recovery-cut' && typeof a.group === 'string')
        .map((a) => a.group as string),
    );
    const lagging = getLaggingSignal(allocation, cutGroups);
    if (lagging) lines.push(lagging);
  } catch {
    // keep whatever was composed
  }
  // dp.js progression notes are Romanian-only engine prose → voiced only when the
  // app language is Romanian (title/coach must be in `lang`).
  if (lang === 'ro') {
    for (const ex of exercisesUnderLoad(plan.exercises ?? [], plan.intensityMod ?? 'normal', plan)) {
      const note = ex.recReason?.note;
      if (ex.engineName && typeof note === 'string' && note.trim() !== '') lines.push(`${ex.engineName}: ${note.trim()}`);
    }
  }
  return lines.slice(0, COACH_LINES_MAX);
}

function buildToday(plan: PlannedWorkoutOutput | null, history: readonly LastSessionSummary[], todayIso: string, lang: string): NonNullable<DesktopFeed['today']> {
  const today: NonNullable<DesktopFeed['today']> = {
    date: todayIso,
    planned: plan !== null,
    done: history.some((s) => typeof s.ts === 'number' && localKey(s.ts) === todayIso),
  };
  try {
    const st = useSettingsStore.getState();
    if (st.notificationsEnabled && /^\d{2}:\d{2}$/.test(st.notificationTime)) today.remindAt = st.notificationTime;
  } catch {
    // no reminder time → widget falls back to its default
  }
  if (!plan) return today;
  today.title = planTitle(plan);
  if (Number.isFinite(plan.estimatedDuration) && plan.estimatedDuration > 0) today.estMin = Math.round(plan.estimatedDuration);
  const groups: string[] = [];
  const exercises: DesktopFeedExercise[] = [];
  for (const ex of plan.exercises ?? []) {
    if (!ex.engineName) continue; // no canonical name → never leak the RO display name
    for (const g of enGroupsFor(ex.engineName)) if (!groups.includes(g)) groups.push(g);
    const row: DesktopFeedExercise = { name: ex.engineName };
    if (ex.sets > 0) row.sets = ex.sets;
    if (ex.targetSec && ex.targetSec > 0) row.reps = `${ex.targetSec}s`;
    else if (ex.repsBand) row.reps = ex.repsBand;
    else if (ex.targetReps > 0) row.reps = String(ex.targetReps);
    // Bodyweight rows carry ADDED weight only — omit kg rather than print "0 kg".
    if (!ex.isBodyweight && ex.targetKg > 0) row.kg = ex.targetKg;
    exercises.push(row);
  }
  if (groups.length > 0) today.groups = groups;
  if (exercises.length > 0) today.exercises = exercises;
  const coach = coachLines(plan, lang);
  if (coach.length > 0) today.coach = coach;
  return today;
}

function buildLast(session: LastSessionSummary | undefined): DesktopFeed['last'] {
  if (!session || typeof session.ts !== 'number') return undefined;
  const last: NonNullable<DesktopFeed['last']> = { id: String(session.ts), date: localKey(session.ts) };
  try {
    const title = sessionDisplayTitle(session);
    if (title) last.title = title;
  } catch {
    // untitled
  }
  if (typeof session.durationMin === 'number') last.durationMin = Math.round(session.durationMin);
  if (typeof session.sets === 'number') last.sets = session.sets;
  if (typeof session.volumeKg === 'number') last.volumeKg = Math.round(session.volumeKg);
  // PRs = the isPR flags detectPR stamped at finish (enrichExercisesWithPR) —
  // the best PR set per exercise.
  const prs: DesktopFeedPR[] = [];
  for (const ex of session.exercises ?? []) {
    const name = ex.engineName;
    if (!name) continue;
    let best: DesktopFeedPR | null = null;
    for (const s of ex.sets ?? []) {
      if (!s.isPR) continue;
      if (!best || s.kg > best.kg || (s.kg === best.kg && s.reps > best.reps)) {
        best = { name, kg: s.kg, reps: s.reps, kind: s.prType ?? 'weight' };
      }
    }
    if (best) prs.push(best);
  }
  last.prs = prs;
  return last;
}

/**
 * Snapshot of what Andura already computed for today. Async because the plan +
 * nutrition target come from async engine wrappers. Never throws; every block
 * is optional.
 */
export async function buildDesktopFeed(now: number = Date.now(), metabolic: boolean = isFeedMetabolicOn()): Promise<DesktopFeed> {
  const feed: DesktopFeed = { v: 1, ts: now };
  let lang = 'en';
  try {
    lang = getCurrentLocale();
    feed.lang = lang;
  } catch {
    // unknown language
  }
  const todayIso = localKey(now);
  let history: readonly LastSessionSummary[] = [];
  try {
    history = useWorkoutStore.getState().sessionsHistory ?? [];
  } catch {
    history = [];
  }

  let plan: PlannedWorkoutOutput | null = null;
  try {
    plan = await getTodayWorkout(currentSessionPlanOptions());
  } catch {
    plan = null;
  }
  try {
    feed.today = buildToday(plan, history, todayIso, lang);
  } catch {
    // no today block
  }

  try {
    const lastSession = useWorkoutStore.getState().lastSession ?? history[history.length - 1];
    const last = buildLast(lastSession ?? undefined);
    if (last) feed.last = last;
  } catch {
    // no last block
  }

  try {
    const weekStart = weekStartIso(new Date(now));
    const done = history.filter((s) => typeof s.ts === 'number' && localKey(s.ts) >= weekStart && s.ts <= now).length;
    const planned = readPlannedSessionsPerWeek();
    feed.week = planned != null ? { done, planned } : { done };
  } catch {
    // no week block
  }

  try {
    const nutrition: NonNullable<DesktopFeed['nutrition']> = {};
    const target = await getNutritionTargetsToday(readBayesianNutritionContext());
    if (Number.isFinite(target.kcalTarget)) {
      // Same stable hero number the Progres TDEEStrip shows (guarded engine target).
      nutrition.kcal = Math.round(guardDisplayTarget(target.kcalTarget, target.kcalTarget, readUserMaintenanceTDEE()).kcal);
    }
    if (Number.isFinite(target.proteinTargetG)) nutrition.protein = Math.round(target.proteinTargetG);
    const entry = useNutritionStore.getState().getDaily(todayIso);
    if (entry?.kcal != null) nutrition.loggedKcal = entry.kcal;
    if (entry?.protein != null) nutrition.loggedProtein = entry.protein;
    if (Object.keys(nutrition).length > 0) feed.nutrition = nutrition;
  } catch {
    // no nutrition block
  }

  try {
    const recovery: NonNullable<DesktopFeed['recovery']> = {};
    const score = getUserReadinessScore();
    if (typeof score === 'number' && Number.isFinite(score)) recovery.score = Math.max(0, Math.min(100, Math.round(score)));
    if (plan) recovery.deload = plan.deloadKind != null;
    if (Object.keys(recovery).length > 0) feed.recovery = recovery;
  } catch {
    // no recovery block
  }

  // Health data: only with its own opt-in (D178); the engine loads lazily (main chunk budget).
  if (metabolic) {
    try {
      const { buildMetabolicBlock } = await import('./desktopFeedMetabolic');
      feed.metabolic = buildMetabolicBlock(now);
    } catch {
      // no metabolic block
    }
  }

  return feed;
}

// ── Publish + triggers ───────────────────────────────────────────────────

/**
 * Fire-and-forget authenticated PUT of the snapshot to feeds/<token>.json.
 * No-op (false) when anonymous or the feed is off. Never throws.
 */
export async function publishDesktopFeed(): Promise<boolean> {
  try {
    if (!getUserPath()) return false;
    const token = readCachedToken();
    if (!token) return false;
    const userPath = getUserPath() as string;
    // An OFF that did not land is retried first; until it lands, no metabolic block.
    const pending = readPendingRevoke();
    if (pending) await revokeMetabolic(userPath, token);
    // Read the opt-in from the account every time: OFF on another device must stop
    // this one from publishing the weight log.
    const metabolic = pending ? false : await refreshMetabolicFromServer(userPath);
    const feed = await buildDesktopFeed(Date.now(), metabolic);
    const res = await rtdb(`feeds/${token}`, 'PUT', feed);
    return !!res && res.ok;
  } catch {
    return false;
  }
}

/**
 * App-launch trigger (after the post-auth sync): at most once per hour, refresh
 * the token from the account (enabled/disabled on another device) then publish.
 */
export async function publishDesktopFeedOnLaunch(now: number = Date.now()): Promise<void> {
  try {
    if (!getUserPath()) return;
    const lastRun = Number(localStorage.getItem(LAUNCH_TS_KEY) ?? 0);
    if (Number.isFinite(lastRun) && now - lastRun < FEED_LAUNCH_THROTTLE_MS) return;
    localStorage.setItem(LAUNCH_TS_KEY, String(now));
    const token = await refreshTokenFromServer();
    if (token) await publishDesktopFeed();
  } catch {
    // best-effort
  }
}

let _nutritionTimer: ReturnType<typeof setTimeout> | null = null;

/** Nutrition/weight-log trigger: debounced so a kcal + protein edit publishes once. */
export function scheduleDesktopFeedPublish(): void {
  if (!readCachedToken()) return;
  if (_nutritionTimer !== null) clearTimeout(_nutritionTimer);
  _nutritionTimer = setTimeout(() => {
    _nutritionTimer = null;
    void publishDesktopFeed();
  }, FEED_NUTRITION_DEBOUNCE_MS);
}
