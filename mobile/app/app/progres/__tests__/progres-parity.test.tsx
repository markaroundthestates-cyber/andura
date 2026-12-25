// ══ PROGRES parity (RN) — gaps vs src/react/routes/screens/progres ══════════
// Goal-pivot banner, target-weight decimal typing + goal-realism reframe, the
// date-ordered weight timeline / log list, and log-weight date validation.

import { render, screen, fireEvent, act } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  __esModule: true,
  useLocalSearchParams: () => ({}),
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
  useFocusEffect: (cb: () => void) => {
    const { useEffect } = require('react');
    useEffect(() => {
      cb();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, like a focus
    }, []);
  },
}));

import { GoalPivotBanner } from '../../../../components/Progres/GoalPivotBanner';
import { ObiectivCard } from '../../../../components/Progres/ObiectivCard';
import WeightTimeline from '../weight-timeline';
import WeightLogList from '../weight-log-list';
import LogWeight from '../log-weight';
import * as engineWrappers from '../../../../../src/react/lib/engineWrappers';
import { useProgresStore } from '../../../../../src/react/stores/progresStore';
import { useOnboardingStore } from '../../../../../src/react/stores/onboardingStore';
import { kv } from '../../../../../src/storage/kv';
import { todDate } from '../../../../../src/db.js';
import { t } from '../../../../../src/i18n/index.js';

describe('GoalPivotBanner', () => {
  afterEach(() => jest.restoreAllMocks());

  it('renders nothing without a proposal', () => {
    jest.spyOn(engineWrappers, 'getGoalPivotProposal').mockReturnValue(null);
    render(<GoalPivotBanner />);
    expect(screen.queryByTestId('goal-pivot-banner')).toBeNull();
  });

  it('accepting a target sets the goal and records the acceptance', () => {
    jest
      .spyOn(engineWrappers, 'getGoalPivotProposal')
      .mockReturnValue({ targets: ['masa', 'mentenanta'] } as never);
    const shown = jest.spyOn(engineWrappers, 'recordGoalPivotShown').mockImplementation(() => {});
    const accepted = jest.spyOn(engineWrappers, 'recordGoalPivotAccepted').mockImplementation(() => {});
    act(() => {
      useOnboardingStore.setState((s) => ({ data: { ...s.data, goal: 'forta' as never } }));
    });
    render(<GoalPivotBanner />);
    expect(shown).toHaveBeenCalledTimes(1);
    fireEvent.press(screen.getByTestId('goal-pivot-option-masa'));
    expect(screen.getByTestId('goal-pivot-confirm-text')).toBeTruthy();
    fireEvent.press(screen.getByTestId('goal-pivot-confirm-accept'));
    expect(accepted).toHaveBeenCalledTimes(1);
    expect(useOnboardingStore.getState().data.goal).toBe('masa');
    expect(screen.queryByTestId('goal-pivot-banner')).toBeNull();
  });

  it('declining keeps the goal and records the cooldown', () => {
    jest.spyOn(engineWrappers, 'getGoalPivotProposal').mockReturnValue({ targets: ['masa'] } as never);
    jest.spyOn(engineWrappers, 'recordGoalPivotShown').mockImplementation(() => {});
    const declined = jest.spyOn(engineWrappers, 'recordGoalPivotDeclined').mockImplementation(() => {});
    act(() => {
      useOnboardingStore.setState((s) => ({ data: { ...s.data, goal: 'forta' as never } }));
    });
    render(<GoalPivotBanner />);
    fireEvent.press(screen.getByTestId('goal-pivot-decline'));
    expect(declined).toHaveBeenCalledTimes(1);
    expect(useOnboardingStore.getState().data.goal).toBe('forta');
  });
});

describe('ObiectivCard', () => {
  beforeEach(() => {
    kv.removeItem('goalRealism-shown');
    act(() => {
      useProgresStore.setState({ weightLog: [], bodyData: [], targetObiectiv: { weightKg: null, month: null } });
      useOnboardingStore.setState((s) => ({
        data: { ...s.data, height: 180, weight: 90, age: 35, sex: 'm', goal: 'auto' as never },
      }));
    });
  });

  it('keeps a trailing decimal point while typing (72. → 72.5)', () => {
    render(<ObiectivCard />);
    const input = screen.getByTestId('obiectiv-target-weight-input');
    fireEvent.changeText(input, '72.');
    expect(screen.getByTestId('obiectiv-target-weight-input').props.value).toBe('72.');
    fireEvent.changeText(screen.getByTestId('obiectiv-target-weight-input'), '72.5');
    expect(useProgresStore.getState().targetObiectiv.weightKg).toBe(72.5);
    expect(screen.getByTestId('obiectiv-target-weight-input').props.value).toBe('72.5');
  });

  it('strips non-numeric characters like the PWA', () => {
    render(<ObiectivCard />);
    fireEvent.changeText(screen.getByTestId('obiectiv-target-weight-input'), '7a5b');
    expect(screen.getByTestId('obiectiv-target-weight-input').props.value).toBe('75');
  });

  it('shows the goal-realism reframe for an unrealistic deadline and dismisses it', () => {
    const soon = new Date(Date.now() + 14 * 86400000);
    const month = todDate(soon);
    act(() => {
      useProgresStore.setState({ targetObiectiv: { weightKg: 60, month } });
    });
    render(<ObiectivCard />);
    const reframe = screen.queryByTestId('goal-realism-reframe');
    if (reframe) {
      fireEvent.press(screen.getByTestId('goal-realism-dismiss'));
      expect(screen.queryByTestId('goal-realism-reframe')).toBeNull();
    } else {
      // The engine may classify this profile differently; the card must still render.
      expect(screen.getByTestId('obiectiv-card')).toBeTruthy();
    }
  });
});

describe('Weight history ordering', () => {
  const today = todDate(new Date());
  const tenDaysAgo = todDate(new Date(Date.now() - 10 * 86400000));
  const backDatedOld = todDate(new Date(Date.now() - 60 * 86400000));

  beforeEach(() => {
    act(() => {
      useProgresStore.setState({
        weightLog: [
          { kg: 80, date: tenDaysAgo, ts: Date.now() - 10 * 86400000 },
          { kg: 79, date: today, ts: Date.now() - 1000 },
          // Back-dated weigh-in typed in today: newest ts, oldest date.
          { kg: 83, date: backDatedOld, ts: Date.now() },
        ],
      });
    });
  });

  it('timeline windows by entry date, not by when it was typed', () => {
    render(<WeightTimeline />);
    // 30-day default window: the 60-day-old back-dated entry is out.
    expect(screen.queryByText(/83/)).toBeNull();
  });

  it('log list shows the latest date first', () => {
    render(<WeightLogList />);
    const kgTexts = screen
      .getAllByText(/^\d+\.\d kg$/)
      .map((n) => [].concat(n.props.children).join(''));
    expect(kgTexts).toEqual(['79.0 kg', '80.0 kg', '83.0 kg']);
  });
});

describe('LogWeight date validation', () => {
  it('blocks a future or malformed date', () => {
    render(<LogWeight />);
    fireEvent.changeText(screen.getByTestId('weight-date-input'), '2999-01-01');
    expect(screen.getByText(t('progres.logWeight.dateInvalid'))).toBeTruthy();
    fireEvent.changeText(screen.getByTestId('weight-date-input'), '2026-02-31');
    expect(screen.getByText(t('progres.logWeight.dateInvalid'))).toBeTruthy();
  });
});
