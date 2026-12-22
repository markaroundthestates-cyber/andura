// Audit R4: the help of an assisted lift stays out of the records, the tonnage, the opening
// weight of a swap and the "why" lines written for a load.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { buildSwappedExercise, computePlannedVolumeKg } from '../../lib/scheduleAdapterAggregate.compose';
import { refreshPRRecordsFromLogs } from '../../lib/prRecordsWriteback';
import { scaledTargetKg } from '../../lib/sessionLoad';
import { whyForExercise } from '../../lib/whyReason';
import { applySetEditToSummary } from '../../stores/workoutStore.logic';
import type { LastSessionSummary } from '../../stores/workoutStore.types';
import { useProgresStore } from '../../stores/progresStore';
import { DB } from '../../../db.js';
import { t } from '../../../i18n/index.js';

const DAY = 86_400_000;
const DIP = 'Assisted Dip Machine';
const plan = (ex: string) => buildSwappedExercise(ex, 0, 'test');

function log(ex: string, daysAgo: number, kg: number, reps: number[], rpe: number): object[] {
  const at = Date.now() - daysAgo * DAY;
  return reps.map((r, k) => ({ ex, w: kg, kg, reps: String(r), rpe, set: k + 1, sets: 1, date: '2026-12-18', ts: at - k * 180_000, session: at - 3_600_000 }));
}

describe('assisted lifts on the screens', () => {
  beforeEach(() => {
    localStorage.clear();
    useProgresStore.setState({ weightLog: [{ date: '2026-12-10', kg: 80, ts: 1 }] });
  });
  afterEach(() => {
    localStorage.clear();
    useProgresStore.setState({ weightLog: [] });
  });

  it('swapped in for a Dip he already does: the lightest help, not his chest-press load', () => {
    DB.set('logs', log('Dip', 4, 80, [6, 5], 8.5));
    expect(plan(DIP).targetKg).toBe(10);
  });

  it('never done a dip: a share of the body weight, and no lighter "opener"', () => {
    const kg = plan(DIP).targetKg;
    expect(kg).toBeGreaterThanOrEqual(15);
    expect(kg).toBeLessThanOrEqual(45);
    DB.set('logs', [...log(DIP, 3, 25, [9, 9, 9], 7.5), ...log(DIP, 7, 30, [9, 9, 9], 7.5)]);
    expect(plan(DIP).setTargets).toBeUndefined();
    expect(plan(DIP).openKg).toBeUndefined();
  });

  it('no kg record, and a wrong one already saved goes away', () => {
    DB.set('logs', [...log(DIP, 3, 40, [10], 7.5), ...log('Lat Pulldown', 3, 60, [10], 7.5)]);
    DB.set('pr-records', [{ ex: DIP, kg: 50, reps: 10, date: '2026-12-01', ts: 5, score: 500 }]);
    expect(refreshPRRecordsFromLogs().map((r) => r.ex)).toEqual(['Lat Pulldown']);
  });

  it('a light day gives more help, a harder one less', () => {
    const ctx = { energyAdjustment: null, deloadPctDecrement: 10 } as unknown as Parameters<typeof scaledTargetKg>[2];
    expect(scaledTargetKg({ name: DIP, targetKg: 30 }, 'minus', ctx)).toBe(35);
    expect(scaledTargetKg({ name: DIP, targetKg: 30 }, 'plus', ctx)).toBe(25);
  });

  it('the reason speaks about help, in words that exist', () => {
    DB.set('logs', log(DIP, 3, 30, [12, 12, 12], 6.5));
    expect(whyForExercise(plan(DIP))).toBe('why.assisted.less');
    DB.set('logs', log(DIP, 3, 30, [4, 4, 4], 8.5));
    expect(whyForExercise(plan(DIP))).toBe('why.assisted.more');
    expect(whyForExercise(plan(DIP), { load: 'deload' })).toBe('why.assisted.easierDay');
    for (const k of ['less', 'more', 'same', 'lightest', 'back', 'easierDay', 'harderDay']) expect(t(`why.assisted.${k}`)).not.toBe(`why.assisted.${k}`);
  });

  it('the help is not tonnage: planned, or after a set is corrected', () => {
    expect(computePlannedVolumeKg([{ sets: 3, targetReps: 10, targetKg: 40, engineName: DIP }, { sets: 1, targetReps: 10, targetKg: 60, engineName: 'Lat Pulldown' }])).toBe(600);
    const summary = {
      title: 'x', meta: '', ts: 1, volumeKg: 600,
      exercises: [{ exerciseId: 'a', exerciseName: 'Dips', engineName: DIP, totalVolume: 0, peakOneRM: 0, sets: [{ kg: 40, reps: 10, rating: 'potrivit', timestamp: 1 }] }],
    } as unknown as LastSessionSummary;
    const fixed = applySetEditToSummary(summary, 'a', 0, { kg: 30, reps: 12 });
    expect(fixed?.volumeKg).toBe(600);
    expect(fixed?.exercises?.[0]?.totalVolume).toBe(0);
    expect(fixed?.exercises?.[0]?.peakOneRM).toBe(0);
  });
});
