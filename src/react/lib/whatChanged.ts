// ══ WHAT CHANGED — today's plan against his last session of the same kind (what_changed_v1) ══
// Read on the workout preview, before he starts: only the differences that matter, each with
// the engine's own reason. A change whose reason is not known is told without one, and small
// steps, order and one set more or less are not told at all. Reads only; the plan is untouched.

import { canonicalLoggedName, loggedExerciseNames } from '../../engine/dp/logIdentity.js';
import { isAssisted } from '../../engine/dp/assistedLift.js';
import { noteKgStale } from '../../engine/dp/ladderReconcile.js';
import { isHeldForPain } from '../../engine/dp/painMemory.js';
import { getExerciseMetadata } from '../../engine/exerciseLibrary.js';
import { readProposals } from '../../engine/liftProposalStorage.js';
import { isEquipmentMissingExercise } from '../../engine/schedule/scheduleAdapter.js';
import { movementKey } from '../../engine/sessionBuilder.js';
import { getCurrentLocale, t } from '../../i18n/index.js';
import { isEnabled } from '../../util/featureFlags.js';
import { useWorkoutStore } from '../stores/workoutStore';
import { pickedMinutes } from './pickedTime';
import type { LastSessionSummary } from '../stores/workoutStore';
import type { PlannedExercise, PlannedWorkoutOutput } from './engineWrappers.types';
import { isPerHandLoad, savedLiftName, toExerciseDisplay } from './exerciseDisplay';
import { sessionGroupType } from './sessionTitle';
import type { WhyLoad } from './whyReason';

const DAY_MS = 86_400_000;
const MAX_LINES = 5;
/** A session that ran past midnight belongs to the evening it started (secondSession.js). */
const DAY_STARTS_MS = 4 * 3_600_000;
/** Under this share of today's sets, that session was cut short. */
const CUT_SHORT = 0.5;
/** Done this recently, a lift or a session of this length is part of his rotation, not a change. */
const ROTATION_DAYS = 21;
const MIN_KG = 1;
const MIN_SHARE = 0.02;
const MIN_SHARE_NO_REASON = 0.05;
const LENGTH_SHARE = 0.25;
const LENGTH_SETS = 4;

export interface ChangeLine {
  text: string;
  /** The engine's reason; null when it is not known. */
  why: string | null;
}

export interface WhatChanged {
  /** When the session compared with was done; null when a load told here was last done on another day. */
  since: number | null;
  lines: ChangeLine[];
}

export interface WhatChangedInput {
  /** Today's list with the kg the session will ask for. */
  exercises: ReadonlyArray<PlannedExercise>;
  sessions: ReadonlyArray<LastSessionSummary>;
  nowMs: number;
  /** What scales today's weights (sessionLoad), if anything does. */
  load: WhyLoad | null;
  deloadKind?: PlannedWorkoutOutput['deloadKind'];
  estimatedMin: number;
  timeBudgetMin: number | null;
  swaps: ReadonlyArray<{ from: string; to: string }>;
  isExcluded: (name: string) => boolean;
  isPainful: (name: string) => boolean;
  /** Logged at any time, also in rows older than the sessions list. */
  everDone: (name: string) => boolean;
}

/** The names a finished session saved, by lift: what he saw then. */
const savedNames = (s: LastSessionSummary): Map<string, string> =>
  new Map((s.exercises ?? []).map((e) => [liftOf(e.engineName ?? e.exerciseName), e.engineName ?? e.exerciseName]));

/** One lift whatever name it was saved under (an alias, a Romanian name). */
function liftOf(name: string): string {
  const known = canonicalLoggedName(name);
  return known === name ? canonicalLoggedName(savedLiftName(name)) : known;
}

type SavedSets = NonNullable<LastSessionSummary['exercises']>[number]['sets'];

function liftsOf(s: LastSessionSummary): Map<string, SavedSets> {
  const out = new Map<string, SavedSets>();
  for (const e of s.exercises ?? []) {
    const lift = liftOf(e.engineName ?? e.exerciseName);
    if (e.sets.length > 0) out.set(lift, [...(out.get(lift) ?? []), ...e.sets]);
  }
  return out;
}

