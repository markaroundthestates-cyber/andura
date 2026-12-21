// Audit 2026-12-21: a calibration probe (100 x 1 to find the load) is no record. detectPR
// skipped it, the records list showed it (13 of the founder's 48: Machine Shoulder Press
// "100 kg x 1" while his best real set was 80 x 8).
import { it, expect, beforeEach } from 'vitest';
import { refreshPRRecordsFromLogs } from '../../lib/prRecordsWriteback';
import { DB } from '../../../db.js';
import type { LogEntry } from '../../stores/workoutStore';

const row = (w: number, reps: number, ts: number, calibration = false): LogEntry => ({
  date: '2026-11-09', ex: 'Machine Shoulder Press', w, kg: w, set: 1, sets: 1, reps: String(reps), ts, session: ts,
  ...(calibration ? { calibration: true } : {}),
} as LogEntry);

beforeEach(() => { localStorage.clear(); });

it('the record is the best real set, not the calibration probe', () => {
  DB.set('logs', [row(100, 1, 1000, true), row(80, 8, 2000), row(70, 6, 3000)]);
  const recs = refreshPRRecordsFromLogs();
  expect(recs.find((r) => r.ex === 'Machine Shoulder Press')).toMatchObject({ kg: 80, reps: 8 });
});

it('a stored record seeded from a calibration probe leaves on the next refresh', () => {
  DB.set('logs', [row(100, 1, 1000, true), row(80, 8, 2000)]);
  DB.set('pr-records', [{ ex: 'Machine Shoulder Press', kg: 100, reps: 1, date: '2026-11-09', ts: 1000, score: 100 }]);
  const recs = refreshPRRecordsFromLogs({ merge: true });
  expect(recs.find((r) => r.ex === 'Machine Shoulder Press')).toMatchObject({ kg: 80, reps: 8 });
});
