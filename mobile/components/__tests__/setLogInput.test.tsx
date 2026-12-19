// ══ SET LOG INPUT — timed / carry set seconds check (PWA parity) ════════════
// A hold or carry is logged in seconds (1-3600); outside that range the PWA
// shows the inline setLog.secondsError alert under the seconds tile.

import { render, screen } from '@testing-library/react-native';
import { SetLogInput } from '../Workout/SetLogInput';
import { t } from '../../../src/i18n/index.js';

const noop = (): void => {};

function renderTimed(durationSec: number, metricType: 'time' | 'carry' = 'time') {
  return render(
    <SetLogInput
      kg={metricType === 'carry' ? 24 : 0}
      reps={0}
      onKgChange={noop}
      onRepsChange={noop}
      mode="tinta"
      metricType={metricType}
      durationSec={durationSec}
      onDurationChange={noop}
      targetSec={45}
      onLog={noop}
    />,
  );
}

describe('SetLogInput — seconds range alert', () => {
  it('no alert for a valid hold', () => {
    renderTimed(45);
    expect(screen.queryByTestId('setlog-seconds-error')).toBeNull();
  });

  it('alerts on 0 s and on more than an hour', () => {
    const { unmount } = renderTimed(0);
    expect(screen.getByTestId('setlog-seconds-error')).toBeTruthy();
    expect(screen.getByText(t('setLog.secondsError'))).toBeTruthy();
    unmount();
    renderTimed(3601, 'carry');
    expect(screen.getByTestId('setlog-seconds-error')).toBeTruthy();
  });
});
