// ══ useWorkoutSwap — BUSY swap must NOT count as a taste refusal ═══════════
// §C6 audit fix verify. The pick-list is entered from TWO reasons: the taste
// "Nu vreau" path AND the equipment-busy "Ocupat" fallback. handlePickRow used
// to incrementRefusal() on EVERY manual pick, so a busy swap wrote the {n,ts}
// that getRefusalPenalties turns into a ~10-day soft compose-demote — "the
// machine was busy once" made the coach stop programming the exercise. The fix
// threads a `reason` on the pick-sheet and increments the counter ONLY on the
// taste-refusal path. Uses the REAL refusal-counter storage (localStorage) so
// the assertion proves the persisted penalty is/ isn't written.

import { useState } from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';

import { useWorkoutSwap, type UseWorkoutSwapArgs } from '../useWorkoutSwap';
import { getRefusalCounter, isEquipmentMissingExercise } from '../../../../../../engine/schedule/scheduleAdapter.js';
import type { PlannedExercise } from '../../../../../lib/engineWrappers';
import { followPartnerOrder, slotName } from '../../../../../lib/liveOrder';
import { toast } from '../../../../../lib/toast';
import { useWorkoutStore } from '../../../../../stores/workoutStore';

// A real CORE_AUTO chest exercise so resolveSwapPickList returns a populated list.
const ENGINE_NAME = 'Flat Barbell Bench';

function makeExercise(): PlannedExercise {
  return {
    id: 'ex-0',
    name: 'Impins la piept cu bara',
    engineName: ENGINE_NAME,
    sets: 3,
    targetReps: 8,
    targetKg: 60,
    restSec: 120,
  } as PlannedExercise;
}

function makeArgs(overrides: Partial<UseWorkoutSwapArgs> = {}): UseWorkoutSwapArgs {
  const current = makeExercise();
  return {
    exercises: [current],
    safeExIdx: 0,
    currentExercise: current,
    refusalTriedByEx: {},
    markRefusalTried: vi.fn(),
    swapExercise: vi.fn(),
    dropExercise: vi.fn(),
    deferExercise: vi.fn(),
    setExercises: vi.fn(),
    currentSetIdx: 0,
    bumpActivity: vi.fn(),
    advanceOrFinish: vi.fn(),
    navigate: vi.fn(),
    ...overrides,
  };
}

beforeEach(() => {
  localStorage.clear();
  useWorkoutStore.setState({ history: {}, liveSession: null });
});

describe('useWorkoutSwap — busy swap does not touch the refusal counter', () => {
  it('busy "Ocupat" fallback → pick → incrementRefusal NOT called (no penalty written)', () => {
    // Single-exercise session → handleOcupat has nothing to defer behind, so it
    // falls back to the swap pick-list with reason 'busy'.
    const { result } = renderHook(() => useWorkoutSwap(makeArgs()));

    act(() => {
      result.current.handleOcupat();
    });
    expect(result.current.pickSheet.open).toBe(true);
    expect(result.current.pickSheet.reason).toBe('busy');
    const row = result.current.pickSheet.rows[0]!;
    expect(row).toBeTruthy();

    act(() => {
      result.current.handlePickRow(row);
    });

    // The HARD blocker must NOT write a refusal penalty for the original.
    expect(getRefusalCounter()[ENGINE_NAME]).toBeUndefined();
  });

  it('taste "Nu vreau" → pick → incrementRefusal IS called (penalty written)', () => {
    const { result } = renderHook(() => useWorkoutSwap(makeArgs()));

    act(() => {
      result.current.handleNuVreau();
    });
    expect(result.current.pickSheet.open).toBe(true);
    expect(result.current.pickSheet.reason).toBe('refusal');
    const row = result.current.pickSheet.rows[0]!;
    expect(row).toBeTruthy();

    act(() => {
      result.current.handlePickRow(row);
    });

    // The taste refusal DOES write the penalty for the original.
    expect(getRefusalCounter()[ENGINE_NAME]).toBe(1);
  });
});

