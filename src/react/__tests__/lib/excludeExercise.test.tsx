// Every exclusion says so and can be taken back; the list says when and from where
// (founder 2026-12-22). The real list, records and refusal counter.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, act, renderHook } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ToastViewport } from '../../components/Toast';
import { toast } from '../../lib/toast';
import { excludeExercise, exclusionNotes } from '../../lib/excludeExercise';
import { ExerciseLibrary } from '../../routes/screens/cont/ExerciseLibrary';
import { AparateLipsa } from '../../routes/screens/antrenor/AparateLipsa';
import { useWorkoutSwap, type UseWorkoutSwapArgs } from '../../routes/screens/antrenor/workout/useWorkoutSwap';
import type { PlannedExercise } from '../../lib/engineWrappers';
import {
  addMissingEquipmentExercise,
  getExclusionInfo,
  getMissingEquipmentExercises,
  removeMissingEquipmentExercise,
  setMissingEquipmentExercises,
} from '../../../engine/schedule/scheduleAdapter.js';
import { DB } from '../../../db.js';
import { setLocale, _resetI18nCache } from '../../../i18n/index.js';

const LIST = 'wv2-equipment-missing-exercises';
const INFO = 'wv2-exclusion-info';
const undo = () => screen.getByRole('button', { name: 'Anuleaza' });

beforeEach(() => {
  toast.clear();
  localStorage.clear();
  _resetI18nCache();
  setLocale('ro');
});
afterEach(() => { vi.useRealTimers(); });

describe('the message', () => {
  it('names the exercise, stays 10 s, and Anuleaza restores the list as it was', () => {
    setMissingEquipmentExercises(['Leg Press', 'Pec Deck / Cable Fly']);
    const before = localStorage.getItem(LIST);
    render(<ToastViewport />);
    act(() => { excludeExercise('Hip Thrust', 'Impins de sold', 'library'); });
    expect(screen.getByRole('status')).toHaveTextContent('Impins de sold nu mai apare in plan');
    expect(toast.getSnapshot()[0]!.durationMs).toBe(10_000);
    expect(undo().className).toContain('min-h-[48px]');
    fireEvent.click(undo());
    expect(localStorage.getItem(LIST)).toBe(before);
    expect(getExclusionInfo()).toEqual({});
    expect(screen.queryByTestId('toast-viewport')).toBeNull();
  });

  it('two in a row: each message takes back its own', () => {
    render(<ToastViewport />);
    act(() => { excludeExercise('Leg Press', 'A', 'library'); excludeExercise('Hip Thrust', 'B', 'library'); });
    fireEvent.click(screen.getAllByRole('button', { name: 'Anuleaza' })[0]!);
    expect(getMissingEquipmentExercises()).toEqual(['Hip Thrust']);
  });

  it('a plain message coming after it does not push it out', () => {
    act(() => {
      excludeExercise('Leg Press', 'A', 'library');
      toast.show({ message: 'x' });
      toast.show({ message: 'y' });
    });
    expect(toast.getSnapshot().map((i) => i.message)).toEqual(['A nu mai apare in plan', 'y']);
  });

  it('already excluded: no way back is offered (there is nothing to restore)', () => {
    addMissingEquipmentExercise('Leg Press');
    excludeExercise('Leg Press', 'A', 'workout');
    expect(toast.getSnapshot()[0]!.action).toBeUndefined();
    expect(getExclusionInfo()).toEqual({});
  });
});

describe('the record', () => {
  it('keeps the list a plain string array; an entry from before has no note', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 22, 12));
    localStorage.setItem(LIST, JSON.stringify(['Leg Press']));
    addMissingEquipmentExercise('Pec Deck / Cable Fly', 'workout');
    expect(JSON.parse(localStorage.getItem(LIST)!)).toEqual(['Leg Press', 'Pec Deck / Cable Fly']);
    expect(exclusionNotes()).toEqual({ 'Pec Deck / Cable Fly': 'Exclus pe 22 dec · din antrenament' });
    // the year only once it is another one
    expect(exclusionNotes(new Date(2027, 0, 5).getTime())['Pec Deck / Cable Fly']).toContain('2026');
  });

  it('a source this version does not know shows the date alone; a broken record nothing', () => {
    localStorage.setItem(LIST, JSON.stringify(['Leg Press', 'Hip Thrust', 'Leg Curl']));
    const ts = new Date(2026, 11, 22, 12).getTime();
    DB.set(INFO, { 'Leg Press': { ts, src: 'watch' }, 'Hip Thrust': { src: 'workout' }, 'Leg Curl': null });
    expect(exclusionNotes(ts)).toEqual({ 'Leg Press': 'Exclus pe 22 dec' });
  });

  it('goes with the exclusion', () => {
    addMissingEquipmentExercise('Leg Press', 'library');
    addMissingEquipmentExercise('Hip Thrust', 'calendar');
    removeMissingEquipmentExercise('Leg Press');
    expect(Object.keys(DB.get(INFO) as object)).toEqual(['Hip Thrust']);
    // back again without a source (an older phone): the old record does not return
    addMissingEquipmentExercise('Leg Press');
    expect(getExclusionInfo()['Leg Press']).toBeUndefined();
  });
});

