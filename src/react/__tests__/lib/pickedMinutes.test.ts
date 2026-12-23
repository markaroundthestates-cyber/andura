// dp_time_pick_one_day_v1 (founder 2026-12-23): the minutes picked on the time screen are for that day only.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dropOldPick, pickedMinutes } from '../../lib/pickedTime';
import { useWorkoutStore } from '../../stores/workoutStore';

const at = (day: number, h = 18): Date => new Date(2026, 8, 7 + day, h);
const pick = (min: number | null): void => useWorkoutStore.getState().setSessionTimeBudgetMin(min);

describe('pickedMinutes', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(at(0));
    localStorage.clear();
    useWorkoutStore.setState({ sessionTimeBudgetMin: null, sessionTimeBudgetAt: null, sessionStart: null });
  });
  afterEach(() => vi.useRealTimers());

  it('today, and no other day of the week', () => {
    pick(30);
    expect(pickedMinutes()).toBe(30);
    expect(pickedMinutes(at(1))).toBeNull();
  });
  it('picked yesterday and never trained: no limit today, and the time screen forgets it', () => {
    pick(30);
    vi.setSystemTime(at(1, 9));
    expect(pickedMinutes()).toBeNull();
    dropOldPick();
    expect(useWorkoutStore.getState().sessionTimeBudgetMin).toBeNull();
  });
  it('"no limit" and a limit taken off are no limit', () => {
    pick(null);
    expect(pickedMinutes()).toBeNull();
    pick(45);
    pick(null);
    expect(pickedMinutes()).toBeNull();
  });
  it('a finished or dropped session takes its minutes with it', () => {
    pick(45);
    useWorkoutStore.getState().discardSession();
    expect(pickedMinutes()).toBeNull();
    pick(45);
    useWorkoutStore.setState({ sessionStart: at(0).getTime() });
    useWorkoutStore.getState().finishSession({ title: 'x', meta: '', ts: at(0, 19).getTime() } as never);
    expect(pickedMinutes()).toBeNull();
  });
  it('a session that runs past midnight keeps its minutes', () => {
    vi.setSystemTime(at(0, 23));
    pick(45);
    useWorkoutStore.setState({ sessionStart: at(0, 23).getTime() });
    vi.setSystemTime(at(1, 0));
    expect(pickedMinutes()).toBe(45);
  });
  it('flag off: as before', () => {
    localStorage.setItem('_devFlags', JSON.stringify({ dp_time_pick_one_day_v1: false }));
    pick(30);
    expect(pickedMinutes(at(1))).toBe(30);
  });
});
