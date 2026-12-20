// dp_extra_sets_per_plateau_v1: the "+1 set" step belongs to the plateau it was taken at.
import { describe, it, expect, beforeEach } from 'vitest';
import { DB } from '../../db.js';
import { plateauExtraSets } from '../dp/logIdentity.js';

const flags = (on) => localStorage.setItem('_devFlags', JSON.stringify({ dp_extra_sets_per_plateau_v1: on }));
beforeEach(() => { localStorage.clear(); DB.set('logs', []); });

describe('plateauExtraSets', () => {
  it('the step taken at this load counts; one taken at an older plateau does not', () => {
    flags(true);
    expect(plateauExtraSets(45, 45)).toBe(1);
    expect(plateauExtraSets(40, 45)).toBe(0);
    expect(plateauExtraSets(undefined, 45)).toBe(0);
  });
  it('the old never-reset marker (1) no longer sends every later plateau to the drop set', () => {
    flags(true);
    expect(plateauExtraSets(1, 45)).toBe(0);
  });
  it('off: the stored value as before', () => {
    flags(false);
    expect(plateauExtraSets(1, 45)).toBe(1);
    expect(plateauExtraSets(undefined, 45)).toBe(0);
  });
});