// ── (b1) 3-refusal permanent-exclude prompt (dp_refusal_permanent_prompt_v1) ──
// After 3 TASTE "Nu vreau" refusals of the same exercise, offer a permanent
// exclude. The HARD promotion (taste → equipment-missing) happens ONLY on the
// user's explicit YES (never silent, §C6). A busy swap never counts.
describe('useWorkoutSwap — 3-refusal permanent-exclude prompt (b1)', () => {
  function refuseOnce(result: { current: ReturnType<typeof useWorkoutSwap> }): void {
    act(() => { result.current.handleNuVreau(); });
    const row = result.current.pickSheet.rows[0]!;
    act(() => { result.current.handlePickRow(row); });
  }

  it('flag ON: the 3rd "Nu vreau" of the same exercise opens the permanent-exclude prompt', () => {
    const { result } = renderHook(() => useWorkoutSwap(makeArgs()));
    refuseOnce(result);
    expect(result.current.permanentPrompt.open).toBe(false);
    refuseOnce(result);
    expect(result.current.permanentPrompt.open).toBe(false);
    refuseOnce(result);
    expect(result.current.permanentPrompt.open).toBe(true);
    expect(result.current.permanentPrompt.engineName).toBe(ENGINE_NAME);
  });

  it('YES → hard-excludes the exercise + resets the counter (taste→equipment only on consent)', () => {
    const { result } = renderHook(() => useWorkoutSwap(makeArgs()));
    refuseOnce(result); refuseOnce(result); refuseOnce(result);
    expect(result.current.permanentPrompt.open).toBe(true);
    act(() => { result.current.handleConfirmPermanent(); });
    expect(isEquipmentMissingExercise(ENGINE_NAME)).toBe(true);
    expect(getRefusalCounter()[ENGINE_NAME]).toBeUndefined();
    expect(result.current.permanentPrompt.open).toBe(false);
  });

  it('NO → keeps it in rotation (NOT excluded), still closes the prompt', () => {
    const { result } = renderHook(() => useWorkoutSwap(makeArgs()));
    refuseOnce(result); refuseOnce(result); refuseOnce(result);
    act(() => { result.current.handleCancelPermanent(); });
    expect(isEquipmentMissingExercise(ENGINE_NAME)).toBe(false);
    expect(result.current.permanentPrompt.open).toBe(false);
  });

  it('flag OFF: no prompt even after 3 refusals (byte-identical legacy)', () => {
    localStorage.setItem('_devFlags', JSON.stringify({ dp_refusal_permanent_prompt_v1: false }));
    const { result } = renderHook(() => useWorkoutSwap(makeArgs()));
    refuseOnce(result); refuseOnce(result); refuseOnce(result);
    expect(result.current.permanentPrompt.open).toBe(false);
    expect(isEquipmentMissingExercise(ENGINE_NAME)).toBe(false);
  });

  it('busy "Ocupat" never triggers the prompt (taste != equipment, never counts)', () => {
    const { result } = renderHook(() => useWorkoutSwap(makeArgs()));
    for (let i = 0; i < 3; i++) {
      act(() => { result.current.handleOcupat(); });
      const row = result.current.pickSheet.rows[0]!;
      act(() => { result.current.handlePickRow(row); });
    }
    expect(result.current.permanentPrompt.open).toBe(false);
    expect(getRefusalCounter()[ENGINE_NAME]).toBeUndefined();
  });
});

// dp_session_back_load_v1 — "missing" replaces by itself, so it never builds an unsafe day.
describe('useWorkoutSwap — missing equipment keeps the day safe', () => {
  it.each([
    ['the third heavy lift of the day', ['Flat Barbell Bench', 'Chest-Supported Row', 'Barbell Back Squat (High Bar)', 'Romanian Deadlift'], 'Barbell Row'],
    ['the bar bench after the shoulders', ['OHP', 'Converging Chest Press', 'Lat Pulldown'], 'Flat Barbell Bench'],
  ])('%s is not what he gets', (_n, day, unsafe) => {
    // He does both bar lifts regularly, so without the check they come first.
    const logs = JSON.stringify([9, 12, 16].flatMap((d) => ['Barbell Row', 'Flat Barbell Bench'].map((ex) => {
      const ts = Date.now() - d * 86400000;
      return { ex, w: 60, reps: 8, ts, session: ts, date: new Date(ts).toISOString().slice(0, 10) };
    })));
    const replacement = (): string | undefined => {
      localStorage.setItem('logs', logs);
      const exercises = day.map((name, i) => ({ ...makeExercise(), id: `ex-${i}`, name, engineName: name }));
      const swapExercise = vi.fn();
      const { result } = renderHook(() => useWorkoutSwap(makeArgs({ exercises, safeExIdx: 1, currentExercise: exercises[1]!, swapExercise })));
      act(() => { result.current.handleConfirmMissing(); });
      return (swapExercise.mock.calls[0]?.[1] as { engineName?: string } | undefined)?.engineName;
    };
    const safe = replacement();
    expect(safe).toBeTruthy();
    expect(safe).not.toBe(unsafe);
    localStorage.clear();
    localStorage.setItem('_devFlags', JSON.stringify({ dp_session_back_load_v1: false }));
    expect(replacement()).toBe(unsafe);
  });
});

