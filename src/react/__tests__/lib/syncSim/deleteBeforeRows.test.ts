// Audit 12-20 sync-5: the session and its log rows travel in two requests, so a device can
// hold the session without the rows. Deleting it there must still delete the rows.
import { describe, it, expect, beforeEach } from 'vitest';
import { useWorkoutStore } from '../../../stores/workoutStore';
import { applyTombstoneFilter } from '../../../../util/tombstones.js';
import { DB } from '../../../../db.js';

const session = {
  title: 'S', meta: '', ts: 5000,
  exercises: [{ exerciseId: 'a', exerciseName: 'A', engineName: 'Leg Press', totalVolume: 1, peakOneRM: 1,
    sets: [{ kg: 80, reps: 8, rating: 'potrivit' as const, timestamp: 4000 }, { kg: 80, reps: 8, rating: 'potrivit' as const, timestamp: 4500 }] }],
};

describe('deleting a session whose log rows have not arrived', () => {
  beforeEach(() => { localStorage.clear(); useWorkoutStore.setState({ sessionsHistory: [session], deletedSessionTs: [] }); });
  for (const [name, own] of [['no log at all', []], ['a log without this session', [{ ts: 1, ex: 'Leg Press', w: 50 }]]] as const) {
    it(`${name}: the rows pulled later stay out`, () => {
      DB.set('logs', own);
      useWorkoutStore.getState().deleteSession(5000);
      expect(applyTombstoneFilter([{ ts: 4000 }, { ts: 4500 }, { ts: 1 }])).toEqual([{ ts: 1 }]);
    });
  }
});
