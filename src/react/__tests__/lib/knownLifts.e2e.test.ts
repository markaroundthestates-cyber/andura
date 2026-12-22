// dp_lift_scores_v1 + dp_known_lifts_v1 (founder 2026-12-22) — the real plan path: what he
// trains regularly comes back, what he did with a friend does not count. Realistic history.

import { describe, it, expect, beforeEach } from 'vitest';
import { composePlannedWorkoutToday } from '../../lib/scheduleAdapterAggregate';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { useWorkoutStore } from '../../stores/workoutStore';
import { answerProposal, readProposals } from '../../../engine/liftProposalStorage.js';
import { crowdedLifts, noteBusy, saveBusy } from '../../../engine/crowdedStations.js';
import type { LastSessionSummary } from '../../stores/workoutStore';

const MONDAY = new Date('2026-11-02T18:00:00');
const SQUAT = 'Barbell Back Squat (High Bar)';

type Lift = [name: string, kg: number, reps: number];
function done(daysAgo: number, lifts: Lift[], extra: Partial<LastSessionSummary> = {}): LastSessionSummary {
  const ts = MONDAY.getTime() - daysAgo * 86400000;
  return {
    title: 'Antrenament', meta: '', ts, ...extra,
    exercises: lifts.map(([engineName, kg, reps]) => ({
      exerciseId: engineName, exerciseName: engineName, engineName, totalVolume: 3 * kg * reps, peakOneRM: kg * (1 + reps / 30),
      sets: [0, 1, 2].map((i) => ({ kg, reps, rating: 'potrivit' as const, timestamp: ts - (3 - i) * 180000 })),
    })),
  };
}

async function plan(sessions: LastSessionSummary[], flags: Record<string, boolean>, now = MONDAY) {
  localStorage.clear();
  localStorage.setItem('_devFlags', JSON.stringify(flags));
  useOnboardingStore.setState({
    data: { age: 34, sex: 'm', goal: 'masa', frequency: '5', experience: 'intermediar', weight: 84, height: 179,
      trainingType: 'gym', focusPreset: 'balanced', focusPresetPickedAt: null } as never,
    completed: true, completedAt: MONDAY.getTime() - 90 * 86400000,
  });
  const logs = sessions.flatMap((s) => s.exercises!.flatMap((e) => e.sets.map((x, i) => ({
    ex: e.engineName!, w: x.kg, kg: x.kg, reps: String(x.reps), set: i + 1, sets: 1, rpe: 7.5, ts: x.timestamp!, session: s.ts,
    date: new Date(s.ts).toLocaleDateString('sv'),
  }))));
  localStorage.setItem('logs', JSON.stringify(logs));
  useWorkoutStore.setState({ history: {}, sessionsHistory: [...sessions].sort((a, b) => a.ts - b.ts), lastSession: null, sessionTimeBudgetMin: null });
  return (await composePlannedWorkoutToday(now))!.exercises.map((e) => e.engineName!);
}

/** Every lift planned over the week, previewed from Monday. */
async function week(sessions: LastSessionSummary[], flags: Record<string, boolean> = {}) {
  const out: string[] = [];
  for (const d of [0, 1, 2, 4, 5]) out.push(...await plan(sessions, flags, new Date(MONDAY.getTime() + d * 86400000)).catch(() => []));
  return out;
}

describe('the week keeps the lifts he trains', () => {
  beforeEach(() => localStorage.clear());

  it('his triceps and chest lifts stay although others score 4+ points higher', async () => {
    const his = [39, 32, 25, 18, 11, 4].map((d) => done(d, [['Flat DB Press', 30, 9], ['Overhead Triceps', 22.5, 11]]));
    const on = await week(his);
    expect(on).toContain('Flat DB Press');
    expect(on).toContain('Overhead Triceps');
    expect(await week(his, { dp_known_lifts_v1: false })).not.toContain('Overhead Triceps');
  });

  it('a press done with a friend does not take the place of his own', async () => {
    const his = [40, 26, 12].map((d) => done(d, [['Flat DB Press', 30, 9]]));
    const together = [33, 19, 9, 5].map((d) => done(d, [['Flat Chest Press Machine', 70, 10]], { withFriends: true }));
    expect(await week([...his, ...together])).toContain('Flat DB Press');
    expect(await week([...his, ...together.map((x) => ({ ...x, withFriends: false }))])).not.toContain('Flat DB Press');
  });

  it('his squat comes back on the leg day', async () => {
    expect(await week([45, 31, 17].map((d) => done(d, [[SQUAT, 80, 8], ['Leg Curl', 45, 12]])))).toContain(SQUAT);
  });
});

describe('the proposal (dp_lift_proposal_v1)', () => {
  const his = [46, 39, 32, 25, 18, 11, 4].map((d) => done(d, [['Flat DB Press', 30, 9], ['DB Lateral Raise', 8, 14]]));
  async function asked(sessions: LastSessionSummary[], flags: Record<string, boolean> = {}) {
    for (const d of [0, 1, 2, 4, 5]) {
      const at = new Date(MONDAY.getTime() + d * 86400000);
      await plan(sessions, flags, at).catch(() => []);
      const w = await composePlannedWorkoutToday(at);
      if (w?.liftProposal) return { w, at };
    }
    return null;
  }

  it('asks about an accessory of the day; after a yes the new lift has the slot', async () => {
    const got = (await asked(his))!;
    const { from, to } = got.w.liftProposal!;
    expect(got.w.exercises.map((e) => e.engineName)).toContain(from);
    // Marked missing at his gym: never that one.
    localStorage.setItem('wv2-equipment-missing-exercises', JSON.stringify([to]));
    expect((await composePlannedWorkoutToday(got.at))!.liftProposal?.to).not.toBe(to);
    localStorage.removeItem('wv2-equipment-missing-exercises');
    answerProposal(got.w.liftProposal!, 'yes', got.at.getTime());
    const after = (await composePlannedWorkoutToday(got.at))!;
    expect(after.exercises.map((e) => e.engineName)).toContain(to);
    expect(after.exercises.map((e) => e.engineName)).not.toContain(from);
    expect(after.liftProposal).toBeUndefined();
  });

  it('never a machine he marked busy on three days; the question waits', async () => {
    const got = (await asked(his))!;
    const { to } = got.w.liftProposal!;
    const before = readProposals();
    for (const d of [3, 7, 10]) noteBusy(to, got.at.getTime() - d * 86400000);
    saveBusy();
    const crowded = crowdedLifts(got.at.getTime())!;
    expect(crowded(to)).toBe(true);
    const offered = (await composePlannedWorkoutToday(got.at))!.liftProposal?.to;
    expect(offered === undefined || !crowded(offered)).toBe(true);
    expect(readProposals()).toEqual(before);
    // Free again: the same question.
    localStorage.removeItem('dp-busy-stations');
    expect((await composePlannedWorkoutToday(got.at))!.liftProposal?.to).toBe(to);
  });

  it('five weeks of history, or the flag off: nothing', async () => {
    expect(await asked(his.slice(3))).toBeNull();
    expect(await asked(his, { dp_lift_proposal_v1: false })).toBeNull();
  });
});