const countSets = (lifts: Map<string, SavedSets>): number => [...lifts.values()].reduce((n, sets) => n + sets.length, 0);
const kindOf = (lifts: Map<string, ReadonlyArray<unknown>>): string | null =>
  sessionGroupType({ exercises: [...lifts].map(([engineName, sets]) => ({ engineName, sets })) });
const dayOf = (ts: number): string => new Date(ts - DAY_STARTS_MS).toDateString();

/** The working load of a finished lift: its top set, on an assisted one the help he ended on. */
function workedKg(lift: string, sets: SavedSets): number | null {
  const work = sets.filter((s) => !s.calibration && (s.reps > 0 || (s.durationSec ?? 0) > 0));
  if (work.length === 0) return null;
  return isAssisted(lift) ? work[work.length - 1]!.kg : Math.max(...work.map((s) => s.kg));
}

/**
 * Why the load moved, from the decision the engine wrote on the lift, and only when that
 * decision moves it the way it moved. The note is matched, never printed.
 */
function loadWhy(ex: PlannedExercise, harder: boolean): string | null {
  const { status, note = '', liftBack } = ex.recReason ?? {};
  let key: string | null = null;
  if (harder) {
    if (status === 'RETURN DELOAD') key = liftBack ? 'liftRamp' : 'ramp';
    else if (status === 'CATCH UP') key = 'reserve';
    // Without a kg in the note the step was in reps: another rule moved the weight.
    else if (status === 'INCREASE' && /\d kg/.test(note)) {
      key = noteKgStale(note, ex.targetKg) ? 'reserve'
        : /^Ai atins varful de reps|· revenim la \d+ reps/.test(note) ? 'allReps'
        : /^Usor data trecuta|^Faza de forta · usor/.test(note) ? 'easy' : 'reserve';
    }
  } else if (status === 'RETURN DELOAD') key = liftBack ? 'liftBack' : 'back';
  else if (status === 'EASE BACK') key = 'hard';
  else if (status === 'SCALE BACK') key = 'missedReps';
  // dp.js renames an ease that stops at a load he has already done.
  else if (status === 'ON TARGET' && /^Ramanem la .* nivelul pe care l-ai demonstrat deja\.$/.test(note)) key = 'hard';
  return key && t(`workout.preview.changed.why.${key}`);
}

/** Two lifts by name; the setup line tells apart two that share one. Null when nothing does. */
function namesOf(to: PlannedExercise, from: string): { to: string; from: string } | null {
  const old = toExerciseDisplay(from);
  if (old.name !== to.name) return { to: to.name, from: old.name };
  return old.sub && to.sub && old.sub !== to.sub ? { to: `${to.name} (${to.sub})`, from: `${old.name} (${old.sub})` } : null;
}

