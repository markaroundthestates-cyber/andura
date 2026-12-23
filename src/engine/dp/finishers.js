// ══ FINISHERS — what he adds after his own sets (dp_finisher_sets_v1, founder 2026-12-23) ══
// A light set of 30 for the pump, a drop set, a superset partner or one light set of another lift
// is work he likes to add, not his working level: 52.5 x 30 after three sets of 105 came back as
// the last set of the next plan, and one row of 35 x 20 took Cable Row from 70 x 8 to 65 x 8.
// These rows stay in the log, in the records and in the week's volume; nothing is learned from
// them. A session that is light from its first set, a back-off after a full rest and a lighter
// opener are none of these, and light work repeated the next time counts.

import { isEnabled } from '../../util/featureFlags.js';
import { isAssisted } from './assistedNames.js';
import { allLoggedRows } from './logIdentity.js';

/** Under this share of the working load a set of many reps is for the pump. */
const LIGHT = 0.7;
export const PUMP_REPS = 20;
const PUMP_MORE = 1.7;
/** On a lift of its own day: fewer reps are enough, there is no working set beside it. */
const SIDE_REPS = 15;
const SIDE_MORE = 1.5;
/** The plan itself asks for this many reps where the pins of a machine are far apart. */
const ASKED_REPS = 15;
/** A drop takes off at least a tenth. */
const DROP = 0.9;
/** Seconds a rep takes at most and at least; a drop starts within REST_SEC. */
const REP_SEC = 3;
const FAST_REP_SEC = 1.5;
const REST_SEC = 20;
const GAP_MS = 21 * 86400000;
/** Older sessions are read by nothing this protects. */
const SESSIONS_MS = 90 * 86400000;

const repsOf = (/** @type {any} */ l) => parseInt(String(l.reps), 10) || 0;
const kgOf = (/** @type {any} */ l) => Number(l.w) || 0;

/** The top load of a session and the most reps done near it. @param {any[]} sets */
function working(sets) {
  const kg = Math.max(...sets.map(kgOf));
  return { kg, reps: Math.max(...sets.filter((l) => kgOf(l) >= kg * DROP).map(repsOf)) };
}

/**
 * The finishers among one session's sets of a lift, oldest first.
 * @param {any[]} sets @returns {any[]}
 */
function added(sets) {
  const top = working(sets);
  let last = sets.length - 1;
  while (kgOf(sets[last]) <= top.kg * LIGHT) last--;
  const out = sets.slice(last + 1).filter((l) => repsOf(l) >= PUMP_REPS && repsOf(l) >= PUMP_MORE * top.reps);
  for (let i = 1; i < sets.length; i++) {
    const gap = (Number(sets[i].ts) - Number(sets[i - 1].ts)) / 1000;
    if (kgOf(sets[i]) <= kgOf(sets[i - 1]) * DROP && gap >= FAST_REP_SEC * repsOf(sets[i])
      && gap < REP_SEC * repsOf(sets[i]) + REST_SEC) out.push(sets[i]);
  }
  // Entered afterwards ("I forgot a set") the times are guesses. Nothing was asked for those sets:
  // two or more in a row, each lighter than the one before, are a drop set as well.
  let from = sets.length;
  while (from > 0 && !(Number(sets[from - 1].rk) > 0) && from > 1 && kgOf(sets[from - 1]) <= kgOf(sets[from - 2]) * DROP) from--;
  if (sets.length - from >= 2 && Number(sets[from - 1].rk) > 0) out.push(...sets.slice(from));
  // A light set of many reps at the load and reps the plan asked for is its own work, not an extra.
  return out.filter((l) => !(Number(l.rr) >= ASKED_REPS && Number(l.rk) === kgOf(l)));
}

/** Was another lift done between every two of these sets? @param {any[]} sets @param {ReadonlyArray<any>} all */
const interleaved = (sets, all) => sets.every((l, i) => i === 0
  || all.some((o) => o.ex !== l.ex && Number(o.ts) > Number(sets[i - 1].ts) && Number(o.ts) < Number(l.ts)));

/**
 * A light set of this lift beside another one: far under what he did the session before, many
 * reps, not hard, one set or a superset. @param {any[]} sets @param {any[]} before the session before
 * @param {() => ReadonlyArray<any>} all @returns {boolean}
 */
