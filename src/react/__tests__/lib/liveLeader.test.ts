// Founder 2026-12-22: whoever starts the shared session leads. What he replaces is
// replaced for a guest on the same exercise, with the guest's own weights; his own
// variant, a lift he started and a lift he may not do stay out of it.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { DB } from '../../../db.js';
import { followLeaderSwaps, hostSwaps, keepLiveSlots } from '../../lib/liveLeader';
import { composeLivePlan, canDoExercise } from '../../lib/livePlan';
import { buildSwappedExercise } from '../../lib/scheduleAdapterAggregate';
import { getExerciseMetadata } from '../../../engine/exerciseLibrary.js';
import { setMissingEquipmentExercises } from '../../../engine/schedule/scheduleAdapter.js';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { toast } from '../../lib/toast';
import { keptSessionList } from '../../lib/sessionLimits';
import { useWorkoutStore } from '../../stores/workoutStore';
import type { PlannedExercise } from '../../lib/engineWrappers';
import type { SlotSwap } from '../../lib/liveSession';

const SQUAT = 'Barbell Back Squat (High Bar)';
const guestPlan = (...names: string[]): readonly PlannedExercise[] =>
  composeLivePlan({ host: 'h', hostName: 'Ana', title: 'W', startedAt: 1, exercises: names.map((engineName) => ({ engineName, sets: 4 })) }).exercises;
const names = (l: readonly PlannedExercise[]) => l.map((e) => e.engineName);
const refuse = (...p: string[]) => useOnboardingStore.setState((s) => ({ data: { ...s.data, refusedPatterns: p } }) as never);
/** The guest replaces the slot himself, as useWorkoutSwap does. */
const own = (list: readonly PlannedExercise[], i: number, name: string) =>
  keepLiveSlots(list, list.map((e, k) => (k === i ? buildSwappedExercise(name, k, '', e.sets) : e)));

const swapExercise = vi.fn();
function follow(list: readonly PlannedExercise[], swaps: SlotSwap[], over: { history?: Record<number, unknown[]>; blocked?: boolean } = {}): readonly PlannedExercise[] {
  let out = list;
  const changed = followLeaderSwaps('Ana', swaps, { list, safeExIdx: 0, history: over.history ?? {}, dropped: {} }, over.blocked ?? false, {
    setExercises: (fn) => { out = fn(out)!; },
    swapExercise,
  });
  expect(changed).toBe(out !== list);
  return out;
}

beforeEach(() => {
  localStorage.clear();
  DB.set('logs', []);
  DB.set('pain-cdl', []);
  setMissingEquipmentExercises([]);
  refuse();
  toast.clear();
  swapExercise.mockClear();
});

