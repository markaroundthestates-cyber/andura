// dp_extra_sets_per_plateau_v1: the "+1 set" step belongs to the plateau it was taken at.
import { describe, it, expect, beforeEach } from 'vitest';
import { DB } from '../../db.js';
import { plateauExtraSets } from '../dp/logIdentity.js';

const flags = (on) => localStorage.setItem('_devFlags', JSON.stringify({ dp_extra_sets_per_plateau_v1: on, dp_plateau_step_done_v1: false }));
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

describe('the plateau load is the session top, not the last set', () => {
  it('a back-off set at the end of a session does not become the plateau load', async () => {
    const { DP } = await import('../dp.js');
    localStorage.setItem('_devFlags', JSON.stringify({ dp_extra_sets_per_plateau_v1: true, dp_stagnant_by_session_v1: true, dp_trend_signal_v1: false, dp_lone_last_anchor_v1: false }));
    const rows = [];
    [0, 1, 2].forEach((s) => {
      const ts = Date.UTC(2026, 11, 20 - s * 3, 9);
      [50, 50, 40 + s].forEach((w, k) => rows.push({ ex: 'Lat Pulldown', w, reps: 10, rpe: 8, session: ts, ts: ts + (3 - k) * 60000 }));
    });
    DB.set('logs', rows);
    const st = DP.getState('Lat Pulldown');
    expect(st.isStagnant).toBe(true);
    expect(st.plateauW).toBe(50);
  });
});
