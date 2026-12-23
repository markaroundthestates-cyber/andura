// dp_static_holds_time_v1 (plan check 2026-12-23): a no-equipment day asked for "Wall Sit Static 2x15" reps.
import { afterEach, describe, expect, it } from 'vitest';
import { getMetricType } from '../metricType.js';

afterEach(() => localStorage.clear());

describe('static holds are prescribed in seconds', () => {
  it('Wall Sit and Copenhagen Plank read as time, like the plank', () => {
    for (const n of ['Plank', 'Wall Sit Static', 'Copenhagen Plank']) expect(getMetricType(n), n).toBe('time');
    expect(getMetricType('Bodyweight Squat')).toBe('reps');
  });

  it('OFF: reps', () => {
    localStorage.setItem('_devFlags', JSON.stringify({ dp_static_holds_time_v1: false }));
    expect(getMetricType('Wall Sit Static')).toBe('reps');
  });
});
