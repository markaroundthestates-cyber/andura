// dp_drift_cut_rating_only_v1 (founder 2026-12-03: "saptamana trecuta parca am avut
// deload... de ce imi baga iar saptamana asta deload?"). On a real cut the sub-recovery
// drift must not read a lower e1RM at the same load as under-recovery — his calf raise
// e1RM (the deficit) + more "greu" on hammer curls armed a full REACTIVE_AA deload.
// The builder hands the drift detector NO e1RM fn on a >= 10% deficit (ratings only).

import { describe, it, expect, beforeEach, vi } from 'vitest';

const drift = vi.hoisted(() => ({ calls: [] as unknown[][] }));
const energy = vi.hoisted(() => ({ mag: null as { phase: string; severity: number } | null }));

vi.mock('../../../engine/dp/subRecoveryDrift.js', async (orig) => ({
  ...(await orig<object>()),
  detectSubRecoveryDrift: (...args: unknown[]) => {
    drift.calls.push(args);
    return { systemic: false, groups: [], exercises: [], severity: 0 };
  },
}));
vi.mock('../../lib/engineWrappers.nutrition', async (orig) => ({
  ...(await orig<object>()),
  resolveEnergyMagnitude: () => energy.mag,
}));

import { buildUserStateForPipeline } from '../../lib/scheduleAdapterAggregate';

function e1rmFnPassed(): unknown {
  drift.calls = [];
  buildUserStateForPipeline();
  expect(drift.calls.length).toBeGreaterThan(0);
  return drift.calls[drift.calls.length - 1]![2];
}

beforeEach(() => {
  localStorage.removeItem('_devFlags');
});

describe('sub-recovery drift on a cut reads ratings only', () => {
  it('a real cut (25% under maintenance) → no e1RM fn, ratings only', () => {
    energy.mag = { phase: 'CUT', severity: 0.25 };
    expect(e1rmFnPassed()).toBeNull();
  });

  it('maintenance → the e1RM signal stays', () => {
    energy.mag = { phase: 'MAINTAIN', severity: 0 };
    expect(typeof e1rmFnPassed()).toBe('function');
  });

  it('a token deficit (5%) is not a cut → the e1RM signal stays', () => {
    energy.mag = { phase: 'CUT', severity: 0.05 };
    expect(typeof e1rmFnPassed()).toBe('function');
  });

  it('flag OFF → the e1RM signal stays even on a cut (legacy)', () => {
    localStorage.setItem('_devFlags', JSON.stringify({ dp_drift_cut_rating_only_v1: false }));
    energy.mag = { phase: 'CUT', severity: 0.25 };
    expect(typeof e1rmFnPassed()).toBe('function');
  });
});
