// dp_pivot_main_lifts_v1 (audit R5-161/166): the goal-change proposal asks for three MAIN lifts
// near their ceiling and stuck; it counted curls and raises, and offered goal Auto the
// direction it already follows.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { getGoalPivotProposal } from '../../lib/engineWrappers';
import { useWorkoutStore } from '../../stores/workoutStore';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { useProgresStore } from '../../stores/progresStore';
import { DB } from '../../../db.js';

const DAY = 86_400_000;
const NOW = new Date(2026, 11, 21, 12).getTime();
type Lifts = Array<[string, number]>;
const ISOLATION: Lifts = [['Cable Curl', 90], ['Lateral Raises', 40], ['Leg Extension', 160]];
const MAIN: Lifts = [['Leg Press', 420], ['Lat Pulldown', 130], ['Cable Row', 130]];

/** One set of 8 of each lift a week for four weeks, the last one two days ago; `growth` a week. */
function train(lifts: Lifts, growth = 0): void {
  const sessions = [3, 2, 1, 0].map((weeksAgo) => {
    const ts = NOW - (2 + weeksAgo * 7) * DAY;
    return {
      ts, title: 's', meta: '',
      exercises: lifts.map(([ex, kg], i) => ({
        exerciseName: ex, engineName: ex,
        sets: [{ kg: kg * (1 - weeksAgo * growth), reps: 8, timestamp: ts + i * 1000 }],
      })),
    };
  });
  useWorkoutStore.setState((s) => ({ sessionsHistory: [...s.sessionsHistory, ...sessions] }) as never);
}
const off = (): void => { DB.set('_devFlags', { dp_pivot_main_lifts_v1: false }); };

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
  localStorage.clear();
  useOnboardingStore.getState().reset();
  useProgresStore.getState().reset();
  useWorkoutStore.setState({ sessionsHistory: [] } as never);
  useOnboardingStore.getState().setField('sex', 'm');
  useOnboardingStore.getState().setField('weight', 80);
  useOnboardingStore.getState().setField('goal', 'forta');
});
afterEach(() => { vi.useRealTimers(); });

describe('goal-change proposal', () => {
  it('three strong, flat isolation lifts propose nothing', () => {
    train(ISOLATION);
    expect(getGoalPivotProposal(NOW)).toBeNull();
    off();
    expect(getGoalPivotProposal(NOW)?.total).toBe(3);
  });

  it('main lifts that still grow are not stuck because a curl is flat', () => {
    train([['Cable Curl', 30]]);
    train(MAIN, 0.03);
    expect(getGoalPivotProposal(NOW)).toBeNull();
    off();
    expect(getGoalPivotProposal(NOW)).not.toBeNull();
  });

  it('three main lifts near the ceiling and flat still propose it', () => {
    train(MAIN);
    expect(getGoalPivotProposal(NOW)).toMatchObject({ total: 3, targets: ['masa', 'mentenanta'] });
  });

  it('goal Auto on maintenance: maintenance is not offered as a change', () => {
    train(MAIN);
    useOnboardingStore.getState().setField('goal', 'auto');
    localStorage.setItem('phase-override', JSON.stringify('MAINTENANCE'));
    expect(getGoalPivotProposal(NOW)?.targets).toEqual(['masa']);
    off();
    expect(getGoalPivotProposal(NOW)?.targets).toEqual(['masa', 'mentenanta']);
  });
});
