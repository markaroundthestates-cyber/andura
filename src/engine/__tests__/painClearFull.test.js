// dp_pain_clear_full_v1 (founder 2026-12-22) — "Nu ma mai doare" on an exercise lifts at once
// everything that exercise's pain left behind, and nothing that came from elsewhere.
import { describe, it, expect, beforeEach } from 'vitest';
import { DEV_FLAGS_KEY } from '../../util/featureFlags.js';
import { contraindicatedGroupsFromPainCdl } from '../movementExclusion.js';
import { exercisePenaltyMap, recordExerciseSkip } from '../dp/exercisePain.js';
import { recordPainReport, injuredCapApplies } from '../injuredDayCap.js';
import { pinPain, clearPainPin, getPainPins, isPinnedPainful, painSwapMap } from '../dp/painMemory.js';
import { DB } from '../../db.js';

const HOUR = 3600000;
const DAY = 24 * HOUR;
const RDL = 'Romanian Deadlift';
const SQUAT = 'Barbell Back Squat (High Bar)';
const ago = (days) => Date.now() - days * DAY;
const later = () => Date.now() + HOUR;

/** What the pain screen writes when the pain is told on an exercise. */
function pain(ex, region, daysAgo, intensity = 2) {
  const ts = ago(daysAgo);
  DB.set('pain-cdl', [{ type: 'pain', region, intensity, ts, ex }, ...(DB.get('pain-cdl') ?? [])]);
  pinPain(ex, { region, intensity, nowMs: ts });
}
const flagOff = () => localStorage.setItem(DEV_FLAGS_KEY, JSON.stringify({ dp_pain_clear_full_v1: false }));

describe('dp_pain_clear_full_v1', () => {
  beforeEach(() => localStorage.clear());

  it('the lift hurt in two places: one clear lifts both', () => {
    pain(SQUAT, 'genunchi-drept', 9);
    pain(SQUAT, 'lombar', 2, 3);
    expect(contraindicatedGroupsFromPainCdl(later()).sort()).toEqual(['picioare-hamstrings', 'picioare-quads', 'spate']);
    clearPainPin(SQUAT);
    expect(contraindicatedGroupsFromPainCdl(later())).toEqual([]);
    expect(injuredCapApplies(later())).toBe(false);
  });

  it('flag off: the older region stays excluded', () => {
    flagOff();
    pain(SQUAT, 'genunchi-drept', 9);
    pain(SQUAT, 'lombar', 2);
    clearPainPin(SQUAT);
    expect(contraindicatedGroupsFromPainCdl(later())).toEqual(['picioare-quads', 'picioare-hamstrings']);
  });

  it('its skips stop demoting it; a skip after the clear counts from one', () => {
    for (const d of [8, 5, 2]) recordExerciseSkip(RDL, ago(d));
    pain(RDL, 'lombar', 2);
    // Each skip fades from its own date (dp_skip_decay_v1): 0.85, over the 0.5 that demotes.
    expect(exercisePenaltyMap(later())[RDL]).toBeGreaterThan(0.8);
    clearPainPin(RDL);
    expect(exercisePenaltyMap(later())[RDL]).toBeUndefined();
    recordExerciseSkip(RDL, later());
    expect(DB.get('dp-exercise-pain')[RDL].skips).toBe(1);
    expect(exercisePenaltyMap(later())[RDL]).toBeCloseTo(1 / 3, 1);
  });

  it('another exercise that still hurts in the same place keeps its exclusions until cleared', () => {
    pain(RDL, 'lombar', 5);
    pain(SQUAT, 'lombar', 2, 3);
    clearPainPin(RDL);
    expect(contraindicatedGroupsFromPainCdl(later())).toEqual(['spate']);
    expect(injuredCapApplies(later())).toBe(true);
    expect(Object.keys(getPainPins())).toEqual([SQUAT]);
    clearPainPin(SQUAT);
    expect(contraindicatedGroupsFromPainCdl(later())).toEqual([]);
  });

  it('an injury declared at onboarding stays when an exercise stops hurting', () => {
    recordPainReport('genunchi-drept', 2, ago(10), 'onboarding');
    pain(SQUAT, 'genunchi-drept', 2);
    clearPainPin(SQUAT);
    expect(contraindicatedGroupsFromPainCdl(later())).toEqual(['picioare-quads', 'picioare-hamstrings']);
    // ... for its 42 days, as before.
    expect(contraindicatedGroupsFromPainCdl(Date.now() + 40 * DAY)).toEqual([]);
  });

  it('a report from before this version (no exercise on it) closes by its region', () => {
    recordPainReport('lombar', 2, ago(3));
    pinPain(RDL, { region: 'lombar', intensity: 2, nowMs: ago(3) });
    clearPainPin(RDL);
    expect(contraindicatedGroupsFromPainCdl(later())).toEqual([]);
  });

  it("another phone's old pin and skip count are dead; pain told after the clear counts", () => {
    recordExerciseSkip(RDL, ago(3));
    pain(RDL, 'lombar', 3);
    const oldPins = DB.get('dp-pain-memory');
    const oldSkips = DB.get('dp-exercise-pain');
    clearPainPin(RDL);
    DB.set('dp-pain-memory', oldPins);
    DB.set('dp-exercise-pain', oldSkips);
    expect(isPinnedPainful(RDL)).toBe(false);
    expect(getPainPins()).toEqual({});
    expect(painSwapMap()).toEqual({});
    expect(exercisePenaltyMap(later())).toEqual({});
    pinPain(RDL, { region: 'lombar', intensity: 1, nowMs: later() });
    expect(isPinnedPainful(RDL)).toBe(true);
  });
});
