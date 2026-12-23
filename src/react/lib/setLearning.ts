// ══ SET LEARNING — what the engine writes down the moment a set is rated ══════════
// DP.checkInSessionAdjust learns from every rated set at once (session bias, machine
// calibration, the outlier ledger), long before the session is saved. A set taken back or
// corrected takes its lesson back too. Entry by entry: whatever else landed in the same
// maps meanwhile (another device, another lift) stays.

import { DB } from '../../db.js';

export const SET_LEARNING_KEYS = ['session-bias', 'dp-cal-factors', 'dp-log-quarantine'] as const;

type Entries = Record<string, unknown>;
export type SetLearning = Record<string, Entries | null>;

export function readSetLearning(): SetLearning {
  return Object.fromEntries(SET_LEARNING_KEYS.map((k) => [k, DB.get<Entries>(k)]));
}

// The notes as this workout found them: a set moved to another lift is learned again from here.
const START_KEY = 'set-learning-base';
interface AtStart { sessionStart: number; notes: SetLearning }

export function noteStart(sessionStart: number, notes: SetLearning): void {
  DB.set(START_KEY, { sessionStart, notes } satisfies AtStart);
}

export function learningAtStart(sessionStart: number | null): SetLearning | null {
  const kept = DB.get<AtStart>(START_KEY);
  return kept?.sessionStart === sessionStart ? kept.notes : null;
}

// What the engine learned from the last rated set, while the app stays open.
let lesson: { ts: number | undefined; before: SetLearning } | null = null;

export function noteLesson(ts: number | undefined, before: SetLearning): void {
  lesson = { ts, before };
}

/** Ask the engine again about the set logged at `ts`: its first lesson is replaced. When
 *  that one is not known any more, the engine answers without learning a second time. */
export function relearn<T>(ts: number | undefined, ask: () => T): T {
  const now = readSetLearning();
  const known = ts !== undefined && lesson?.ts === ts ? lesson : null;
  if (known) moveSetLearning(now, known.before);
  const answer = ask();
  if (!known) moveSetLearning(readSetLearning(), now);
  return answer;
}

/** Every entry that differs between the two snapshots goes from `from` back to `to`. */
export function moveSetLearning(from: SetLearning, to: SetLearning): void {
  for (const k of SET_LEARNING_KEYS) {
    const a = from[k] ?? {};
    const b = to[k] ?? {};
    const moved = [...new Set([...Object.keys(a), ...Object.keys(b)])]
      .filter((e) => JSON.stringify(a[e]) !== JSON.stringify(b[e]));
    if (moved.length === 0) continue;
    const next: Entries = { ...(DB.get<Entries>(k) ?? {}) };
    for (const e of moved) {
      if (e in b) next[e] = b[e];
      else delete next[e];
    }
    // An emptied map is written, not removed: the account only learns of it from a write.
    DB.set(k, next);
  }
}
