import React from 'react';
import { render } from '@testing-library/react-native';
import { GoalForecastBlock } from '../Progres/GoalForecastBlock';

jest.mock('../../../src/react/lib/goalForecast', () => ({
  readGoalForecast: async () => ({
    weightEta: null,
    strength: [
      { name: 'Bench', workKg: 85.5, projectedOneRm: 105.2, framing: 'cut-hold', weeks: 4 },
      { name: 'Row', workKg: 41, projectedOneRm: 54.2, framing: 'gain', weeks: 6 },
    ],
  }),
}));

// The real cut-decline read walks the engine on first call (> 1 s on a cold CI runner,
// past findAll's 1 s): this test is about the forecast lines, so it reads no decline.
jest.mock('../../../src/react/lib/engineWrappers', () => ({
  ...jest.requireActual('../../../src/react/lib/engineWrappers'),
  getCutStrengthDecline: () => null,
}));

jest.mock('../../../src/i18n/index.js', () => ({
  getCurrentLocale: () => 'en',
  t: (key: string, values?: { kg: string }) => values ? key + ' ' + values.kg : key,
}));

it('displays working loads, a decimal separator and the correct cut/gain framing', async () => {
  const view = render(<GoalForecastBlock />);
  const lines = await view.findAllByTestId('goal-forecast-strength-line', {}, { timeout: 5000 });
  expect(lines.map(line => line.props.children)).toEqual([
    'bodyComp.goalForecast.strengthLineCut 85.5',
    'bodyComp.goalForecast.strengthLine 41',
  ]);
});
