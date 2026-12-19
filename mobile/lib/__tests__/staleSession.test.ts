import { router } from 'expo-router';
import { closeStaleSession } from '../staleSession';
import { useWorkoutStore } from '../../../src/react/stores/workoutStore';
import { rescueAbandonedSession } from '../../../src/react/lib/abandonedSession';

jest.mock('expo-router', () => ({ router: { replace: jest.fn() } }));

const H = 3_600_000;
const MON = new Date(2026, 11, 14, 18, 0, 0).getTime();

function open(setAt: number): void {
  useWorkoutStore.setState({ sessionsHistory: [], abandonedSession: null });
  useWorkoutStore.getState().startSession(MON);
  useWorkoutStore.getState().logSet(0, { kg: 60, reps: 8, rating: 'potrivit', timestamp: setAt, engineName: 'Leg Press', exerciseName: 'Leg Press' });
}

afterEach(() => { jest.restoreAllMocks(); (router.replace as jest.Mock).mockClear(); });

it('Monday\'s open session is saved on Monday when the app comes back on Wednesday', () => {
  open(MON + H);
  jest.spyOn(Date, 'now').mockReturnValue(MON + 48 * H);
  closeStaleSession();
  expect(useWorkoutStore.getState().sessionStart).toBeNull();
  expect(router.replace).toHaveBeenCalledWith('/app/antrenor');
  rescueAbandonedSession(); // on the phone: reactBoot's installAbandonedRescue (Jest has no dynamic import here)
  expect(useWorkoutStore.getState().sessionsHistory.map((s) => s.ts)).toEqual([MON + H]);
});

it('a session with a recent set goes on', () => {
  open(MON + 5 * H);
  jest.spyOn(Date, 'now').mockReturnValue(MON + 7 * H);
  closeStaleSession();
  expect(useWorkoutStore.getState().sessionStart).toBe(MON);
  expect(router.replace).not.toHaveBeenCalled();
});