describe('the host replaces an exercise', () => {
  it('same exercise here: replaced, in the same slot, with MY weights and MY sets', () => {
    const day = (d: number) => Date.now() - d * 86_400_000;
    DB.set('logs', [3, 6, 10].flatMap((d) => [0, 1, 2].map((k) => ({
      date: new Date(day(d)).toISOString().slice(0, 10), ex: 'Leg Extension', w: 35, kg: 35, set: k + 1, sets: 1, reps: '10', ts: day(d) + k, session: day(d), rpe: 7.5,
    }))));
    const out = follow(guestPlan('Leg Press', 'Leg Curl'), [{ of: 'Leg Press', to: 'Leg Extension' }]);
    expect(names(out)).toEqual(['Leg Extension', 'Leg Curl']);
    expect(out[0]).toMatchObject({ liveOf: 'Leg Press', sets: 4 });
    expect(out[0]!.targetKg).toBe(buildSwappedExercise('Leg Extension', 0, '', 4).targetKg);
    expect(out[0]!.targetKg).toBeGreaterThan(25);
    expect(out[0]!.targetKg).toBeLessThan(45);
    expect(swapExercise).toHaveBeenCalledWith(0, expect.objectContaining({ engineName: 'Leg Extension' }));
    expect(toast.getSnapshot()).toHaveLength(1);
  });

  it('answered once: the same state at the next poll changes nothing', () => {
    const swaps = [{ of: 'Leg Press', to: 'Leg Extension' }];
    const out = follow(guestPlan('Leg Press', 'Leg Curl'), swaps);
    expect(follow(out, swaps)).toBe(out);
  });

  it('my own variant stays, whatever he does next', () => {
    let list = own(guestPlan('Leg Press', 'Leg Curl'), 0, 'Reverse Hack Squat');
    for (const to of ['Leg Extension', 'Leg Press', 'Leg Extension']) list = follow(list, [{ of: 'Leg Press', to }]);
    expect(names(list)).toEqual(['Reverse Hack Squat', 'Leg Curl']);
    expect(list[0]!.liveOf).toBe('Leg Press');
    expect(swapExercise).not.toHaveBeenCalled();
  });

  it('the alternative I joined with is my variant too (host squat, guest something else)', () => {
    refuse('squat');
    const list = guestPlan(SQUAT, 'Leg Curl');
    expect(names(list)).not.toContain(SQUAT);
    expect(names(follow(list, [{ of: SQUAT, to: 'Leg Extension' }]))).toEqual(names(list));
  });

  it('sets already logged: I finish mine, also after he changes again; a set waiting for its rating waits', () => {
    const list = guestPlan('Leg Press', 'Leg Curl');
    let out = follow(list, [{ of: 'Leg Press', to: 'Leg Extension' }], { history: { 0: [{}] } });
    expect(names(out)).toEqual(['Leg Press', 'Leg Curl']);
    out = follow(out, [{ of: 'Leg Press', to: 'Reverse Hack Squat' }], { history: { 0: [{}] } });
    expect(names(out)).toEqual(['Leg Press', 'Leg Curl']);
    expect(follow(list, [{ of: 'Leg Press', to: 'Leg Extension' }], { blocked: true })).toBe(list);
  });

  it('back to the original: back here too', () => {
    const out = follow(guestPlan('Leg Press', 'Leg Curl'), [{ of: 'Leg Press', to: 'Leg Extension' }]);
    expect(names(follow(out, [{ of: 'Leg Press', to: 'Leg Press' }]))).toEqual(['Leg Press', 'Leg Curl']);
  });

  it('a chain: he changes his mind again, so do I', () => {
    const out = follow(guestPlan('Leg Press', 'Leg Curl'), [{ of: 'Leg Press', to: 'Leg Extension' }]);
    expect(names(follow(out, [{ of: 'Leg Press', to: 'Reverse Hack Squat' }]))).toEqual(['Reverse Hack Squat', 'Leg Curl']);
  });
});

