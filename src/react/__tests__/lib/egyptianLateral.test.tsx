// Egyptian Lateral Raise (founder 2026-12-22): his to pick, never the coach's to propose.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, act, renderHook } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { DB } from '../../../db.js';
import { DP, getInitialRecommendation } from '../../../engine/dp.js';
import { buildSession, movementKey } from '../../../engine/sessionBuilder.js';
import { EXERCISE_METADATA, getExerciseMetadata, isActiveExercise } from '../../../engine/exerciseLibrary.js';
import { buildSwapPickList } from '../../../engine/alternativeFinder.js';
import { canonicalLoggedName } from '../../../engine/dp/logIdentity.js';
import { musclesForExercise } from '../../../engine/muscleMap.js';
import { addMissingEquipmentExercise } from '../../../engine/schedule/scheduleAdapter.js';
import { getEquipmentType } from '../../../config/weights.js';
import { getExerciseMedia } from '../../lib/exerciseMedia';
import { libraryDisplay } from '../../lib/exerciseDisplay';
import { manualSwapRows, resolveSwapPickList } from '../../lib/substitution';
import { ExerciseLibrary } from '../../routes/screens/cont/ExerciseLibrary';
import { useWorkoutSwap, type UseWorkoutSwapArgs } from '../../routes/screens/antrenor/workout/useWorkoutSwap';
import type { PlannedExercise } from '../../lib/engineWrappers';
import { setLocale, _resetI18nCache } from '../../../i18n/index.js';

const NAME = 'Egyptian Lateral Raise';
const did = (ex: string, w: number, reps = 12) => {
  const ts = Date.now() - 86_400_000;
  DB.set('logs', [{ ex, w, reps, rpe: 7.5, set: 1, ts, session: ts }]);
};

beforeEach(() => { localStorage.clear(); _resetI18nCache(); setLocale('ro'); });

describe('the entry', () => {
  it('is its own lift: id, names, pattern, side delt, reps, cap, ladder, picture', () => {
    expect(getExerciseMetadata(NAME)).toMatchObject({ id: 'egyptian-lateral-raise', status: 'MANUAL', equipment_type: 'cable' });
    expect(libraryDisplay(NAME).name).toBe('Egyptian Lateral Raise');
    expect(canonicalLoggedName(NAME)).toBe(NAME);
    expect(movementKey(NAME, getExerciseMetadata(NAME))).toBe('umeri::lateral-raise');
    expect(musclesForExercise(NAME)!.primary).toEqual(['delt_mid']);
    expect(DP.REP_RANGES[NAME]).toEqual([12, 20]);
    expect(DP.MAX_KG[NAME]).toBe(25);
    expect(getEquipmentType(NAME)).toBe('light_iso_cable');
    expect(getExerciseMedia(NAME)!.url).toContain('/egyptian-lateral-raise.webp');
  });

  it('starts from what he does on dumbbells, one arm; its own history then leads', () => {
    did('DB Lateral Raise', 8);
    const start = getInitialRecommendation(NAME, { bodyweightKg: 80, sex: 'm', experience: 'intermediate' }).kg;
    expect(start).toBeGreaterThanOrEqual(5);
    expect(start).toBeLessThanOrEqual(9);
    did('Cable Lateral Raise', 20);
    const none = DP.getLogs('Cable Lateral Raise', 5).length;
    did(NAME, 10);
    expect(none).toBe(1);
    expect(DP.getLogs(NAME, 5).length).toBe(1);
    expect(DP.getLogs('Cable Lateral Raise', 5)).toEqual([]);
  });
});

describe('never the coach', () => {
  it('the composer never proposes it on its own (his own: regularLifts.test.js)', () => {
    expect(isActiveExercise(NAME)).toBe(false);
    for (const cluster of ['push', 'pull', 'upper', 'full']) {
      for (let s = 0; s < 25; s++) {
        const base = { seed: `eg|${cluster}|${s}`, equipment: { available: ['barbell', 'dumbbell', 'machine', 'cable', 'band'] }, weakGroups: [], profileTier: 'T2', prNames: [] as string[] };
        const plain = buildSession(cluster, base).exercises;
        const logged = buildSession(cluster, { ...base, prNames: [NAME] }).exercises;
        expect(plain.length).toBeGreaterThan(0);
        expect(logged).toEqual(plain);
        expect(plain.map((e: { name: string }) => e.name)).not.toContain(NAME);
      }
    }
  });

  it('the list the automatic replacements read never holds it', () => {
    for (const [name, m] of Object.entries(EXERCISE_METADATA)) {
      if (m.muscle_target_primary !== 'umeri') continue;
      expect(buildSwapPickList(name).items.map((i: { name: string }) => i.name)).not.toContain(NAME);
    }
    expect(resolveSwapPickList('Cable Lateral Raise', 0).rows.map((r) => r.engineName)).not.toContain(NAME);
  });
});

describe('his to pick', () => {
  it('the library shows it under shoulders', () => {
    render(<MemoryRouter><ExerciseLibrary /></MemoryRouter>);
    fireEvent.click(screen.getByTestId('exercise-library-group-umeri'));
    expect(screen.getByTestId(`exercise-library-item-${NAME}`)).toHaveTextContent('Egyptian Lateral Raise');
  });

  it('"Nu vreau" on a lateral offers it last, after the same rows as before; the pick lands in the slot', () => {
    const current = { id: 'e0', name: 'Ridicari', engineName: 'Cable Lateral Raise', sets: 4, targetReps: 15, targetKg: 9, restSec: 60 } as PlannedExercise;
    const swapExercise = vi.fn();
    const { result } = renderHook(() => useWorkoutSwap({
      exercises: [current], safeExIdx: 0, currentExercise: current, refusalTriedByEx: {}, currentSetIdx: 0,
      markRefusalTried: vi.fn(), swapExercise, dropExercise: vi.fn(), deferExercise: vi.fn(),
      setExercises: vi.fn(), bumpActivity: vi.fn(), advanceOrFinish: vi.fn(), navigate: vi.fn(),
    } as UseWorkoutSwapArgs));
    act(() => { result.current.handleNuVreau(); });
    const rows = result.current.pickSheet.rows;
    expect(rows.slice(0, -1).map((r) => r.engineName)).toEqual(resolveSwapPickList('Cable Lateral Raise', 0, [], [], 4).rows.map((r) => r.engineName));
    const own = rows[rows.length - 1]!;
    expect(own).toMatchObject({ engineName: NAME, prePick: false });
    expect(own.exercise).toMatchObject({ engineName: NAME, sets: 4 });
    act(() => { result.current.handlePickRow(own); });
    expect(swapExercise).toHaveBeenCalledWith(0, expect.objectContaining({ engineName: NAME }), false, expect.objectContaining({ refused: true }));
  });

  it('not on another movement, not twice in a session, not once excluded', () => {
    const names = (ex: string, taken: string[] = []) => manualSwapRows(ex, 0, taken).map((r) => r.engineName);
    expect(names('DB Lateral Raise')).toEqual([NAME]);
    expect(names('OHP')).toEqual([]);
    expect(names('Face Pull')).toEqual([]);
    expect(names(NAME)).toEqual([]);
    expect(names('DB Lateral Raise', [NAME])).toEqual([]);
    addMissingEquipmentExercise(NAME);
    expect(names('DB Lateral Raise')).toEqual([]);
  });
});
