// dp_pain_cleared_lifts_v1 (2026-12-22, probe edge1222) — "Nu ma mai doare" on a lumbar pin
// left the deadlift / squat / hip thrust exclusions in place for 42 days.
import { describe, it, expect, beforeEach } from 'vitest';
import { DEV_FLAGS_KEY } from '../../util/featureFlags.js';
import { contraindicatedGroupsFromPainCdl } from '../movementExclusion.js';
import { exercisePenaltyMap, recordExerciseSkip } from '../dp/exercisePain.js';
import { getRecoveryByGroup } from '../muscleRecovery.js';
import { recordPainReport } from '../injuredDayCap.js';
import { pinPain, clearPainPin } from '../dp/painMemory.js';
import { deriveInjurySignal } from '../../react/lib/scheduleAdapterAggregate.injury';
import { DB } from '../../db.js';

const HOUR = 3600000;
const LIFT = 'Romanian Deadlift';

function report(region = 'lombar', hoursAgo = 24) {
  recordPainReport(region, 2, Date.now() - hoursAgo * HOUR);
  pinPain(LIFT, { region, intensity: 2 });
}

describe('dp_pain_cleared_lifts_v1', () => {
  beforeEach(() => localStorage.clear());

  it('a cleared report stops excluding, demoting and escalating', () => {
    report();
    recordExerciseSkip('Barbell Row', Date.now() - 200 * 24 * HOUR);
    const later = Date.now() + HOUR;
    expect(contraindicatedGroupsFromPainCdl(later)).toEqual(['spate']);
    expect(exercisePenaltyMap(later)['Barbell Row']).toBeGreaterThan(0.5);
    expect(getRecoveryByGroup([], DB.get('pain-cdl'), later).spate).toBe('partial');
    clearPainPin(LIFT);
    expect(contraindicatedGroupsFromPainCdl(later)).toEqual([]);
    expect(exercisePenaltyMap(later)['Barbell Row'] ?? 0).toBeLessThan(0.1);
    expect(getRecoveryByGroup([], DB.get('pain-cdl'), later).spate).toBe('recovered');
    expect(deriveInjurySignal(DB.get('pain-cdl'), later)).toEqual({ active: false, affectedGroups: [] });
  });

  it('another region stays, and a newer report counts again', () => {
    recordPainReport('umar-drept', 1, Date.now() - 48 * HOUR);
    report();
    clearPainPin(LIFT);
    const later = Date.now() + HOUR;
    expect(contraindicatedGroupsFromPainCdl(later)).toEqual(['umeri']);
    recordPainReport('lombar', 1, Date.now() + HOUR / 2);
    expect(contraindicatedGroupsFromPainCdl(later).sort()).toEqual(['spate', 'umeri']);
  });

  it('flag off: the report stays for its 42 days', () => {
    localStorage.setItem(DEV_FLAGS_KEY, JSON.stringify({ dp_pain_cleared_lifts_v1: false }));
    report();
    clearPainPin(LIFT);
    expect(contraindicatedGroupsFromPainCdl(Date.now() + HOUR)).toEqual(['spate']);
  });
});