describe('the screens', () => {
  it('library: excluded with a source; Anuleaza puts the row back', () => {
    render(<MemoryRouter><ExerciseLibrary /><ToastViewport /></MemoryRouter>);
    fireEvent.click(screen.getByTestId('exercise-library-group-piept'));
    fireEvent.click(screen.getByTestId('exercise-library-item-Flat DB Press'));
    fireEvent.click(screen.getByTestId('exercise-library-cantdo-Flat DB Press'));
    expect(getExclusionInfo()['Flat DB Press']!.src).toBe('library');
    expect(screen.getByTestId('exercise-library-cantdo-Flat DB Press')).toHaveTextContent('Il pun la loc');
    fireEvent.click(undo());
    expect(getMissingEquipmentExercises()).toEqual([]);
    expect(screen.getByTestId('exercise-library-cantdo-Flat DB Press')).toHaveTextContent('Nu pot face');
  });

  it('Aparate lipsa: the new row says when and from where, the old one nothing; Anuleaza removes it', () => {
    addMissingEquipmentExercise('Leg Press');
    render(<MemoryRouter><AparateLipsa /><ToastViewport /></MemoryRouter>);
    fireEvent.change(screen.getByTestId('equip-missing-add-input'), { target: { value: 'pendulum' } });
    fireEvent.click(screen.getByTestId('equip-missing-add-option-Pendulum Squat'));
    expect(screen.getByTestId('equip-missing-note-Pendulum Squat')).toHaveTextContent(/^Exclus pe .+ · din Aparate lipsa$/);
    expect(screen.queryByTestId('equip-missing-note-Leg Press')).toBeNull();
    fireEvent.click(undo());
    expect(screen.queryByTestId('equip-missing-row-Pendulum Squat')).toBeNull();
    expect(getMissingEquipmentExercises()).toEqual(['Leg Press']);
  });
});

describe('during a workout', () => {
  const NAME = 'Flat Barbell Bench';
  const current = { id: 'ex-0', name: 'Impins la piept cu bara', engineName: NAME, sets: 3, targetReps: 8, targetKg: 60, restSec: 120 } as PlannedExercise;
  const swapExercise = vi.fn();
  const hook = () => renderHook(() => useWorkoutSwap({
    exercises: [current], safeExIdx: 0, currentExercise: current, refusalTriedByEx: {}, currentSetIdx: 0,
    markRefusalTried: vi.fn(), swapExercise, dropExercise: vi.fn(), deferExercise: vi.fn(),
    setExercises: vi.fn(), bumpActivity: vi.fn(), advanceOrFinish: vi.fn(), navigate: vi.fn(),
  } as UseWorkoutSwapArgs)).result;

  it('Aparat lipsa: Anuleaza takes back the exclusion; the swap already made stays', () => {
    swapExercise.mockClear();
    const r = hook();
    render(<ToastViewport />);
    act(() => { r.current.handleConfirmMissing(); });
    expect(getExclusionInfo()[NAME]!.src).toBe('workout');
    expect(swapExercise).toHaveBeenCalledTimes(1);
    fireEvent.click(undo());
    expect(getMissingEquipmentExercises()).toEqual([]);
    expect(swapExercise).toHaveBeenCalledTimes(1);
  });

  it('Nu-ti mai recomand: Anuleaza restores the refusal counter exactly, others untouched', () => {
    localStorage.setItem('wv2-refusal-counter', JSON.stringify({ 'Leg Press': { n: 1, ts: 5 }, [NAME]: { n: 2, ts: 7 } }));
    const r = hook();
    render(<ToastViewport />);
    act(() => { r.current.handleNuVreau(); });
    act(() => { r.current.handlePickRow(r.current.pickSheet.rows[0]!); });
    const before = JSON.parse(localStorage.getItem('wv2-refusal-counter')!);
    expect(before[NAME].n).toBe(3);
    act(() => { r.current.handleConfirmPermanent(); });
    expect(getMissingEquipmentExercises()).toEqual([NAME]);
    expect(JSON.parse(localStorage.getItem('wv2-refusal-counter')!)[NAME]).toBeUndefined();
    fireEvent.click(undo());
    expect(getMissingEquipmentExercises()).toEqual([]);
    expect(JSON.parse(localStorage.getItem('wv2-refusal-counter')!)).toEqual(before);
  });
});
