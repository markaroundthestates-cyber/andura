// dp_lumbar_refusal_v1 (D189 #4) — the "spate/lombar" refusal through the real plan path
// (Preferinte → onboardingStore.refusedPatterns → composePlannedWorkoutToday). Over a whole
// week: no axial / hinge / lunge lift, no day grows (swap, never add),
// and no group falls under its weekly MEV because of the refusal.

import { describe, it, expect, beforeEach } from 'vitest';
import { composePlannedWorkoutToday } from '../../lib/scheduleAdapterAggregate';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { useWorkoutStore } from '../../stores/workoutStore';
import { getExerciseMetadata } from '../../../engine/exerciseLibrary.js';
import { ISRAETEL_BASELINES } from '../../../engine/periodization/constants.js';

const BAD = /deadlift|romanian|\brdl\b|good morning|squat|lunge|bent.?over|pendlay|yates|^barbell row|hyperext|glute.?ham|swing/i;
const mev = (k: string): number => ISRAETEL_BASELINES[k]?.MEV ?? 0;
const MEV: Record<string, number> = {
  'picioare-quads': mev('quads'),
  'picioare-hamstrings': mev('hamstrings'),
  fese: mev('glutes'),
  gambe: mev('calves'),
  spate: mev('back'),
};

async function week(freq: string, refused: string[]) {
  const days: Array<{ names: string[]; sets: Record<string, number> }> = [];
  for (let d = 21; d <= 27; d++) {
    const now = new Date(`2026-12-${d}T10:00:00`);
    localStorage.clear();
    useWorkoutStore.setState({ history: {}, sessionsHistory: [], lastSession: null });
    useOnboardingStore.setState({
      data: {
        age: 30, sex: 'm', goal: 'masa', frequency: freq, experience: 'avansat', weight: 90, height: 180,
        trainingType: 'gym', focusPreset: 'balanced', focusPresetPickedAt: null, refusedPatterns: refused,
      } as never,
      completed: true,
      completedAt: now.getTime(),
    });
    const plan = await composePlannedWorkoutToday(now);
    const names: string[] = [];
    const sets: Record<string, number> = {};
    for (const e of plan?.exercises ?? []) {
      const n = String(e.engineName ?? e.name);
      names.push(n);
      const g = (getExerciseMetadata(n) as { muscle_target_primary?: string }).muscle_target_primary ?? '?';
      sets[g] = (sets[g] ?? 0) + (Number(e.sets) || 0);
    }
    days.push({ names, sets });
  }
  return days;
}

describe('dp_lumbar_refusal_v1 — the whole week', () => {
  beforeEach(() => localStorage.clear());

  for (const freq of ['3', '4', '5']) {
    it(`${freq} days/week: no lumbar lift, no day grows, groups stay at MEV`, async () => {
      const base = await week(freq, []);
      const lumbar = await week(freq, ['lumbar']);
      // The refusal has something to remove in this week.
      expect(base.some((d) => d.names.some((n) => BAD.test(n)))).toBe(true);
      const total = (w: typeof base, g: string) => w.reduce((s, d) => s + (d.sets[g] ?? 0), 0);
      lumbar.forEach((d, i) => {
        for (const n of d.names) expect(BAD.test(n), `day ${i}: ${n}`).toBe(false);
        expect(d.names.length, `day ${i} size`).toBeLessThanOrEqual(base[i]?.names.length ?? 0);
      });
      for (const g of Object.keys(MEV)) {
        expect(total(lumbar, g), `${g} weekly sets`).toBeGreaterThanOrEqual(Math.min(total(base, g), MEV[g] ?? 0));
      }
    }, 120000);
  }
});