function onTheSide(sets, before, all) {
  if (before.length < 2 || Number(sets[0].ts) - Number(before[before.length - 1].ts) >= GAP_MS) return false;
  const top = working(before);
  return sets.every((l) => kgOf(l) <= top.kg * LIGHT && repsOf(l) >= SIDE_REPS && repsOf(l) >= SIDE_MORE * top.reps
    && (Number(l.rpe) || 7) < 8.5) && (sets.length === 1 || interleaved(sets, all()));
}

const _memo = /** @type {WeakMap<object, any>} */ (new WeakMap());

/**
 * `rows` without the finishers. The same array when there are none.
 * @template T @param {T[]} rows any order, any lifts
 * @param {() => ReadonlyArray<any>} [all] every row of the log, to see a superset
 * @returns {T[]}
 */
export function withoutFinishers(rows, all = () => allLoggedRows() ?? rows) {
  if (!Array.isArray(rows) || !rows.length || !isEnabled('dp_finisher_sets_v1')) return rows;
  const hit = _memo.get(rows);
  if (hit && hit.n === rows.length) return hit.out;
  /** @type {Map<string, Map<unknown, any[]>>} */
  const lifts = new Map();
  for (const l of /** @type {any[]} */ (rows)) {
    if (!l || !l.ex || !(kgOf(l) > 0) || !(repsOf(l) > 0) || !(Number(l.ts) > 0) || l.baseline) continue;
    const lift = lifts.get(l.ex) ?? new Map();
    const key = l.session ?? new Date(Number(l.ts)).toDateString();
    lift.set(key, [...(lift.get(key) ?? []), l]);
    lifts.set(l.ex, lift);
  }
  const drop = new Set();
  for (const [ex, bySession] of lifts) {
    if (isAssisted(ex)) continue; // more kg is help there
    const sessions = [...bySession.values()].map((s) => s.sort((a, b) => a.ts - b.ts)).sort((a, b) => a[0].ts - b[0].ts);
    sessions.forEach((sets, i) => {
      const beside = sessions[i - 1] ?? sessions[1]; // the oldest one is read against the next
      const out = beside && onTheSide(sets, beside, all) ? sets : added(sets);
      for (const l of out) drop.add(l);
    });
  }
  const out = drop.size ? rows.filter((l) => !drop.has(l)) : rows;
  _memo.set(rows, { n: rows.length, out });
  return out;
}

/**
 * Finished sessions without the finishers, for the plan: they do not take a set from the next
 * workout nor make a lift a usual one.
 * @template {{ ts: number, exercises?: any[] }} S @param {S[]} sessions @param {number} now @returns {S[]}
 */
export function sessionsWithoutFinishers(sessions, now) {
  if (!isEnabled('dp_finisher_sets_v1')) return sessions;
  const recent = sessions.filter((s) => now - s.ts <= SESSIONS_MS);
  const rows = recent.flatMap((s) => (s.exercises ?? []).flatMap((/** @type {any} */ e) => (e?.sets ?? []).map((/** @type {any} */ set) => ({
    ex: e.engineName ?? e.exerciseName, w: set.kg, reps: set.reps, ts: set.timestamp, session: s.ts, rk: set.recKg, rr: set.recReps,
    rpe: set.rating === 'greu' ? 8.5 : 7, set,
  }))));
  // One light set of a lift he never does otherwise has no session before it to be read against.
  const own = new Set(recent.flatMap((s) => (s.exercises ?? []).filter((e) => e?.sets?.length > 1).map((e) => e.engineName ?? e.exerciseName)));
  const learnt = withoutFinishers(rows, () => rows);
  const kept = learnt.filter((l) => own.has(l.ex) || repsOf(l) < SIDE_REPS || l.rpe >= 8.5);
  if (kept.length === rows.length) return sessions;
  const keep = new Set(kept.map((r) => r.set));
  return sessions.map((s) => (now - s.ts <= SESSIONS_MS && s.exercises?.some((e) => e?.sets?.some((/** @type {any} */ x) => !keep.has(x)))
    ? { ...s, exercises: s.exercises.map((e) => ({ ...e, sets: (e?.sets ?? []).filter((/** @type {any} */ x) => keep.has(x)) })).filter((e) => e.sets.length > 0) }
    : s));
}
