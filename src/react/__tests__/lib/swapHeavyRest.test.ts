// dp_swap_heavy_rest_v1 (2026-12-22, probe edge1222) — a leg press swapped in rested 90 s,
// the same lift in the plan 150 s.
import { describe, it, expect, beforeEach } from 'vitest';
import { buildSwappedExercise } from '../../lib/scheduleAdapterAggregate';
import { DEV_FLAGS_KEY } from '../../../util/featureFlags.js';

describe('dp_swap_heavy_rest_v1', () => {
  beforeEach(() => localStorage.clear());
  it('a heavy leg lift swapped in gets the heavy-lift rest', () => {
    expect(buildSwappedExercise('Romanian Deadlift', 0, 'x', 3).restSec).toBe(150);
  });
  it('an isolation swap keeps 90 s', () => {
    expect(buildSwappedExercise('Leg Extension', 0, 'x', 3).restSec).toBe(90);
  });
  it('flag off: 90 s', () => {
    localStorage.setItem(DEV_FLAGS_KEY, JSON.stringify({ dp_swap_heavy_rest_v1: false }));
    expect(buildSwappedExercise('Romanian Deadlift', 0, 'x', 3).restSec).toBe(90);
  });
});
