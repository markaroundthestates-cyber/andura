// Leaving a workout (pause / cancel / save) then pressing the hardware Back must
// never land on the workout screen again: it starts a session on mount, which
// replaced the paused one (logged sets gone) or opened a ghost one after a save.
// Real expo-router stack + real screens; only the plan and the hub are stubbed.
import { act, fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { BackHandler, Text } from 'react-native';
import { router, Slot } from 'expo-router';
import Workout from '../../app/app/antrenor/workout';
import PostRpe from '../../app/app/antrenor/post-rpe';
import PostSummary from '../../app/app/antrenor/post-summary';
import { useWorkoutStore } from '../../../src/react/stores/workoutStore';
import { closeStaleSession } from '../staleSession';
import * as engineWrappers from '../../../src/react/lib/engineWrappers';

const ENGINE = 'Wide-Grip Lat Pulldown';
const PLAN = {
  workoutTitle: 'Pull',
  sessionType: 'PULL',
  estimatedDuration: 45,
  exerciseCount: 1,
  volumeKg: 1200,
  intensityMod: 'normal',
  exercises: [{ id: 'ex-1', name: 'Lat', engineName: ENGINE, sub: '', sets: 3, targetKg: 60, targetReps: 10, restSec: 90 }],
};

const store = () => useWorkoutStore.getState();
const startSpy = jest.fn();
let backHandlers: Array<() => boolean | null | undefined> = [];

async function flush(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await act(async () => {
      jest.advanceTimersByTime(50);
    });
  }
}

/** What Android does: the last subscriber that handles it wins. */
async function hardwareBack(): Promise<void> {
  act(() => {
    for (const h of [...backHandlers].reverse()) if (h()) return;
  });
  await flush();
}

function Stub({ id }: { id: string }): React.JSX.Element {
  return <Text testID={id}>{id}</Text>;
}

async function startWithOneSet(initialUrl: '/app/antrenor' | '/app/antrenor/workout-preview'): Promise<{ getPathname: () => string }> {
  const r = renderRouter(
    {
      'app/_layout': () => <Slot />,
      'app/antrenor/index': () => <Stub id="hub" />,
      'app/antrenor/workout-preview': () => <Stub id="preview" />,
      'app/antrenor/workout': Workout,
      'app/antrenor/post-rpe': PostRpe,
      'app/antrenor/post-summary': PostSummary,
    },
    { initialUrl },
  );
  if (initialUrl === '/app/antrenor') act(() => router.push('/app/antrenor/workout-preview' as never));
  act(() => router.push('/app/antrenor/workout' as never));
  await flush();
  act(() => store().logSet(0, { kg: 60, reps: 10, rating: 'potrivit', engineName: ENGINE, exerciseName: 'Lat' }));
  await flush();
  startSpy.mockClear();
  return r as unknown as { getPathname: () => string };
}

beforeEach(() => {
  backHandlers = [];
  jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, handler) => {
    backHandlers.push(handler);
    return { remove: () => { backHandlers = backHandlers.filter((h) => h !== handler); } };
  });
  jest.spyOn(engineWrappers, 'getTodayWorkout').mockResolvedValue(PLAN as never);
  const realStart = useWorkoutStore.getInitialState().startSession;
  useWorkoutStore.setState({
    ...useWorkoutStore.getInitialState(),
    startSession: (ts) => {
      startSpy(ts);
      realStart(ts);
    },
  });
});

describe.each(['/app/antrenor', '/app/antrenor/workout-preview'] as const)('Back after leaving a workout (opened from %s)', (from) => {
  it('pause: the paused session and its sets stay', async () => {
    const r = await startWithOneSet(from);
    await hardwareBack(); // opens the exit sheet
    fireEvent.press(screen.getByTestId('exit-pause'));
    await flush();
    expect(r.getPathname()).toBe('/app/antrenor');
    await hardwareBack();
    expect(r.getPathname()).not.toBe('/app/antrenor/workout');
    expect(startSpy).not.toHaveBeenCalled();
    expect(store().pausedSnapshot?.history[0]).toHaveLength(1);
  });

  it('cancel: no ghost session', async () => {
    const r = await startWithOneSet(from);
    await hardwareBack();
    fireEvent.press(screen.getByTestId('exit-discard'));
    await flush();
    await hardwareBack();
    expect(r.getPathname()).not.toBe('/app/antrenor/workout');
    expect(startSpy).not.toHaveBeenCalled();
    expect(store().sessionStart).toBeNull();
  });

  it('save: Back on the summary goes to the hub, and no ghost session follows', async () => {
    const r = await startWithOneSet(from);
    act(() => router.push('/app/antrenor/post-rpe' as never));
    await flush();
    fireEvent.press(screen.getByTestId('post-rpe-rating-normala'));
    await act(async () => {
      fireEvent.press(screen.getByTestId('post-rpe-save'));
    });
    await flush();
    expect(r.getPathname()).toBe('/app/antrenor/post-summary');
    await hardwareBack();
    expect(r.getPathname()).toBe('/app/antrenor');
    for (let i = 0; i < 3; i++) await hardwareBack();
    expect(startSpy).not.toHaveBeenCalled();
    expect(store().sessionStart).toBeNull();
    expect(store().sessionsHistory).toHaveLength(1);
  });
});

it('a session left open for days: closed on return, and Back does not start a new one', async () => {
  const r = await startWithOneSet('/app/antrenor');
  act(() => router.push('/app/antrenor/post-rpe' as never));
  await flush();
  const now = Date.now();
  const clock = jest.spyOn(Date, 'now').mockReturnValue(now + 48 * 3_600_000);
  act(() => closeStaleSession());
  await flush();
  expect(r.getPathname()).toBe('/app/antrenor');
  for (let i = 0; i < 3; i++) await hardwareBack();
  clock.mockRestore();
  expect(startSpy).not.toHaveBeenCalled();
  expect(store().sessionStart).toBeNull();
});
