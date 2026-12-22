// dp_close_grip_ceiling_v1: a close-grip bench press is capped as a bench press, not as a
// triceps pushdown (probe sim12w 2026-12-22: 30 -> 47.5 kg in 12 easy weeks at 82 kg).
import { describe, it, expect, beforeEach } from 'vitest';
import { ceilingE1RM, classifyPattern } from '../dp/ceiling.js';

const flags = (o) => localStorage.setItem('_devFlags', JSON.stringify(o));
beforeEach(() => localStorage.clear());

describe('close-grip bench ceiling', () => {
  it.each(['Close-Grip Bench Press', 'Smith Close-Grip Bench'])('%s has the bench press ceiling', (ex) => {
    flags({ dp_close_grip_ceiling_v1: false });
    expect(ceilingE1RM(ex, 82, 'm', 12)).toBe(ceilingE1RM('Triceps Pushdown', 82, 'm', 12));
    flags({});
    expect(ceilingE1RM(ex, 82, 'm', 12)).toBe(ceilingE1RM('Flat Barbell Bench', 82, 'm', 12));
  });
  it('the pushdown ceiling and the transfer family are unchanged', () => {
    expect(ceilingE1RM('Triceps Pushdown', 82, 'm', 12)).toBeLessThan(82);
    expect(classifyPattern('Close-Grip Bench Press')).toBe('tricep');
  });
});