/** The differences worth telling, most important first; null when there is nothing to tell. PURE. */
export function whatChanged(input: WhatChangedInput): WhatChanged | null {
  const { exercises, nowMs, load, deloadKind } = input;
  const today = new Map(exercises.filter((e) => e.sets > 0).map((e) => [liftOf(e.engineName ?? e.name), e]));
  const todaySets = [...today.values()].reduce((n, e) => n + e.sets, 0);
  const kind = kindOf(new Map([...today].map(([lift, e]) => [lift, Array(e.sets).fill(0)])));
  const past = input.sessions.filter((s) => s.ts <= nowMs).sort((a, b) => b.ts - a.ts);
  // Trained already today: the plan is the rest of the day, not a session of its own.
  if (kind === null || past.some((s) => dayOf(s.ts) === dayOf(nowMs))) return null;

  const done: Array<{ s: LastSessionSummary; lifts: Map<string, SavedSets> }> = [];
  const base = past.map((s) => ({ s, lifts: liftsOf(s) })).find((p, i) => {
    done.push(p);
    const secondOfDay = past.slice(i + 1).some((o) => dayOf(o.ts) === dayOf(p.s.ts));
    return !secondOfDay && kindOf(p.lifts) === kind && countSets(p.lifts) >= todaySets * CUT_SHORT;
  });
  if (!base) return null;
  const text = (key: string, vars: Record<string, string | number> = {}): string => t(`workout.preview.changed.${key}`, vars);
  const why = (key: string, vars: Record<string, string | number> = {}): string => text(`why.${key}`, vars);

  // ── Loads, each against the last time he did that lift ──
  const loads: Array<ChangeLine & { share: number; dir: number; returning: boolean; assisted: boolean; afterDeload: boolean; otherDay: boolean }> = [];
  for (const [lift, ex] of today) {
    // A bodyweight lift is saved with the body in its kg: the added weight is not known back.
    if (!base.lifts.has(lift) || ex.isBodyweight) continue;
    const last = done.find((p) => p.lifts.has(lift))!;
    const was = workedKg(lift, last.lifts.get(lift)!);
    const assisted = isAssisted(lift);
    const now = ex.targetKg;
    if (was === null || !(was > 0) || !(now > 0) || Math.abs(now - was) < MIN_KG) continue;
    const dir = Math.sign(now - was) * (assisted ? -1 : 1);
    const reason = loadWhy(ex, dir > 0);
    const share = Math.abs(now - was) / was;
    const vars = { name: ex.name, now, was };
    loads.push({
      text: assisted ? text(dir > 0 ? 'lessHelp' : 'moreHelp', vars) : text(isPerHandLoad(lift) ? 'loadPerHand' : 'load', vars),
      why: reason,
      share: share >= (reason ? MIN_SHARE : MIN_SHARE_NO_REASON) ? share : 0,
      dir,
      returning: ex.recReason?.status === 'RETURN DELOAD',
      assisted,
      afterDeload: last.s.deload === true,
      otherDay: last.s !== base.s,
    });
  }
  const count = (dir: number): number => loads.filter((l) => l.dir === dir && !l.assisted).length;
  const moved = (dir: number): boolean => count(dir) > 0;
  /** What most weights do today; nothing when as many go the other way. */
  const allLoads = (dir: number, reason: string): ChangeLine[] => (count(dir) > count(-dir)
    ? [{ text: text(`${moved(-dir) ? 'mostly' : 'all'}${dir > 0 ? 'Heavier' : 'Lighter'}`), why: reason }] : []);
  const setsThen = countSets(base.lifts);
  const sizeStep = (sets: number): number => (Math.abs(todaySets - sets) >= Math.max(LENGTH_SETS, sets * LENGTH_SHARE) ? Math.sign(todaySets - sets) : 0);
  // Two leg days a week can have their own lengths: only one unlike all of them is told.
  const usual = past.filter((s) => s.deload !== true && nowMs - s.ts <= ROTATION_DAYS * DAY_MS).map(liftsOf)
    .some((l) => kindOf(l) === kind && sizeStep(countSets(l)) === 0);
  const longer = usual ? 0 : sizeStep(setsThen);

  // ── One line for what moves every weight today ──
  const wasDeload = base.s.deload === true;
  const back = load === null && loads.some((l) => l.returning && l.dir < 0 && !l.assisted);
  const ramp = load === null && !back && loads.some((l) => l.returning && l.dir > 0 && !l.assisted);
  const lines: ChangeLine[] = [];
  if (load === 'deload') {
    if (!wasDeload && (moved(-1) || longer < 0)) lines.push({ text: text('lighterWeek'), why: deloadKind ? why(deloadKind) : null });
  } else if (load === 'harder') {
    lines.push(...allLoads(1, why('harder')));
  } else if (load !== null) {
    lines.push(...allLoads(-1, why(load)));
  } else if (back) {
    lines.push(...allLoads(-1, why('back')));
  } else if (ramp) {
    lines.push(...allLoads(1, why('ramp')));
  } else if (wasDeload && loads.some((l) => l.afterDeload && l.dir > 0 && !l.assisted)) {
    lines.push(...allLoads(1, why('afterLighterWeek')));
  }

  // ── Another lift in the place of one from last time ──
  const muscle = (lift: string): string => getExerciseMetadata(lift).muscle_target_primary;
  const move = (lift: string): string => movementKey(lift, getExerciseMetadata(lift));
  const gone = new Set([...base.lifts.keys()].filter((l) => !today.has(l)));
  const saved = savedNames(base.s);
  const swapped: ChangeLine[] = [];
  const unexplained: ChangeLine[] = [];
  const fresh: ChangeLine[] = [];
  const recent = (lift: string): boolean => past.some((s) => nowMs - s.ts <= ROTATION_DAYS * DAY_MS && liftsOf(s).has(lift));
  for (const [lift, ex] of today) {
    if (base.lifts.has(lift)) continue;
    const same = [...gone].filter((g) => muscle(g) === muscle(lift));
    const reasonFor = (from: string): string | null => {
      const { name } = toExerciseDisplay(saved.get(from) ?? from);
      if (input.swaps.some((s) => liftOf(s.to) === lift && liftOf(s.from) === from)) return why('accepted');
      if (ex.swapReason === `${name} ocupat`) return why('busy', { name }); // recomposeWithBusyTypes
      if (ex.swapReason === t('workout.preview.tooHeavyAtBottom', { original: name })) return `${ex.swapReason}.`;
      if (input.isExcluded(from)) return why('excluded', { name });
      return input.isPainful(from) ? why('painful', { name }) : null;
    };
    const known = same.find((g) => reasonFor(g) !== null);
    const from = known ?? same.find((g) => move(g) === move(lift)) ?? (same.length === 1 ? same[0] : undefined);
    const names = from && namesOf(ex, saved.get(from) ?? from);
    if (from && names && (known || !recent(lift))) {
      gone.delete(from);
      (known ? swapped : unexplained).push({ text: text('swapped', names), why: reasonFor(from) });
    } else if (!input.everDone(lift) && !past.some((s) => liftsOf(s).has(lift))) {
      fresh.push({ text: text('new', { name: ex.name }), why: null });
    }
  }
  lines.push(...swapped, ...unexplained, ...fresh);

  // ── A clearly shorter or longer session; a lighter week or a return already say it ──
  if (longer !== 0 && load !== 'deload' && !wasDeload && !back) {
    const { timeBudgetMin: min, estimatedMin } = input;
    // The minutes he picked are the reason only when the plan fills them (budgetHonest).
    const byTime = longer < 0 && min !== null && estimatedMin >= min - 5;
    lines.push({ text: text(longer < 0 ? 'shorter' : 'longer', { now: todaySets, was: setsThen }), why: byTime ? why('time', { min }) : null });
  }

  const each = load !== null || back ? [] : loads
    .filter((l) => l.share > 0 && !l.afterDeload && !(ramp && l.returning && !l.assisted))
    .sort((a, b) => Number(b.why !== null) - Number(a.why !== null) || b.share - a.share)
    .slice(0, Math.max(0, MAX_LINES - lines.length));
  lines.push(...each.map((l) => ({ text: l.text, why: l.why })));
  return lines.length > 0 ? { since: each.some((l) => l.otherDay) ? null : base.s.ts, lines: lines.slice(0, MAX_LINES) } : null;
}

