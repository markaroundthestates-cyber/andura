// Behavioral-tier stamp (dp_behavioral_tier_v1). resolveBehavioralTier measures
// `changed` against the self-report SEED, so once the real tier differs it says
// changed on EVERY run. The builder used to re-stamp "now" each plan → a storage
// write mid-compose that invalidated every cached plan (A13 2026-12-18: each Coach
// refresh 7-12 s). Only the stamp's presence gates the hysteresis → write it once.
import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('../../../coach/orchestrator/utilities/convergenceGuard.js', async (orig) => {
  const real = await orig<Record<string, unknown>>();
  return {
    ...real,
    resolveBehavioralTier: vi.fn(() => ({ tier: 'T2', changed: true, lastChangeTs: Date.now() })),
  };
});

import { buildUserStateForPipeline } from '../../lib/scheduleAdapterAggregate';
import { DB } from '../../../db.js';

const KEY = 'profileTier_lastChange_ts';

describe('behavioral tier stamp', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('_devFlags', JSON.stringify({ dp_behavioral_tier_v1: true }));
    vi.useFakeTimers({ toFake: ['Date'] });
  });

  it('stamps the first behavioral change once, never re-stamps on later plans', () => {
    vi.setSystemTime(new Date(2026, 11, 18, 8, 0));
    const first = buildUserStateForPipeline();
    const stamped = DB.get<number>(KEY);
    expect(stamped).toBe(new Date(2026, 11, 18, 8, 0).getTime());
    expect((first as { profileTier?: string }).profileTier).toBe('T2');

    vi.setSystemTime(new Date(2026, 11, 18, 9, 30));
    const second = buildUserStateForPipeline();
    expect(DB.get<number>(KEY)).toBe(stamped);
    expect((second as { profileTier?: string }).profileTier).toBe('T2');
    vi.useRealTimers();
  });
});
