// ErrorBoundary — a screen that throws shows the retry fallback; a new resetKey (the
// route) clears it so leaving the screen recovers without remounting the navigator.
import { render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { ErrorBoundary } from '../ErrorBoundary';

function Boom({ crash }: { crash: boolean }) {
  if (crash) throw new Error('boom');
  return <Text testID="ok">ok</Text>;
}

describe('ErrorBoundary', () => {
  const err = jest.spyOn(console, 'error').mockImplementation(() => {});
  afterAll(() => err.mockRestore());

  it('shows the fallback when a child throws', () => {
    render(
      <ErrorBoundary resetKey="/app/antrenor">
        <Boom crash />
      </ErrorBoundary>,
    );
    expect(screen.getByTestId('error-boundary')).toBeTruthy();
  });

  it('clears itself when the route (resetKey) changes', () => {
    const { rerender } = render(
      <ErrorBoundary resetKey="/app/antrenor">
        <Boom crash />
      </ErrorBoundary>,
    );
    expect(screen.getByTestId('error-boundary')).toBeTruthy();
    rerender(
      <ErrorBoundary resetKey="/app/istoric">
        <Boom crash={false} />
      </ErrorBoundary>,
    );
    expect(screen.queryByTestId('error-boundary')).toBeNull();
    expect(screen.getByTestId('ok')).toBeTruthy();
  });
});
