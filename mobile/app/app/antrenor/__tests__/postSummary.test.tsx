// ══ POST-SUMMARY — PWA closure surfaces ═════════════════════════════════════
// The manual "Trimite si lui <nume>" (the only way a session reaches a training
// friend now), the one-shot n-of-1 narration (read once, then cleared), and the
// PR detail showing the ACHIEVED load (not the delta, which reads "0 kg" on a
// reps PR).

import { render, screen, fireEvent, act } from '@testing-library/react-native';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), replace: jest.fn(), navigate: jest.fn(), back: jest.fn(), canGoBack: () => false },
  usePathname: () => '/app/antrenor/post-summary',
  useLocalSearchParams: () => ({}),
  Redirect: () => null,
}));

jest.mock('../../../../../src/react/lib/partner', () => ({
  ...jest.requireActual('../../../../../src/react/lib/partner'),
  partnerEnabled: () => true,
  cachedFriends: () => [{ uid: 'f1', name: 'Sade' }],
  wasSentToFriend: () => false,
  sendSessionToFriend: jest.fn(() => Promise.resolve(true)),
}));

import PostSummary from '../post-summary';
import { useWorkoutStore } from '../../../../../src/react/stores/workoutStore';
import { useCoachStore } from '../../../../../src/react/stores/coachStore';
import { useOnboardingStore } from '../../../../../src/react/stores/onboardingStore';
import { sendSessionToFriend } from '../../../../../src/react/lib/partner';
import { DB } from '../../../../../src/db.js';
import { t } from '../../../../../src/i18n/index.js';

const SESSION = { title: 'Workout', meta: '', ts: 1_766_000_000_000, sets: 4, durationMin: 32, volumeKg: 2400, exercises: [] };

beforeEach(() => {
  DB.set('_devFlags', {});
  (sendSessionToFriend as jest.Mock).mockClear();
  useCoachStore.setState({ persona: 'gigica' });
  act(() => {
    useWorkoutStore.setState({ lastSession: SESSION as never, lastRating: 'normala', streak: 2, prHit: false, prData: null });
  });
});

it('sends the finished session to a friend only on tap, then reads "Trimis"', () => {
  render(<PostSummary />);
  expect(sendSessionToFriend).not.toHaveBeenCalled();
  fireEvent.press(screen.getByTestId('send-to-friend-f1'));
  expect(sendSessionToFriend).toHaveBeenCalledWith(SESSION, 'f1');
  expect(screen.getByText(t('partner.send.sent', { name: 'Sade' }))).toBeTruthy();
});

it('kcal come from the duration and the bodyweight, not from the tonnage', () => {
  useOnboardingStore.setState((s) => ({ data: { ...s.data, weight: 80 } }));
  render(<PostSummary />);
  // 3.5 MET * 80 kg * 32/60 h (2400 kg x 0.03 showed 72)
  expect(screen.getByTestId('summary-kcal')).toHaveTextContent(/149/);
});

it('a leftover n-of-1 winner is not shown (experiment off, audit R5-151)', () => {
  DB.set('dp-nof1-narration', { exercise: 'Leg Press', arm: 'volume' });
  render(<PostSummary />);
  expect(screen.queryByTestId('summary-nof1-line')).toBeNull();
});

it('shows the n-of-1 narration once and clears it (flag on)', () => {
  DB.set('_devFlags', { dp_nof1_v1: true });
  DB.set('dp-nof1-narration', { exercise: 'Leg Press', arm: 'volume' });
  const first = render(<PostSummary />);
  expect(screen.getByTestId('summary-nof1-line')).toBeTruthy();
  expect(DB.get('dp-nof1-narration')).toBeNull();
  first.unmount();
  render(<PostSummary />);
  expect(screen.queryByTestId('summary-nof1-line')).toBeNull();
});

it('the PR detail shows the achieved load, not the delta', () => {
  act(() => {
    useWorkoutStore.setState({ prHit: true, prData: { exercise: 'Leg Press', deltaKg: 0, kg: 140, type: 'reps' } });
  });
  render(<PostSummary />);
  expect(screen.getByTestId('summary-pr-detail').props.children).toBe(
    t('postSummary.prSummaryDetail', { exercise: 'Leg Press', kg: 140 }),
  );
});
