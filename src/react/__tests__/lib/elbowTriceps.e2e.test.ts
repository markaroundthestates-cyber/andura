// dp_elbow_triceps_v1 (founder 2026-12-22) — an elbow report through the real plan path: no
// close-grip press or overhead triceps extension all week, triceps sets stay, no day grows.

import { describe, it, expect, beforeEach } from 'vitest';
import { composePlannedWorkoutToday } from '../../lib/scheduleAdapterAggregate';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { useWorkoutStore } from '../../stores/workoutStore';
import { getExerciseMetadata, EXERCISE_METADATA } from '../../../engine/exerciseLibrary.js';
import { buildExclusionTokens, isExcludedMovement } from '../../../engine/movementExclusion.js';

const BAD = /close.?grip.*bench|overhead.*triceps/i;

async function week(freq: string, focusPreset: string, region: string | null, on = true) {
  const days: Array<{ names: string[]; triceps: number }> = [];
  for (let d = 21; d <= 27; d++) {
    const now = new Date(`2026-12-${d}T10:00:00`);
    localStorage.clear();
    localStorage.setItem('_devFlags', JSON.stringify({ dp_elbow_triceps_v1: on, dp_pain_safer_lift_v1: false }));
    if (region) localStorage.setItem('pain-cdl', JSON.stringify([{ type: 'pain', region, intensity: 2, ts: now.getTime() - 86400000 }]));
    useWorkoutStore.setState({ history: {}, sessionsHistory: [], lastSession: null });
    useOnboardingStore.setState({
      data: {
        age: 32, sex: 'm', goal: 'masa', frequency: freq, experience: 'intermediar', weight: 80, height: 178,
        trainingType: 'gym', focusPreset, focusPresetPickedAt: null,
      } as never,
      completed: true,
      completedAt: now.getTime(),
    });
    const plan = await composePlannedWorkoutToday(now);
    const names = (plan?.exercises ?? []).map((e) => String(e.engineName ?? e.name));
    const triceps = (plan?.exercises ?? []).reduce((s, e, i) =>
      s + ((getExerciseMetadata(names[i]!) as { muscle_target_primary?: string }).muscle_target_primary === 'triceps' ? Number(e.sets) : 0), 0);
    days.push({ names, triceps });
  }
  return days;
}

describe('dp_elbow_triceps_v1', () => {
  beforeEach(() => localStorage.clear());

  it('takes the two families out by name and nothing else', () => {
    localStorage.setItem('_devFlags', JSON.stringify({ dp_pain_safer_lift_v1: false }));
    const excl = buildExclusionTokens(['biceps', 'triceps'], []);
    const out = Object.keys(EXERCISE_METADATA as Record<string, unknown>).filter((n) => isExcludedMovement(n, 'name:x', excl));
    expect(out).toEqual(expect.arrayContaining(['Close-Grip Bench Press', 'Smith Close-Grip Bench', 'DB Floor Press Close-Grip',
      'Cable Overhead Triceps Extension Rope', 'DB Overhead Triceps Extension Two-Hand', 'Cable Single-Arm Overhead Triceps Extension']));
    for (const n of out) expect((getExerciseMetadata(n) as { muscle_target_primary?: string }).muscle_target_primary, n).toBe('triceps');
    for (const n of ['Cable Triceps Pushdown Rope', 'Triceps Press Machine', 'Close-Grip Lat Pulldown', 'Close-Grip Cable Row', 'OHP']) {
      expect(isExcludedMovement(n, 'name:x', excl), n).toBe(false);
    }
  });

  for (const [freq, focus] of [['3', 'balanced'], ['4', 'balanced'], ['5', 'arms']] as const) {
    it(`${freq} days, ${focus}: triceps keeps its sets on pushdowns`, async () => {
      const base = await week(freq, focus, 'cot-drept', false);
      const hurt = await week(freq, focus, 'cot-drept');
      expect(base.some((d) => d.names.some((n) => BAD.test(n)))).toBe(true);
      expect(hurt.flatMap((d) => d.names).filter((n) => BAD.test(n))).toEqual([]);
      // An arms day may keep one more lift: the machine press takes fewer minutes than the bar.
      if (focus === 'balanced') hurt.forEach((d, i) => expect(d.names.length).toBeLessThanOrEqual(base[i]!.names.length));
      const sum = (w: typeof base) => w.reduce((s, d) => s + d.triceps, 0);
      expect(sum(hurt)).toBeGreaterThanOrEqual(sum(base));
    });
  }

  it('no elbow report, or a knee one → identical to the flag off', async () => {
    expect(await week('4', 'balanced', null, true)).toEqual(await week('4', 'balanced', null, false));
    expect(await week('4', 'balanced', 'genunchi-stang', true)).toEqual(await week('4', 'balanced', 'genunchi-stang', false));
  });
});