describe('what the guest may not do', () => {
  const forbid: Array<[string, () => void]> = [
    ['refused movement', () => refuse('squat')],
    ['reported pain', () => DB.set('pain-cdl', [{ type: 'pain', region: 'lombar', intensity: 3, ts: Date.now() }])],
    ['his "Nu pot face asta" list', () => setMissingEquipmentExercises([SQUAT])],
  ];
  it.each(forbid)('%s: his own alternative, never the lift', (_n, limit) => {
    const list = guestPlan('Leg Press', 'Leg Curl');
    limit();
    expect(canDoExercise(SQUAT)).toBe(false);
    const out = follow(list, [{ of: 'Leg Press', to: SQUAT }]);
    expect(out[0]!.engineName).not.toBe(SQUAT);
    expect(out[0]!.engineName).not.toBe('Leg Press');
    expect(canDoExercise(out[0]!.engineName!)).toBe(true);
    expect(out[0]).toMatchObject({ liveOf: 'Leg Press' });
    expect(out[0]!.swapReason).toBeTruthy();
    // The host goes back: the stand-in was not my choice, so I go back with him.
    expect(names(follow(out, [{ of: 'Leg Press', to: 'Leg Press' }]))).toEqual(['Leg Press', 'Leg Curl']);
  });

  it('a lift my own plan would not give me (dp_lift_access_v1): my best alternative, on his slot', () => {
    const data = useOnboardingStore.getState().data;
    useOnboardingStore.setState((s) => ({ data: { ...s.data, experience: 'incepator', age: 66, sex: 'm', weight: 80, height: 176 } }) as never);
    const to = (from: string, lift: string) => follow(guestPlan(from, 'Leg Extension'), [{ of: from, to: lift }])[0]!;
    for (const [from, lift, muscle] of [['Lat Pulldown', 'Weighted Pull-up', 'spate'], ['Leg Curl', 'Nordic Hamstring Curl', 'picioare-hamstrings'],
      ['Overhead Press', 'Behind-the-Neck Press', 'umeri'], ['Pushdown', 'Bench Dip', 'triceps']] as const) {
      const mine = to(from, lift);
      expect(mine.engineName, lift).not.toBe(lift);
      expect(getExerciseMetadata(mine.engineName!)?.muscle_target_primary, lift).toBe(muscle);
      expect(mine).toMatchObject({ liveOf: from, liveHostEx: lift, liveStandIn: true });
    }
    localStorage.setItem('_devFlags', JSON.stringify({ dp_lift_access_v1: false }));
    expect(to('Leg Curl', 'Nordic Hamstring Curl').engineName).toBe('Nordic Hamstring Curl');
    useOnboardingStore.setState({ data } as never);
  });

  it('his swap at a home with a bar: my alternative needs no machine there', () => {
    const data = useOnboardingStore.getState().data;
    useOnboardingStore.setState((s) => ({ data: { ...s.data, experience: 'intermediar', age: 30, sex: 'm', weight: 80, height: 176 } }) as never);
    DB.set('pain-cdl', [{ type: 'pain', region: 'umar-drept', intensity: 2, ts: Date.now() }]);
    const swap = (...day: string[]) => follow(guestPlan(...day), [{ of: day[0]!, to: 'Flat Barbell Bench' }])[0]!.engineName;
    expect(swap('Hip Thrust', 'Barbell Row', 'EZ-bar Preacher Curl')).toBe('Push-up');
    expect(swap('Hip Thrust', 'Barbell Row', 'Cable Curl')).toBe('Flat Chest Press Machine');
    // A cable I put in myself says nothing about his room.
    const list = own(guestPlan('Hip Thrust', 'Barbell Row', 'EZ-bar Preacher Curl'), 2, 'Cable Curl');
    expect(follow(list, [{ of: 'Hip Thrust', to: 'Flat Barbell Bench' }])[0]!.engineName).toBe('Push-up');
    useOnboardingStore.setState({ data } as never);
  });

  it('a lift this app does not know cannot be checked: what I had stays', () => {
    const list = guestPlan('Leg Press', 'Leg Curl');
    expect(names(follow(list, [{ of: 'Leg Press', to: 'Some Lift From A Newer App' }]))).toEqual(['Leg Press', 'Leg Curl']);
    expect(swapExercise).not.toHaveBeenCalled();
  });

  it('a lift already in my session is not given twice', () => {
    const out = follow(own(guestPlan('Leg Press', 'Lat Pulldown'), 1, 'Leg Extension'), [{ of: 'Leg Press', to: 'Leg Extension' }]);
    expect(names(out).filter((n) => n === 'Leg Extension')).toHaveLength(1);
  });
});

describe('the slot survives a replacement', () => {
  const plan = ['Leg Press', 'Leg Curl'].map((n, i) => buildSwappedExercise(n, i, '', 3));

  it('nothing replaced: nothing to send; a chain and the way back name the same slot', () => {
    expect(hostSwaps(plan)).toEqual([]);
    const c = own(own(plan, 0, 'Leg Extension'), 0, 'Reverse Hack Squat');
    expect(hostSwaps(c)).toEqual([{ of: 'Leg Press', to: 'Reverse Hack Squat' }]);
    expect(hostSwaps(keepLiveSlots(c, [plan[0]!, c[1]!]))).toEqual([{ of: 'Leg Press', to: 'Leg Press' }]);
  });

  it('a replacement made by a pain report mid-session keeps its slot', () => {
    useWorkoutStore.setState({ sessionStart: 5, history: {}, sessionExercises: { sessionStart: 5, list: [buildSwappedExercise('Romanian Deadlift', 0, '', 3)] } });
    DB.set('pain-cdl', [{ type: 'pain', region: 'lombar', intensity: 3, ts: Date.now() }]);
    const [ex] = keptSessionList()!;
    expect(ex!.engineName).not.toBe('Romanian Deadlift');
    expect(ex!.liveOf).toBe('Romanian Deadlift');
    useWorkoutStore.setState({ sessionStart: null, sessionExercises: null });
  });

  it('flag off: no slot marks, nothing sent', () => {
    localStorage.setItem('_devFlags', JSON.stringify({ live_leader_v1: false }));
    expect(hostSwaps(own(plan, 0, 'Leg Extension'))).toEqual([]);
  });
});
