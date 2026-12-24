// dp_lumbar_refusal_v1 (D189 #4, 2026-12-21) — the "spate/lombar" refusal in Preferinte.
// No squat / deadlift / RDL / good morning / lunge (Smith Reverse Lunge, Walking Lunge
// slipped through the old refusals) / bent-over row; each removed lift is swapped in the
// same slot for a same-muscle lift (leg press, leg curl, hip thrust machine). The plan
// level (swap, never add, MEV kept) is in src/react/__tests__/lib/lumbarRefusal.e2e.test.ts.

import { describe, it, expect, afterEach } from 'vitest';
import { movementKey } from '../sessionBuilder.js';
import { getExerciseMetadata } from '../exerciseLibrary.js';
import { buildExclusionTokens, isExcludedMovement, REFUSAL_PATTERN_TOKENS } from '../movementExclusion.js';

const tok = (n) => movementKey(n, getExerciseMetadata(n)).split('::')[1];
const excluded = (n, excl) => isExcludedMovement(n, tok(n), excl);

const LUMBAR = ['Romanian Deadlift', 'DB Romanian Deadlift', 'Trap Bar Deadlift', 'Conventional Deadlift',
  'Barbell Good Morning', 'BB Good Morning', 'Barbell Back Squat (High Bar)', 'Front Squat', 'Goblet Squat',
  'Smith Reverse Lunge', 'Walking Lunge', 'Reverse Lunge', 'Bulgarian Split Squat', 'Glute Walking Lunge',
  'Barbell Row', 'Pendlay Row', 'Yates Row', 'Smith Bent-Over Row', 'T-Bar Row', 'Landmine T-Bar Row', 'Meadows Row',
  '45° Hyperextension', 'Kettlebell Swing'];
const SAFE = ['Leg Press', 'Leg Curl', 'Seated Leg Curl', 'Leg Extension', 'Plate-Loaded Hip Thrust Machine',
  'Hip Abduction Machine', 'Chest-Supported Row', 'Cable Row', 'T-Bar Row Machine', 'Lat Pulldown',
  'Hammer Strength Chest-Supported Row'];

afterEach(() => localStorage.removeItem('_devFlags'));

describe('dp_lumbar_refusal_v1 — lower-back refusal', () => {
  it('is a refusal key the planner knows', () => {
    expect(REFUSAL_PATTERN_TOKENS.lumbar).toBeDefined();
  });

  it('excludes every axial / hinge / lunge lift, keeps the spine-neutral ones', () => {
    const excl = buildExclusionTokens([], ['lumbar']);
    for (const n of LUMBAR) expect(excluded(n, excl), n).toBe(true);
    for (const n of SAFE) expect(excluded(n, excl), n).toBe(false);
  });

  it('flag OFF: the refusal does nothing', () => {
    localStorage.setItem('_devFlags', JSON.stringify({ dp_lumbar_refusal_v1: false }));
    const excl = buildExclusionTokens([], ['lumbar']);
    expect(excl.tokens.size).toBe(0);
  });
});
