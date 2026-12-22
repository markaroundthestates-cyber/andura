import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

// Invented pack with a Signature (cut shape) + emblem; no pack = the standard theme.
jest.mock('../../lib/skins/packs', () => {
  const img = { src: 7, x: 0, y: 0, width: 100, height: 100 };
  const palette = {
    background: '#05070c', surface: '#101622', surface2: '#243046', text: '#ffffff', textMuted: '#8a90a0',
    line: '#50607a', accent: '#3355ff', accentText: '#ffffff', success: '#22aa55', warning: '#cc8800', danger: '#aa2233',
  };
  return {
    PACKS: {
      sig: {
        id: 'sig', name: 'sig', palette, images: { face: img }, decor: [],
        layers: { home: ['face'], rest: ['face'], win: ['face'], pr: ['face'], avatar: ['face'], emblem: ['face'] },
        pr: { title: 'X', tracks: [] },
        signature: {
          accent: '#ff655e', background: '#13080d', surface: '#391319', onAccent: '#100d12', radius: 4, shape: 'cut', title: 'condensed',
          recovery: { fresh: '#64efaf', easing: '#ffca62', loaded: '#ff8079' },
        },
      },
    },
  };
});

import { kv } from '../../../src/storage/kv';
import { DEV_FLAGS_KEY } from '../../../src/util/featureFlags.js';
import { useSkinStore } from '../../lib/skins/skinStore';
import { SetLogInput } from '../Workout/SetLogInput';
import { SetRatingButtons } from '../Workout/SetRatingButtons';
import { ExerciseActionsRow } from '../Workout/ExerciseActionsRow';
import { RestOverlay } from '../Workout/RestOverlay';
import { TransitionScreen } from '../Workout/TransitionScreen';
import { SessionTimer } from '../Workout/SessionTimer';
import { ExitConfirmSheet } from '../Workout/ExitConfirmSheet';
import { SetHistoryChips } from '../Workout/SetHistoryChips';

const hidden = { includeHiddenElements: true };
const style = (id: string) => StyleSheet.flatten(screen.getByTestId(id).props.style) ?? {};
const useSig = () => act(() => useSkinStore.getState().pick('sig'));

beforeEach(() => {
  kv.setItem(DEV_FLAGS_KEY, JSON.stringify({ theme_engine_v1: true, classic_gym_look_v1: false }));
  useSkinStore.setState({ id: null, mode: 'full' });
});

function logInput(onLog = jest.fn(), onKg = jest.fn()) {
  return <SetLogInput kg={30} reps={10} targetKg={30} targetReps={10} mode="tinta" onLog={onLog} onKgChange={onKg} onRepsChange={jest.fn()} />;
}

describe('workout in the standard theme (no Signature)', () => {
  it('the set log keeps the Pulse steppers and card', () => {
    render(logInput());
    expect(style('setlog-tinta-kg-minus')).toMatchObject({ width: 40, height: 36 });
    expect(style('setlog-tinta-kg-input')).toMatchObject({ fontSize: 22 });
    expect(screen.queryByTestId('setlog-tinta-body')).toBeNull();
  });

  it('the header has no crest and 44 dp buttons', () => {
    render(<SessionTimer exerciseName="Curl" exIdx={0} totalExercises={4} sessionStart={null} onExit={jest.fn()} />);
    expect(screen.queryByTestId('workout-crest', hidden)).toBeNull();
    expect(style('workout-exit-trigger')).toMatchObject({ minHeight: 44 });
  });
});

