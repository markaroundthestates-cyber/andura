// Lifts the library files as machines though the weight is held by hand (final check 2026-12-23):
// Decline Sit-up opened with 40-60 kg on the chest.
import { beforeEach, describe, expect, it } from 'vitest';
import { buildSwappedExercise } from '../../lib/scheduleAdapterAggregate';
import { useOnboardingStore } from '../../stores/onboardingStore';

const DAY = 86400000;
function person(sex: string, weight: number, experience: string, goal = 'masa') {
  useOnboardingStore.setState({
    data: { age: 30, sex, goal, frequency: '4', experience, weight, height: 175, trainingType: 'gym', focusPreset: 'balanced', focusPresetPickedAt: null } as never,
    completed: true, completedAt: Date.now() - 60 * DAY,
  });
}
const first = (ex: string) => buildSwappedExercise(ex, 0, 'x', 3);

beforeEach(() => localStorage.clear());

describe('held by hand, filed as a machine', () => {
  it.each([['m', 100, 'avansat', 'forta'], ['m', 78, 'avansat', 'masa'], ['f', 62, 'avansat', 'masa'], ['f', 62, 'incepator', 'masa']])(
    'a sit-up opens with the body alone: %s %d kg %s %s', (sex, weight, experience, goal) => {
      person(sex, weight, experience, goal);
      for (const n of ['Decline Sit-up', 'Bench Sit-up', 'Roman Chair Sit-up']) {
        expect(first(n), n).toMatchObject({ targetKg: 0, isBodyweight: true });
        expect(first(n).targetReps, n).toBeGreaterThanOrEqual(8);
      }
    });

  it('a plate he has used goes on from there', () => {
    person('m', 88, 'avansat');
    localStorage.setItem('logs', JSON.stringify([2, 6, 9].flatMap((d) => [2, 1, 0].map((s) => ({
      ex: 'Decline Sit-up', w: 10, reps: '12', rpe: 7.5, set: s + 1, ts: Date.now() - d * DAY + s * 180000, session: Date.now() - d * DAY,
    })))));
    const { targetKg } = first('Decline Sit-up');
    expect(targetKg).toBeGreaterThanOrEqual(10);
    expect(targetKg).toBeLessThanOrEqual(15);
  });

  it('a wrist roller and a pinched plate open light', () => {
    person('m', 78, 'avansat'); // 50 kg before
    expect(first('Wrist Roller').targetKg).toBeLessThanOrEqual(10);
    expect(first('Plate Pinch Hold').targetKg).toBeLessThanOrEqual(25);
  });
});