/** "Fata de antrenamentul din 12 decembrie." */
export function changedSince(ts: number): string {
  const date = new Date(ts).toLocaleDateString(getCurrentLocale() === 'en' ? 'en-US' : 'ro-RO', { day: 'numeric', month: 'long' });
  return t('workout.preview.changed.since', { date });
}

/** whatChanged for the plan on the preview, read from the stores; null when there is nothing to show. */
export function readWhatChanged(
  workout: PlannedWorkoutOutput,
  exercises: ReadonlyArray<PlannedExercise>,
  day: { pain: boolean; userIntensity?: 'plus' | 'minus' | undefined },
  nowMs: number = Date.now(),
): WhatChanged | null {
  if (!isEnabled('what_changed_v1')) return null;
  try {
    const { sessionsHistory } = useWorkoutStore.getState();
    if (sessionsHistory.length === 0) return null;
    const logged = new Set((loggedExerciseNames() ?? []).map(liftOf));
    return whatChanged({
      exercises,
      sessions: sessionsHistory,
      nowMs,
      load: day.pain ? 'pain'
        : day.userIntensity ? (day.userIntensity === 'minus' ? 'easier' : 'harder')
        : workout.intensityMod === 'minus' ? 'deload' : null,
      deloadKind: workout.deloadKind ?? null,
      estimatedMin: workout.estimatedDuration,
      timeBudgetMin: pickedMinutes(),
      swaps: readProposals().swaps,
      isExcluded: isEquipmentMissingExercise,
      isPainful: isHeldForPain,
      everDone: (lift) => logged.has(lift),
    });
  } catch {
    return null; // never block the way to Start
  }
}
