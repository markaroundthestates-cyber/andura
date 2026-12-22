// dp_energy_scale_v1 (founder 2026-12-14) — the cut severity reads the deficit the
// scale shows when the trend is trustworthy; otherwise the planned one.
import { describe, it, expect, beforeEach } from 'vitest';
import { resolveEnergyMagnitude } from '../../lib/engineWrappers.nutrition';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { useProgresStore } from '../../stores/progresStore';
import { getProactiveAlerts } from '../../lib/engineWrappers';
import { buildDecisionTrace } from '../../lib/decisionTrace';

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
/** The resolver already saw this cut since September (an established phase). */
function establishedCut(): void {
  localStorage.setItem('energy-phase-seen', JSON.stringify({ phase: 'CUT', since: '2026-09-01' }));
}

beforeEach(() => {
  localStorage.clear();
});

describe('resolveEnergyMagnitude — scale-read deficit', () => {
  it('a cut losing 0.9 kg/week reads ~990 kcal/day off the scale', () => {
    seed('slabire', 0.9);
    establishedCut();
    const out = resolveEnergyMagnitude(NOW);
    expect(out?.phase).toBe('CUT');
    expect(out?.source).toBe('scale');
    expect(out!.kcalPerDay).toBeGreaterThan(900);
    expect(out!.kcalPerDay).toBeLessThan(1080);
    expect(out!.severity).toBeGreaterThan(0.3);
  });

  it('a cut whose scale holds is neutral (severity 0), never an invented cut', () => {
    seed('slabire', 0);
    establishedCut();
    const out = resolveEnergyMagnitude(NOW);
    expect(out?.source).toBe('scale');
    expect(out!.severity).toBe(0);
  });

  it('a cut entered via the goal after flat maintenance weeks keeps the plan (Codex)', () => {
    seed('slabire', 0);
    localStorage.setItem('energy-phase-seen', JSON.stringify({ phase: 'NONE', since: '2026-06-01' }));
    const out = resolveEnergyMagnitude(NOW);
    expect(out?.source).toBe('plan');
    expect(out!.severity).toBeGreaterThan(0);
    expect(JSON.parse(localStorage.getItem('energy-phase-seen')!)).toEqual({ phase: 'CUT', since: new Date(NOW).toLocaleDateString('sv') });
  });

  it('no memory of the phase yet → the plan carries the first weeks', () => {
    seed('slabire', 0.9);
    expect(resolveEnergyMagnitude(NOW)?.source).toBe('plan');
  });

  it('within 14 days of a phase change the plan is used', () => {
    seed('slabire', 0.9);
    establishedCut();
    localStorage.setItem('phase-change-date', JSON.stringify(new Date(NOW - 7 * DAY).toISOString().slice(0, 10)));
    const out = resolveEnergyMagnitude(NOW);
    expect(out?.source).toBe('plan');
    expect(out!.severity).toBeGreaterThan(0);
  });

  it('ten daily weigh-ins do not outvote the month (dp_scale_week_pairs_v1, audit R5-017)', () => {
    seed('slabire', 0);
    establishedCut();
    const day = (ago: number): string => new Date(NOW - ago * DAY).toISOString().slice(0, 10);
    const daily = Array.from({ length: 10 }, (_, i): [number, number] => [9 - i, 81.4 - i * 0.1]);
    const pts: Array<[number, number]> = [[30, 82], [23, 81.8], [16, 81.5], ...daily];
    useProgresStore.setState({ weightLog: pts.map(([ago, kg]) => ({ date: day(ago), kg, ts: NOW - ago * DAY })) } as never);
    const on = resolveEnergyMagnitude(NOW)!;
    expect(on.source).toBe('scale');
    expect(on.kcalPerDay).toBeLessThan(500);
    localStorage.setItem('_devFlags', JSON.stringify({ dp_scale_week_pairs_v1: false }));
    expect(resolveEnergyMagnitude(NOW)!.kcalPerDay).toBeGreaterThan(700);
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

describe('the scale reading, surfaced (bulk alert + "de ce" line)', () => {
  // getProactiveAlerts reads the real clock → weigh-ins relative to Date.now().
  function seedLive(goal: string, kgPerWeek: number, phase: string): void {
    const now = Date.now();
    useOnboardingStore.setState({
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      data: { age: 36, sex: 'm', frequency: '4', experience: 'intermediar', goal, weight: 80, height: 180 } as any,
      completed: true,
      completedAt: now,
    });
    const weightLog = [5, 4, 3, 2, 1, 0].map((w) => {
      const ts = now - 2 * DAY - w * 7 * DAY;
      return { date: new Date(ts).toISOString().slice(0, 10), kg: 80 + w * kgPerWeek, ts };
    });
    useProgresStore.setState({ weightLog } as never);
    localStorage.setItem('energy-phase-seen', JSON.stringify({ phase, since: '2020-01-01' }));
  }

  it('a bulk losing 0.3 kg/week for 5 weeks gets "Mananci suficient?"', () => {
    seedLive('masa', 0.3, 'BULK');
    const alert = getProactiveAlerts({}).find((a) => a.id === 'bulk_losing');
    expect(alert?.severity).toBe('warn');
    expect(alert?.text).toContain('5');
  });

  it('a bulk that gains, or a cut that loses, gets no such alert', () => {
    seedLive('masa', -0.3, 'BULK');
    expect(getProactiveAlerts({}).some((a) => a.id === 'bulk_losing')).toBe(false);
    seedLive('slabire', 0.9, 'CUT');
    expect(getProactiveAlerts({}).some((a) => a.id === 'bulk_losing')).toBe(false);
  });

  it('"de ce planul de azi" names the deficit and its source', () => {
    const scale = buildDecisionTrace({ phase: 'CUT', energyMagnitude: { phase: 'CUT', severity: 0.4, source: 'scale', kcalPerDay: 1010, weeks: 6 } });
    const plan = buildDecisionTrace({ phase: 'CUT', energyMagnitude: { phase: 'CUT', severity: 0.3, source: 'plan', kcalPerDay: 780 } });
    const legacy = buildDecisionTrace({ phase: 'CUT', energyMagnitude: { phase: 'CUT', severity: 0.3 } });
    expect(String(scale.find((e) => e.factor === 'energy')?.value)).toMatch(/1000.*6/);
    expect(String(plan.find((e) => e.factor === 'energy')?.value)).toContain('800');
    expect(legacy.some((e) => e.factor === 'energy')).toBe(false);
  });
});
