// dp_energy_scale_v1 (founder 2026-12-14) — the cut severity reads the deficit the
// scale shows when the trend is trustworthy; otherwise the planned one.
import { describe, it, expect, beforeEach } from 'vitest';
import { resolveEnergyMagnitude } from '../../lib/engineWrappers.nutrition';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { useProgresStore } from '../../stores/progresStore';

const NOW = Date.parse('2026-12-14T08:00:00Z');
const DAY = 86400000;

function seed(goal: string, kgPerWeek: number): void {
  useOnboardingStore.setState({
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    data: { age: 36, sex: 'm', frequency: '4', experience: 'intermediar', goal, weight: 84, height: 180 } as any,
    completed: true,
    completedAt: NOW,
  });
  // Six weekly weigh-ins, the last one 2 days ago.
  const weightLog = [5, 4, 3, 2, 1, 0].map((w) => {
    const ts = NOW - 2 * DAY - w * 7 * DAY;
    return { date: new Date(ts).toISOString().slice(0, 10), kg: 80 + w * kgPerWeek, ts };
  });
  useProgresStore.setState({ weightLog } as never);
}

beforeEach(() => {
  localStorage.clear();
});

describe('resolveEnergyMagnitude — scale-read deficit', () => {
  it('a cut losing 0.9 kg/week reads ~990 kcal/day off the scale', () => {
    seed('slabire', 0.9);
    const out = resolveEnergyMagnitude(NOW);
    expect(out?.phase).toBe('CUT');
    expect(out?.source).toBe('scale');
    expect(out!.kcalPerDay).toBeGreaterThan(900);
    expect(out!.kcalPerDay).toBeLessThan(1080);
    expect(out!.severity).toBeGreaterThan(0.3);
  });

  it('a cut whose scale holds is neutral (severity 0), never an invented cut', () => {
    seed('slabire', 0);
    const out = resolveEnergyMagnitude(NOW);
    expect(out?.source).toBe('scale');
    expect(out!.severity).toBe(0);
  });

  it('within 14 days of a phase change the plan is used', () => {
    seed('slabire', 0.9);
    localStorage.setItem('phase-change-date', JSON.stringify(new Date(NOW - 7 * DAY).toISOString().slice(0, 10)));
    const out = resolveEnergyMagnitude(NOW);
    expect(out?.source).toBe('plan');
    expect(out!.severity).toBeGreaterThan(0);
  });

  it('flag OFF → the planned severity, no source (byte-identical shape)', () => {
    seed('slabire', 0);
    localStorage.setItem('_devFlags', JSON.stringify({ dp_energy_scale_v1: false }));
    const out = resolveEnergyMagnitude(NOW);
    expect(out).not.toBeNull();
    expect(Object.keys(out!).sort()).toEqual(['phase', 'severity']);
    expect(out!.severity).toBeGreaterThan(0);
  });
});
