// Codex audit 12-15 (weight #1): a bodyweight lift LOGS its effective load (bodyweight x
// fraction + added). The plan put that effective load into the ADDED field — "+80 kg" on a
// pull-up — and, accepted, the next log doubled (80 -> 160 -> 240).
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { buildSwappedExercise } from '../../lib/scheduleAdapterAggregate.compose';
import { DB } from '../../../db.js';
import { useProgresStore } from '../../stores/progresStore';
import { bodyweightFraction } from '../../../engine/bodyweightLoad.js';

const DAY = 86_400_000;

function seedPullUps(addedKg: number): void {
  const eff = Math.round((80 * bodyweightFraction('Pull-up') + addedKg) * 2) / 2;
  const now = Date.now();
  const logs = [];
  for (let s = 0; s < 3; s++) {
    for (let k = 0; k < 3; k++) {
      const session = now - (7 - s * 2) * DAY;
      logs.push({ ex: 'Pull-up', w: eff, kg: eff, reps: '8', rpe: 7.5, set: k + 1, sets: 1, ts: session + k * 120_000, session });
    }
  }
  DB.set('logs', logs.reverse());
}

describe('bodyweight lift with history: the plan carries the ADDED weight', () => {
  beforeEach(() => {
    localStorage.clear();
    useProgresStore.setState({ weightLog: [{ date: '2026-12-10', kg: 80, ts: 1 }] });
  });
  afterEach(() => {
    localStorage.clear();
    useProgresStore.setState({ weightLog: [] });
  });

  it('pure bodyweight pull-ups: about nothing added, never the bodyweight', () => {
    seedPullUps(0);
    expect(buildSwappedExercise('Pull-up', 0, 'test').targetKg).toBeLessThan(10);
  });

  it('pull-ups with a 10 kg belt: about the belt', () => {
    seedPullUps(10);
    const kg = buildSwappedExercise('Pull-up', 0, 'test').targetKg;
    expect(kg).toBeGreaterThanOrEqual(5);
    expect(kg).toBeLessThanOrEqual(20);
  });

  it('flag OFF: the legacy effective load', () => {
    localStorage.setItem('_devFlags', JSON.stringify({ dp_bw_added_axis_v1: false }));
    seedPullUps(0);
    expect(buildSwappedExercise('Pull-up', 0, 'test').targetKg).toBeGreaterThan(50);
  });
});
