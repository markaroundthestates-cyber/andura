// Audit 12-20 engine-6 — deleting a session rebuilt pr-records from the logs window
// alone, so every all-time record older than the last 5000 sets vanished with it.
import { describe, it, expect, beforeEach } from 'vitest';
import { purgeDeletedSessionLogs } from '../../stores/workoutStore.logic';
import type { LogEntry, LastSessionSummary } from '../../stores/workoutStore';
import type { PRRecordEntry } from '../../lib/prRecordsWriteback';
import { DB } from '../../../db.js';

const log = (ex: string, w: number, ts: number): LogEntry =>
  ({ date: '2026-06-01', ex, w, kg: w, set: 1, sets: 1, reps: '5', ts, session: ts }) as LogEntry;
const pr = (ex: string, kg: number, ts: number): PRRecordEntry => ({ ex, kg, reps: 5, date: '2026-06-01', ts, score: kg * 5 });
const summary = (ts: number): LastSessionSummary =>
  ({ ts, exercises: [{ sets: [{ kg: 1, reps: 5, timestamp: ts }] }] }) as unknown as LastSessionSummary;
const kgOf = (ex: string) => DB.get<PRRecordEntry[]>('pr-records')!.find((r) => r.ex === ex)?.kg;

beforeEach(() => {
  localStorage.clear();
  // Squat 120 and Dips 40 were set before the window; the window starts at ts 5000.
  DB.set('pr-records', [pr('Squat', 120, 1_000), pr('Dips', 40, 2_000), pr('Bench', 90, 9_000)]);
  DB.set('logs', [log('Bench', 90, 9_000), log('Bench', 80, 6_000), log('Squat', 100, 5_000)]);
});

describe('deleting a session keeps the records older than the logs window', () => {
  it('only the deleted session loses its record', () => {
    purgeDeletedSessionLogs(summary(9_000), 9_000);
    expect(kgOf('Bench')).toBe(80);
    expect(kgOf('Squat')).toBe(120);
    expect(kgOf('Dips')).toBe(40);
  });

  it('deleting the old session that set a record still removes it', () => {
    purgeDeletedSessionLogs(summary(1_000), 1_000);
    expect(kgOf('Squat')).toBe(100);
    expect(kgOf('Dips')).toBe(40);
  });
});
