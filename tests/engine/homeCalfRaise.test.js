// dp_home_calf_raise_v1 (plan check 2026-12-23): with no equipment the only "calf" lift was a shin raise.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { firstWeek, groupOf } from './plan-check/person.js';

const HOME = { days: 4, sex: 'm', data: { equipmentProfile: ['bodyweight'] } };
const calves = async (p, flags) => [...new Set((await firstWeek(p, flags)).flatMap((w) => w.exercises)
  .filter((e) => groupOf(e) === 'gambe').map((e) => e.engineName))];
afterEach(() => { vi.useRealTimers(); localStorage.clear(); });

describe('calves without equipment', () => {
  it('get a calf raise, not a shin raise', async () => {
    expect(await calves(HOME, { dp_home_calf_raise_v1: false })).toEqual(['Tibialis Raise']);
    expect(await calves(HOME)).toContain('Calf Raise Bodyweight');
  }, 30000);

  it('a full gym keeps its loaded calf lifts', async () => {
    const gym = await calves({ days: 4, sex: 'm' });
    expect(gym.length).toBeGreaterThan(0);
    expect(gym).not.toContain('Calf Raise Bodyweight');
  }, 30000);
});
