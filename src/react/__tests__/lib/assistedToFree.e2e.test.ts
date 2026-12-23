// dp_assisted_to_free_v1 — the real plan path for somebody of 80 kg on assisted dips: one
// question once the help is small, a first free session of a few reps, an easy way back.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { composePlannedWorkoutToday } from '../../lib/scheduleAdapterAggregate';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { useWorkoutStore } from '../../stores/workoutStore';
import { answerProposal, readProposals } from '../../../engine/liftProposalStorage.js';
import type { LastSessionSummary } from '../../stores/workoutStore';

const MONDAY = new Date('2026-11-02T18:00:00');
const DAY = 86400000;
const HELP = 'Assisted Dip Machine';

type Lift = [name: string, kg: number, reps: number, rpe?: number];
function done(daysAgo: number, lifts: Lift[]): LastSessionSummary {
  const ts = MONDAY.getTime() - daysAgo * DAY;
  return {
    title: 'Antrenament', meta: '', ts,
    exercises: lifts.map(([engineName, kg, reps, rpe = 7.5]) => ({
      exerciseId: engineName, exerciseName: engineName, engineName, totalVolume: 0, peakOneRM: 0, rpe,
      sets: [0, 1, 2].map((i) => ({ kg, reps, rating: 'potrivit' as const, timestamp: ts - (3 - i) * 180000 })),
    })),
  } as LastSessionSummary;
}
/** Seven weeks of push days, the help going down to `last` kg. */
const weeks = (last: number, reps = 10, rpe = 7.5): LastSessionSummary[] =>
  [46, 39, 32, 25, 18, 11, 4].map((d, i) => done(d, [[HELP, i < 4 ? last + 5 * (4 - i) : last, reps, rpe]]));

async function plan(sessions: LastSessionSummary[], at: Date, flags: Record<string, boolean> = {}) {
  vi.setSystemTime(at);
  localStorage.setItem('_devFlags', JSON.stringify(flags));
  useOnboardingStore.setState({
    data: { age: 34, sex: 'm', goal: 'masa', frequency: '5', experience: 'intermediar', weight: 80, height: 179,
      trainingType: 'gym', focusPreset: 'balanced', focusPresetPickedAt: null } as never,
    completed: true, completedAt: MONDAY.getTime() - 90 * DAY,
  });
  const logs = sessions.flatMap((s) => s.exercises!.flatMap((e) => e.sets.map((x, i) => ({
    ex: e.engineName!, w: x.kg, kg: x.kg, reps: String(x.reps), set: i + 1, sets: 1, rpe: (e as { rpe?: number }).rpe, ts: x.timestamp!, session: s.ts,
  }))));
  localStorage.setItem('logs', JSON.stringify(logs.sort((a, b) => b.ts - a.ts)));
  useWorkoutStore.setState({ history: {}, sessionsHistory: [...sessions].sort((a, b) => a.ts - b.ts), lastSession: null, sessionTimeBudgetMin: null });
  return composePlannedWorkoutToday(at);
}
/** The first day that plans one of `names`, in a normal week or in the lighter one. */
async function dayWith(sessions: LastSessionSummary[], names: string[], flags: Record<string, boolean> = {}, week = 'normal') {
  for (const d of [0, 1, 2, 4, 5, 7, 8, 9, 11, 12]) {
    const at = new Date(MONDAY.getTime() + d * DAY);
    const w = await plan(sessions, at, flags).catch(() => null);
    const ex = w?.exercises.find((e) => names.includes(e.engineName!));
    if (w && ex && w.intensityMod === week) return { w, ex, at };
  }
  return null;
}

beforeEach(() => { localStorage.clear(); vi.useFakeTimers({ toFake: ['Date'] }); });
afterEach(() => vi.useRealTimers());

