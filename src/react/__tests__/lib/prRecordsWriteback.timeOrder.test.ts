// Codex fix-review 12-16 ww #4 — the finish-time PR stamp judges sets in the order they
// were DONE, across slots. Leg Press 60 x 8 twice, then a swap (the 60s move to archive
// slot 1000), "Inapoi la" Leg Press, 55 x 8: slot 0 (55) used to be judged first, so
// 55 was stamped a PR over last week's 50.
import { describe, it, expect } from 'vitest';
import { enrichExercisesWithPR } from '../../lib/prRecordsWriteback';
import type { SessionExerciseBreakdown } from '../../stores/workoutStore';

const t = 1_797_400_000_000;
const ex = (sets: Array<[number, number, number]>): SessionExerciseBreakdown => ({
  exerciseId: 'leg-press', exerciseName: 'Presa picioare', engineName: 'Leg Press',
  sets: sets.map(([kg, reps, ts]) => ({ kg, reps, rating: 'potrivit' as const, timestamp: ts })),
  totalVolume: 0, peakOneRM: 0,
});
const prior = [0, 1, 2].map((k) => ({ ex: 'Leg Press', w: 50, reps: '8', ts: t - 7 * 86_400_000 + k }));

describe('enrichExercisesWithPR — timestamp order across slots', () => {
  it('55 after an archived 60 of the same lift is not a PR; the first 60 is', () => {
    const out = enrichExercisesWithPR([
      ex([[55, 8, t + 12 * 60_000]]), // slot 0, done last
      ex([[60, 8, t], [60, 8, t + 3 * 60_000]]), // archive slot 1000, done first
    ], prior);
    expect(out[0]!.sets[0]!.isPR).toBeUndefined();
    expect(out[1]!.sets[0]!.isPR).toBe(true);
    expect(out[1]!.sets[1]!.isPR).toBeUndefined();
  });
});
