// A limit set while the session runs (pain, refusal, missing machine) reaches the lifts
// still waiting in it, and the swaps made on their own never hand back a forbidden one.
import { describe, it, expect, beforeEach } from 'vitest';
import { DB } from '../../../db.js';
import { sessionListUnderLimits } from '../../lib/sessionLimits';
import { canDoExercise } from '../../lib/livePlan';
import { recomposeWithBusyTypes } from '../../lib/substitution';
import { buildSwappedExercise } from '../../lib/scheduleAdapterAggregate';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { addMissingEquipmentExercise } from '../../../engine/schedule/scheduleAdapter.js';
import { EXERCISE_METADATA } from '../../../engine/exerciseLibrary.js';

const plan = (...names: string[]) => names.map((n, i) => buildSwappedExercise(n, i, '', 3));
const names = (l: readonly { engineName?: string; name: string }[]) => l.map((e) => e.engineName ?? e.name);
const pain = (region: string) => DB.set('pain-cdl', [{ type: 'pain', region, intensity: 3, ts: Date.now() }]);

beforeEach(() => {
  localStorage.clear();
  useOnboardingStore.setState((s) => ({ data: { ...s.data, refusedPatterns: [] } }));
});

describe('sessionListUnderLimits', () => {
  const list = plan('Romanian Deadlift', 'Leg Extension', 'Barbell Back Squat (High Bar)', 'Seated Calf Raise Machine');

  it('no limit: the same list, untouched', () => {
    expect(sessionListUnderLimits(list, {})).toBe(list);
  });

  it('lower back pain mid-session: no waiting lift loads the back any more', () => {
    pain('lombar');
    const out = sessionListUnderLimits(list, { 1: [{}] });
    expect(out).toHaveLength(list.length);
    out.forEach((e) => { if (e.sets > 0) expect(canDoExercise(e.engineName!), e.engineName).toBe(true); });
    expect(out[1]).toBe(list[1]);
    expect(out[3]).toBe(list[3]);
    expect(new Set(names(out)).size).toBe(out.length);
  });

  it('a lift already started ends at its logged sets; a finished one stays as it was', () => {
    pain('lombar');
    const out = sessionListUnderLimits(list, { 0: [{}, {}], 2: [{}, {}, {}] });
    expect(out[0]).toMatchObject({ engineName: 'Romanian Deadlift', sets: 2 });
    expect(out[2]).toBe(list[2]);
  });

  it('a refusal saved while the session is paused counts on resume', () => {
    useOnboardingStore.setState((s) => ({ data: { ...s.data, refusedPatterns: ['squat'] } }));
    expect(names(sessionListUnderLimits(list, {}))).not.toContain('Barbell Back Squat (High Bar)');
  });

  it('a machine marked missing is replaced, nothing else moves', () => {
    addMissingEquipmentExercise('Seated Calf Raise Machine');
    const out = sessionListUnderLimits(list, {});
    expect(names(out).slice(0, 3)).toEqual(names(list).slice(0, 3));
    expect(names(out)[3]).not.toBe('Seated Calf Raise Machine');
  });
});

describe('busy-machine preview', () => {
  it('never offers a refused, painful or missing lift instead of the busy one', () => {
    const active = Object.keys(EXERCISE_METADATA as Record<string, unknown>);
    pain('lombar');
    useOnboardingStore.setState((s) => ({ data: { ...s.data, refusedPatterns: ['overhead-press', 'lunge'] } }));
    const doable = plan(...active.filter(canDoExercise).slice(0, 400));
    for (const busy of [['machine'], ['cable'], ['machine', 'cable']]) {
      const out = recomposeWithBusyTypes(doable, busy);
      const bad = names(out).filter((n) => !canDoExercise(n));
      expect(bad).toEqual([]);
    }
  });
});
