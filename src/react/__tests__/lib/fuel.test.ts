// Founder 2026-12-20: "andura trebuie sa anticipeze nivelul meu de energie si din ce am
// mancat cu o zi inainte si din evolutia greutatii".
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useNutritionStore } from '../../stores/nutritionStore';
import { useProgresStore } from '../../stores/progresStore';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { fuelSummary, readinessWithFuel, usualKcalBefore } from '../../lib/fuel';
import { fuelLine } from '../../lib/fuelLine';

const iso = (daysAgo: number): string => {
  const d = new Date(2026, 11, 20 - daysAgo);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const eat = (yesterday: number | null, usual = 1350, days = 14): void => {
  const log = Array.from({ length: days }, (_, i) => ({ dateISO: iso(i + 2), kcal: usual, protein: null, ts: 1 }));
  if (yesterday !== null) log.push({ dateISO: iso(1), kcal: yesterday, protein: null, ts: 1 });
  useNutritionStore.setState({ dailyLog: log } as never);
};

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 20, 12, 0));
  useProgresStore.setState({ weightLog: [] });
  useNutritionStore.setState({ dailyLog: [] });
  localStorage.setItem('readiness', JSON.stringify({ [iso(0)]: 3 }));
});
afterEach(() => vi.useRealTimers());

describe("yesterday's food in the readiness score", () => {
  it('a usual day on a long cut costs nothing; an unusually low one does', () => {
    eat(null);
    const none = readinessWithFuel(1771, null);
    eat(1347);
    expect(readinessWithFuel(1771, null)).toBe(none);
    eat(900);
    expect(readinessWithFuel(1771, null)).toBe((none as number) - 20);
  });
  it('under a week of logs: maintenance is the only reference', () => {
    eat(1347, 1350, 5);
    expect(usualKcalBefore(iso(1))).toBeNull();
    expect(readinessWithFuel(1771, null)).toBe(75);
  });
  it('two weeks logged on a bulk months ago are not his usual now (audit R5-004)', () => {
    const old = Array.from({ length: 14 }, (_, i) => ({ dateISO: iso(100 + i), kcal: 3200, protein: null, ts: 1 }));
    useNutritionStore.setState({ dailyLog: [...old, { dateISO: iso(1), kcal: 2000, protein: null, ts: 1 }] } as never);
    expect(usualKcalBefore(iso(1))).toBeNull();
    const now = readinessWithFuel(2200, null) as number;
    localStorage.setItem('_devFlags', JSON.stringify({ dp_usual_food_recent_v1: false }));
    expect(usualKcalBefore(iso(1))).toBe(3200);
    expect(readinessWithFuel(2200, null)).toBeLessThan(now);
  });
});

describe('the line on the energy screen', () => {
  it('says nothing when there is nothing', () => {
    expect(fuelSummary()).toBeNull();
    expect(fuelLine()).toBeNull();
  });
  const goal = (g: string): void => {
    useOnboardingStore.setState({
      data: { age: 36, sex: 'm', frequency: '4', experience: 'intermediar', goal: g, weight: 84, height: 180 }, completed: true, completedAt: 1,
    } as never);
  };
  const phaseSince = (phase: string, daysAgo: number): void =>
    localStorage.setItem('energy-phase-seen', JSON.stringify({ phase, since: iso(daysAgo) }));
  const losing = (): void => {
    useProgresStore.setState({ weightLog: Array.from({ length: 6 }, (_, i) => ({ date: iso(i * 6 + 1), kg: 78 + i * 0.6, ts: 1 })) });
  };

  it('the scale trend is shown only when the plan counts it (audit R5-011)', () => {
    losing();
    goal('slabire');
    phaseSince('CUT', 90);
    expect(fuelSummary()?.kgPerWeek).toBe(-0.7);
    phaseSince('CUT', 5); // the phase changed five days ago: the plan starts over
    expect(fuelSummary()).toBeNull();
    goal('mentenanta');
    phaseSince('MAINTENANCE', 90);
    expect(fuelSummary()).toBeNull();
  });
  it('names the low day and the scale trend', () => {
    eat(900);
    goal('slabire');
    phaseSince('CUT', 90);
    useProgresStore.setState({ weightLog: Array.from({ length: 6 }, (_, i) => ({ date: iso(i * 6 + 1), kg: 78 + i * 0.6, ts: 1 })) });
    expect(fuelSummary()).toMatchObject({ kcal: 900, food: 'low', kgPerWeek: -0.7 });
    expect(fuelLine()).toMatch(/900/);
    expect(fuelLine()).toMatch(/-0\.7/);
  });
});