/** The swap hook on a list that really changes, as on the workout screen. */
function onDay(day: ReadonlyArray<readonly [name: string, sets: number]>, over: Partial<UseWorkoutSwapArgs> = {}) {
  const start = day.map(([name, sets], i) => ({ ...makeExercise(), id: `ex-${i}`, name, engineName: name, sets }));
  return renderHook(() => {
    const [list, setList] = useState<readonly PlannedExercise[] | null>(start);
    return { list: list!, setList, swap: useWorkoutSwap(makeArgs({ exercises: list!, currentExercise: list![over.safeExIdx ?? 0]!, setExercises: setList as never, ...over })) };
  }).result;
}

// dp_session_back_load_v1 — "busy" never puts a heavy hinge or a bent-over row before the bar squat, nor what
// tires the triceps before the bar bench.
describe('useWorkoutSwap — a busy bar squat or bench keeps the day in its order', () => {
  const LEGS = [['Barbell Back Squat (High Bar)', 4], ['Romanian Deadlift', 3], ['Calf Raise', 3]] as const;
  const busy = (day: ReadonlyArray<readonly [string, number]>) => {
    const deferExercise = vi.fn();
    const onBusyDeferred = vi.fn();
    const result = onDay(day, { deferExercise, onBusyDeferred });
    toast.clear();
    act(() => { result.current.swap.handleOcupat(); });
    return { names: result.current.list.map((e) => e.engineName), result, deferExercise, onBusyDeferred };
  };

  it('the squat: the calf raise goes first, the deadlift stays behind the squat, and he is told', () => {
    const { names, deferExercise } = busy(LEGS);
    expect(names).toEqual(['Calf Raise', 'Barbell Back Squat (High Bar)', 'Romanian Deadlift']);
    expect(toast.getSnapshot()[0]?.message).toContain('then Romanian Deadlift');
    // Only the squat waits for its machine.
    expect(deferExercise.mock.calls.map((c) => (c[2] as { engineName?: string } | undefined)?.engineName)).toEqual(['Barbell Back Squat (High Bar)', undefined]);
    localStorage.setItem('_devFlags', JSON.stringify({ dp_session_back_load_v1: false }));
    expect(busy(LEGS).names).toEqual(['Romanian Deadlift', 'Calf Raise', 'Barbell Back Squat (High Bar)']);
  });

  it('the bench: the close-grip bench and the triceps wait behind it', () => {
    expect(busy([['Flat Barbell Bench', 3], ['Close-Grip Bench Press', 3], ['Lying Triceps Extension EZ-bar', 2], ['Barbell Row', 3]]).names)
      .toEqual(['Barbell Row', 'Flat Barbell Bench', 'Close-Grip Bench Press', 'Lying Triceps Extension EZ-bar']);
  });

  it('nothing else is left to go first: the deadlift goes first, as before', () => {
    expect(busy(LEGS.slice(0, 2)).names).toEqual(['Romanian Deadlift', 'Barbell Back Squat (High Bar)']);
  });

  it('a deadlift he has started does not wait behind the squat', () => {
    useWorkoutStore.setState({ history: { 1: [{ kg: 60, reps: 8, rating: 'potrivit' }] } as never });
    expect(busy(LEGS).names).toEqual(['Romanian Deadlift', 'Calf Raise', 'Barbell Back Squat (High Bar)']);
  });

  describe('with a friend in the session, on an app without this order', () => {
    beforeEach(() => { useWorkoutStore.setState({ liveSession: { host: 'h', startedAt: 1 } }); });
    const withoutIt = () => localStorage.setItem('_devFlags', JSON.stringify({ dp_session_back_load_v1: false }));
    /** One phone reads the marks of the other. */
    const follow = (phone: ReturnType<typeof onDay>, at: number, marks: ReturnType<typeof busy>['onBusyDeferred']) => {
      marks.mock.calls.forEach(([engineName, extra], i) => act(() => {
        followPartnerOrder('Dan', 'defer', { engineName, at: i + 1, ...extra },
          { list: phone.current.list, safeExIdx: at, history: useWorkoutStore.getState().history, dropped: {} }, 0, false,
          { setExercises: phone.current.setList as never, deferExercise: vi.fn(), bringExerciseForward: vi.fn(), deferCurrentForPartner: phone.current.swap.deferCurrentForPartner });
      }));
      return phone.current.list.map(slotName);
    };

    it('he is past the squat already: the same order for the lifts that are left', () => {
      const day = [['Barbell Back Squat (High Bar)', 1], ['Romanian Deadlift', 3], ['Smith Hip Thrust', 3], ['Hack Squat Calf Raise', 3]] as const;
      const mine = busy(day);
      withoutIt();
      useWorkoutStore.setState({ history: { 0: [{ kg: 60, reps: 8, rating: 'potrivit' }] } as never });
      expect(follow(onDay(day, { safeExIdx: 1 }), 1, mine.onBusyDeferred).slice(1)).toEqual(mine.names.filter((n) => n !== day[0][0]));
    });

    it('both tap "Ocupat" on the same bench: one order on both phones', () => {
      const day = [['Flat Barbell Bench', 3], ['Triceps Press Machine', 3], ['Pec Deck / Cable Fly', 3], ['OHP', 3], ['Lying Triceps Extension EZ-bar', 2], ['Machine Lateral Raise', 3]] as const;
      const mine = busy(day);
      withoutIt();
      const his = busy(day);
      const his0 = follow(his.result, 0, mine.onBusyDeferred);
      localStorage.clear();
      expect(follow(mine.result, 0, his.onBusyDeferred)).toEqual(his0);
    });
  });
});

