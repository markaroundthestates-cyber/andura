import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react-native';
import { BigNumberField } from '../BigNumberField';

let saved: number | null = null;
function Host() {
  const [v, setV] = useState<number | null>(null);
  return (
    <BigNumberField
      value={v}
      onChange={(n) => { saved = n; setV(n); }}
      unit="kg"
      helper=""
      error={null}
      inputId="w"
      errorId="e"
      testId="w"
      ariaLabel="w"
      placeholder=""
      min={30}
      max={250}
      inputMode="decimal"
      enterKeyHint="done"
    />
  );
}

it.each([['82.', '82.5'], ['82,', '82,5']])('the onboarding weight accepts a decimal (%s)', (a, b) => {
  render(<Host />);
  fireEvent.changeText(screen.getByTestId('w'), a);
  expect(screen.getByTestId('w').props.value).toBe('82.');
  fireEvent.changeText(screen.getByTestId('w'), b);
  expect(saved).toBe(82.5);
});