describe('assisted dips with little help', () => {
  it('10 kg of help for 10 reps: one question, and only with the flag', async () => {
    const got = (await dayWith(weeks(10), [HELP]))!;
    expect(got.w.liftProposal).toEqual({ from: HELP, to: 'Dip', reason: 'free' });
    expect((await dayWith(weeks(10), [HELP], { dp_assisted_to_free_v1: false }))!.w.liftProposal?.reason).not.toBe('free');
  });

  it.each([
    ['25 kg of help', weeks(25)],
    ['every session hard', weeks(10, 10, 9.5)],
    ['under the reps asked', weeks(10, 5)],
    ['back after a month', weeks(10).slice(0, 4)],
  ])('no question: %s', async (_, sessions) => {
    const got = await dayWith(sessions, [HELP]);
    expect(got).not.toBeNull();
    expect(got!.w.liftProposal?.reason).not.toBe('free');
  });

  it('no question in a lighter week', async () => {
    expect((await dayWith(weeks(10), [HELP], {}, 'minus'))!.w.liftProposal).toBeUndefined();
  });

  it('no question when dips are off his list; a no keeps it quiet', async () => {
    const { at } = (await dayWith(weeks(10), [HELP]))!;
    localStorage.setItem('wv2-equipment-missing-exercises', JSON.stringify(['Dip']));
    expect((await plan(weeks(10), at))!.liftProposal?.to).not.toBe('Dip');
    localStorage.removeItem('wv2-equipment-missing-exercises');
    answerProposal({ from: HELP, to: 'Dip', reason: 'free' }, 'no', at.getTime());
    expect((await plan(weeks(10), at))!.liftProposal).toBeUndefined();
    expect(readProposals().refused).toEqual(['Dip']);
  });

  it('after a yes: free dips in its place, a few reps, no added weight; then one more', async () => {
    const { at, ex } = (await dayWith(weeks(10), [HELP]))!;
    answerProposal({ from: HELP, to: 'Dip', reason: 'free' }, 'yes', at.getTime());
    const first = (await plan(weeks(10), at))!.exercises;
    expect(first.map((e) => e.engineName)).not.toContain(HELP);
    const dip = first.find((e) => e.engineName === 'Dip')!;
    expect([dip.targetKg, dip.targetReps]).toEqual([0, 4]);
    expect(dip.sets).toBeLessThanOrEqual(ex.sets);

    const after = done(-(at.getTime() - MONDAY.getTime()) / DAY, [['Dip', 80, 4]]);
    const next = await plan([...weeks(10), after], new Date(at.getTime() + 7 * DAY));
    const again = next!.exercises.find((e) => e.engineName === 'Dip')!;
    expect([again.targetKg, again.targetReps]).toEqual([0, 5]);
  });

  it('the way from 4 free reps to the usual range never jumps', async () => {
    const { at } = (await dayWith(weeks(10), [HELP]))!;
    answerProposal({ from: HELP, to: 'Dip', reason: 'free' }, 'yes', at.getTime());
    const sessions = weeks(10);
    const asked: string[] = [];
    for (let w = 0; w < 7; w++) {
      const day = new Date(at.getTime() + 7 * w * DAY);
      const dip = (await plan(sessions, day))!.exercises.find((e) => e.engineName === 'Dip')!;
      asked.push(`${dip.targetKg}x${dip.targetReps}`);
      sessions.push(done(-(day.getTime() - MONDAY.getTime()) / DAY, [['Dip', 80 + dip.targetKg, dip.targetReps]]));
    }
    expect(asked).toEqual(['0x4', '0x5', '0x6', '0x7', '0x8', '0x9', '0x10']);
  });

  it('somebody without assisted lifts gets the same plan', async () => {
    const his = [46, 39, 32, 25, 18, 11, 4].map((d) => done(d, [['Flat DB Press', 30, 9], ['Pull-up', 80, 7], ['Dip', 80, 9], ['Leg Curl', 45, 12]]));
    for (const d of [0, 1, 2, 4, 5]) {
      const at = new Date(MONDAY.getTime() + d * DAY);
      expect(await plan(his, at)).toEqual(await plan(his, at, { dp_assisted_to_free_v1: false }));
    }
  });

  it('one session back on the assisted one undoes it, with the help he had', async () => {
    const { at } = (await dayWith(weeks(10), [HELP]))!;
    answerProposal({ from: HELP, to: 'Dip', reason: 'free' }, 'yes', MONDAY.getTime() - 2 * DAY);
    const back = [...weeks(10).slice(0, 6), done(1, [[HELP, 10, 10]])];
    const now = (await plan(back, at))!.exercises;
    const again = now.find((e) => e.engineName === HELP)!;
    expect(now.map((e) => e.engineName)).not.toContain('Dip');
    expect(again.targetKg).toBe(10);
    expect(again.recReason?.status).not.toBe('RETURN DELOAD');
  });
});