describe('useWorkoutSwap — "Nu vreau" and the later lifts', () => {
  it('the lift he just refused does not come back in a later slot, which keeps its 2 sets', () => {
    const result = onDay([['Cable Row', 3], ['Lat Pulldown', 2]]);
    act(() => { result.current.swap.handleNuVreau(); });
    act(() => { result.current.swap.handlePickRow(result.current.swap.pickSheet.rows.find((r) => r.engineName === 'Neutral-Grip Lat Pulldown')!); });
    expect(result.current.list.map((e) => [e.engineName, e.sets])).toEqual([['Neutral-Grip Lat Pulldown', 3], ['Chest-Supported Row', 2]]);
  });

  it('nor does the one he refused before it in the same slot', () => {
    const result = onDay([['Chest-Supported Row', 3], ['Lat Pulldown', 2]], { refusalTriedByEx: { 0: ['Cable Row'] } });
    act(() => { result.current.swap.handleNuVreau(); });
    act(() => { result.current.swap.handlePickRow(result.current.swap.pickSheet.rows.find((r) => r.engineName === 'Neutral-Grip Lat Pulldown')!); });
    const later = result.current.list[1]!.engineName;
    expect(['Lat Pulldown', 'Cable Row', 'Chest-Supported Row']).not.toContain(later);
  });

  it('nor does it under its other name', () => {
    const result = onDay([['Lat Pulldown', 3], ['Cable Row', 2]]);
    act(() => { result.current.swap.handleNuVreau(); });
    act(() => { result.current.swap.handlePickRow(result.current.swap.pickSheet.rows.find((r) => r.engineName === 'Chest-Supported Row')!); });
    expect(result.current.list.map((e) => e.engineName)).toEqual(['Chest-Supported Row', 'Neutral-Grip Lat Pulldown']);
  });
});
