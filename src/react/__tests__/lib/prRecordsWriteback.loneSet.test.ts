// founder 2026-12-15: "andura trebuia sa isi dea seama din istoricul lui dan ca ceva nu e in
// regula si sa trateze asta ca un typo... pana nu are dovezi clare". Dan's 27 x 13 under DB
// Hammer Curl (18 x 10 everywhere else) stood as his record; it is not one until repeated.
import { describe, it, expect, beforeEach } from 'vitest';
import { refreshPRRecordsFromLogs } from '../../lib/prRecordsWriteback';
import type { PRRecordEntry } from '../../lib/prRecordsWriteback';
import { DB } from '../../../db.js';
import type { LogEntry } from '../../stores/workoutStore';

const EX = 'DB Hammer Curl Standing';
const DAY = 86_400_000;
function log(w: number, reps: number, day: number, n = 0): LogEntry {
  const ts = day * DAY + n * 60_000;
  return { date: '2026-12-01', ex: EX, w, kg: w, set: 1, sets: 1, reps: String(reps), ts, session: day * DAY } as LogEntry;
}
const history = (): LogEntry[] => [log(18, 10, 20_420), log(18, 10, 20_420, 1), log(18, 10, 20_424), log(18, 10, 20_424, 1), log(27, 13, 20_424, 2)];
const record = () => DB.get<PRRecordEntry[]>('pr-records')!.find((r) => r.ex === EX)!;

beforeEach(() => {
  localStorage.clear();
  DB.set('pr-records', []);
  DB.set('logs', []);
});

describe('pr-records — a lone set is not a record until repeated', () => {
  it('the lone 27 x 13 is skipped; the record is the 18 x 10 he really does', () => {
    DB.set('logs', history());
    refreshPRRecordsFromLogs();
    expect([record().kg, record().reps]).toEqual([18, 10]);
  });

  it('an existing record that IS the lone set is dropped on the next refresh', () => {
    const lone = history()[4]!;
    DB.set('pr-records', [{ ex: EX, kg: 27, reps: 13, date: lone.date, ts: lone.ts, score: 351 }]);
    DB.set('logs', history());
    refreshPRRecordsFromLogs();
    expect(record().kg).toBe(18);
  });

  it('repeated -> it is his record', () => {
    DB.set('logs', [...history(), log(27, 12, 20_428)]);
    refreshPRRecordsFromLogs();
    expect([record().kg, record().reps]).toEqual([27, 13]);
  });

  it('flag OFF -> unchanged (the lone set is the record)', () => {
    localStorage.setItem('_devFlags', JSON.stringify({ dp_lone_set_unconfirmed_v1: false }));
    DB.set('logs', history());
    refreshPRRecordsFromLogs();
    expect(record().kg).toBe(27);
  });
});
