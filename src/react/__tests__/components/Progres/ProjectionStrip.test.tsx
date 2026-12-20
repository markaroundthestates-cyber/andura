// The projected weight keeps its decimal: "81.5", not "81 5".
import { it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('../../../lib/nutritionProjection', async () => ({
  ...(await vi.importActual<typeof import('../../../lib/nutritionProjection')>('../../../lib/nutritionProjection')),
  readNutritionProjection: vi.fn(async () => ({ direction: 'cut', horizonDays: 28, projectedWeightKg: 81.5, projectedBfPct: 17.2, weeklyKg: -0.5 })),
}));

import { ProjectionStrip } from '../../../components/Progres/ProjectionStrip';

it('shows the projected kg and body fat with a decimal point', async () => {
  render(<ProjectionStrip />);
  expect(await screen.findByText(/81\.5/)).toBeInTheDocument();
  expect(screen.getByText(/17\.2/)).toBeInTheDocument();
});
