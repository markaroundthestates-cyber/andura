// ══ WEIGHT PROJECTION — the Metabolic food bar (audit 12-21) ════════════════════
// A 2-food-day account projected "-1.6 kg in 4 sapt" (progaudit1221 probe, 3-day account).

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../../engine/bayesianNutrition/index.js', () => ({
  evaluate: vi.fn(),
  ENGINE_ID: 'bayesianNutrition',
}));

import { evaluate as evaluateBN } from '../../../engine/bayesianNutrition/index.js';
import { createMockBNResult } from '../../../test-utils/createMockContext';
import { readNutritionProjection } from '../../lib/nutritionProjection';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { useProgresStore } from '../../stores/progresStore';
import { useNutritionStore } from '../../stores/nutritionStore';

const NOW = new Date(2026, 11, 21, 12).getTime();
const DAY = 86_400_000;

function setWeight(kg: number): void {
  useProgresStore.setState({ weightLog: [{ kg, date: '2026-12-18', ts: NOW - 3 * DAY }] } as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  useOnboardingStore.getState().reset();
  useProgresStore.getState().reset();
  useNutritionStore.setState({ dailyLog: [] } as never);
});

describe('weight projection — the Metabolic food bar', () => {
  const iso = (daysAgo: number) => {
    const d = new Date(NOW - daysAgo * DAY);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  beforeEach(() => {
    vi.mocked(evaluateBN).mockResolvedValue(
      createMockBNResult({ tier: 'medium', meta: { nutrition_inference_metadata: { posterior: { mu: 2500 } } } }),
    );
    useOnboardingStore.setState((st) => ({ data: { ...st.data, weight: 80, height: 180, age: 30, sex: 'm', goal: 'slabire' } }) as never);
    setWeight(80);
  });

  it('2 logged food days → no projection (was "-1.6 kg in 4 sapt")', async () => {
    useNutritionStore.setState({ dailyLog: [{ dateISO: iso(2), kcal: 2000, ts: 1 }, { dateISO: iso(1), kcal: 1900, ts: 1 }] } as never);
    expect(await readNutritionProjection(NOW)).toBeNull();
  });

  it('14 closed logged days → projects', async () => {
    useNutritionStore.setState({
      dailyLog: Array.from({ length: 14 }, (_, i) => ({ dateISO: iso(i + 1), kcal: 1950, ts: 1 })),
    } as never);
    const p = await readNutritionProjection(NOW);
    expect(p?.direction).toBe('loss');
  });
});
