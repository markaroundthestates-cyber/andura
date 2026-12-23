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