describe('workout in a Signature pack', () => {
  it('Complete set logs once, steppers are 48 dp and still step the load', () => {
    useSig();
    const onLog = jest.fn();
    const onKg = jest.fn();
    render(logInput(onLog, onKg));
    expect(screen.getByTestId('setlog-tinta-body')).toBeTruthy();
    expect(style('setlog-tinta-kg-minus')).toMatchObject({ height: 48 });
    expect(style('setlog-tinta-kg-input')).toMatchObject({ fontSize: 43 });
    fireEvent.press(screen.getByTestId('setlog-tinta-kg-plus'));
    expect(onKg).toHaveBeenCalledWith(30.5);
    fireEvent.press(screen.getByTestId('setlog-tinta-log-btn'));
    expect(onLog).toHaveBeenCalledTimes(1);
  });

  it('Complete set stays disabled without reps', () => {
    useSig();
    const onLog = jest.fn();
    render(<SetLogInput kg={30} reps={0} mode="tinta" onLog={onLog} onKgChange={jest.fn()} onRepsChange={jest.fn()} />);
    fireEvent.press(screen.getByTestId('setlog-tinta-log-btn'));
    expect(onLog).not.toHaveBeenCalled();
  });

  it('the rating buttons rate and reach 48 dp', () => {
    useSig();
    const onRate = jest.fn();
    render(<SetRatingButtons onRate={onRate} />);
    expect(style('setrating-greu')).toMatchObject({ minHeight: 48 });
    fireEvent.press(screen.getByTestId('setrating-greu'));
    expect(onRate).toHaveBeenCalledWith('greu');
  });

  it('Busy / Missing / Refuse keep their actions and their disabled state', () => {
    useSig();
    const onOcupat = jest.fn();
    const { rerender } = render(<ExerciseActionsRow onOcupat={onOcupat} onLipsa={jest.fn()} onNuVreau={jest.fn()} />);
    fireEvent.press(screen.getByTestId('wv2-ex-action-ocupat'));
    expect(onOcupat).toHaveBeenCalledTimes(1);
    rerender(<ExerciseActionsRow onOcupat={onOcupat} onLipsa={jest.fn()} onNuVreau={jest.fn()} disabled />);
    fireEvent.press(screen.getByTestId('wv2-ex-action-ocupat'));
    expect(onOcupat).toHaveBeenCalledTimes(1);
  });

  it('rest: Skip works and is a 48 dp target', () => {
    useSig();
    const onSkip = jest.fn();
    render(<RestOverlay countdownSec={40} initialRestSec={90} onSkip={onSkip} currentExerciseName="Curl" nextSetKg={30} nextSetReps={10} />);
    expect(style('rest-skip')).toMatchObject({ minHeight: 48 });
    expect(screen.getByTestId('rest-next-set')).toBeTruthy();
    fireEvent.press(screen.getByTestId('rest-skip'));
    expect(onSkip).toHaveBeenCalledTimes(1);
  });

  it('transition names the next exercise in the display face', () => {
    useSig();
    render(<TransitionScreen nextExerciseName="Incline Curl" coachLine="Go" />);
    expect(screen.getByTestId('transition-next-name')).toHaveTextContent('Incline Curl');
    expect(style('transition-next-name')).toMatchObject({ fontSize: 34, textTransform: 'uppercase' });
  });

  it('header: the crest is decoration (hidden, untouchable), the menu still opens', () => {
    useSig();
    const onMenu = jest.fn();
    render(<SessionTimer exerciseName="Curl" exIdx={0} totalExercises={4} sessionStart={null} onExit={jest.fn()} onMenuOpenChange={onMenu} />);
    expect(screen.queryByTestId('workout-crest')).toBeNull();
    const crest = screen.getByTestId('workout-crest', hidden);
    expect(crest.props.pointerEvents).toBe('none');
    expect(style('workout-menu-trigger')).toMatchObject({ minHeight: 48 });
    fireEvent.press(screen.getByTestId('workout-menu-trigger'));
    expect(onMenu).toHaveBeenCalledWith(true);
    expect(screen.getByTestId('workout-menu-finish-early')).toBeTruthy();
  });

  it('exit sheet: every choice still reaches the session, at 48 dp', () => {
    useSig();
    const onChoose = jest.fn();
    render(<ExitConfirmSheet open exIdx={1} totalExercises={4} onChoose={onChoose} />);
    for (const [id, action] of [['exit-continue', 'continue'], ['exit-pause', 'pause'], ['exit-finish-early', 'finish-early'], ['exit-discard', 'discard']] as const) {
      expect(style(id)).toMatchObject({ minHeight: 48 });
      fireEvent.press(screen.getByTestId(id));
      expect(onChoose).toHaveBeenLastCalledWith(action);
    }
  });

  it('a logged set chip is still tappable to edit', () => {
    useSig();
    const onEdit = jest.fn();
    render(
      <SetHistoryChips
        totalSets={3}
        loggedSets={[{ kg: 30, reps: 9, rating: 'potrivit' } as never]}
        currentSetIdx={1}
        isBodyweight={false}
        onEditDone={onEdit}
      />,
    );
    fireEvent.press(screen.getByTestId('set-history-0'));
    expect(onEdit).toHaveBeenCalledWith(0);
  });
});
