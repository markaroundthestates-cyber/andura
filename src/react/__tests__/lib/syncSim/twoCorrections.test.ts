// Istoric and the engine's log hold the same corrected sets, whatever device corrected them
// (sync audit 12-23). Real values: Leg Press, two devices, one of them offline.
import { describe, it, expect, afterEach, vi } from 'vitest';
import { Sim, type Device } from './sim';
import { onboard } from './ops';
import { agreeWithLogs } from '../../../stores/workoutStore.logic';
import type { LastSessionSummary, LogEntry } from '../../../stores/workoutStore';

vi.setConfig({ testTimeout: 120_000 });
const T0 = Date.parse('2026-12-07T07:00:00Z');
const MIN = 60_000;
let sim: Sim;
afterEach(() => { sim?.uninstall(); });

async function two(): Promise<[Device, Device]> {
  sim = new Sim(1, T0); sim.install();
  const a = await sim.addDevice('phone'); await onboard(sim, a);
  await sim.advance(20_000);
  const b = await sim.addDevice('web'); await sim.advance(MIN);
  return [a, b];
}
const train = (d: Device, sets: Array<[number, number]>) => sim.on(d, (m) => {
  const now = Date.now();
  m.w.getState().startSession(now - 15 * MIN);
  const exercises = m.pr.enrichExercisesWithPR([{ exerciseId: 'ex-0', exerciseName: 'Presa picioare', engineName: 'Leg Press', totalVolume: 0, peakOneRM: 0,
    sets: sets.map(([kg, reps], i) => ({ kg, reps, rating: 'potrivit' as const, timestamp: now - 13 * MIN + i * 150_000 })) }], m.db.get('logs') ?? []);
  m.w.getState().finishSession({ title: 'S', meta: '', sets: sets.length, volumeKg: sets.reduce((v, [k, r]) => v + k * r, 0), durationMin: 15, ts: now, rating: 'normala', exercises });
  m.w.getState().incrementStreak(now);
  m.pr.refreshPRRecordsFromLogs();
  return now;
});
const fix = (d: Device, ts: number, i: number, kg: number, reps = 10) => sim.on(d, (m) => m.w.getState().editHistorySet(ts, 'ex-0', i, { kg, reps }));
const kgs = (d: Device) => sim.on(d, (m) => ({
  history: m.w.getState().sessionsHistory.flatMap((s: LastSessionSummary) => s.exercises!.flatMap((e) => e.sets.map((x) => x.kg))),
  logs: ((m.db.get('logs') ?? []) as LogEntry[]).slice().sort((x, y) => x.ts - y.ts).map((r) => r.w),
}));
const quiet = async () => { const n = sim.server.patches.length; await sim.advance(60 * MIN); return sim.server.patches.length - n; };

describe('corrections made on two devices', () => {
  it('two sets of one session: both corrections stay, in Istoric and in the log', async () => {
    const [a, b] = await two();
    const ts = await train(a, [[100, 10], [110, 10], [120, 8]]); await sim.advance(2 * MIN);
    await sim.setOnline(b, false);
    await fix(b, ts, 0, 90); await sim.advance(MIN);
    await fix(a, ts, 2, 125, 8); await sim.advance(MIN);
    await sim.setOnline(b, true); await sim.advance(10 * MIN);
    for (const d of [a, b]) expect(await kgs(d)).toEqual({ history: [90, 110, 125], logs: [90, 110, 125] });
    expect(await sim.on(a, (m) => m.w.getState().sessionsHistory[0].volumeKg)).toBe(90 * 10 + 110 * 10 + 125 * 8);
    expect(await quiet()).toBe(0);
  });

  it('the same set corrected on both: the later correction, everywhere', async () => {
    const [a, b] = await two();
    const ts = await train(a, [[100, 10], [110, 10]]); await sim.advance(2 * MIN);
    await sim.setOnline(b, false);
    await fix(b, ts, 0, 90); await sim.advance(MIN);
    await fix(a, ts, 0, 95); await sim.advance(MIN);
    await sim.setOnline(b, true); await sim.advance(10 * MIN);
    for (const d of [a, b]) expect(await kgs(d)).toEqual({ history: [95, 110], logs: [95, 110] });
    expect(await quiet()).toBe(0);
  });
});

describe('agreeWithLogs', () => {
  const session = (kg: number, over: object = {}) => ({ title: 'S', meta: '', ts: T0, sets: 1, volumeKg: kg * 10, durationMin: 15, ...over,
    exercises: [{ exerciseId: 'ex-0', exerciseName: 'Leg Press', engineName: 'Leg Press', totalVolume: 0, peakOneRM: 0, sets: [{ kg, reps: 10, rating: 'potrivit', timestamp: T0 - 1000 }] }] }) as unknown as LastSessionSummary;
  const row = (w: number, over: object = {}) => ({ ts: T0 - 1000, ex: 'Leg Press', w, kg: w, reps: '10', rpe: 7.5, set: 1, sets: 1, date: '2026-12-07', session: T0 - 5000, ...over }) as LogEntry;
  const at = (s: LastSessionSummary, editedAt: number) => { s.exercises![0]!.sets[0]!.editedAt = editedAt; return s; };

  it('saved by 0.81 (stamp on the row only): the corrected row decides', () => {
    const met = agreeWithLogs([session(100, { editedAt: T0 + 900 })], [row(90, { editedAt: T0 + 800 })])!;
    expect(met.sessions[0]!.exercises![0]!.sets[0]).toMatchObject({ kg: 90, editedAt: T0 + 800 });
    expect(met.sessions[0]!.editedAt).toBe(T0 + 901);
    expect(agreeWithLogs(met.sessions, [row(90, { editedAt: T0 + 800 })])).toBeNull();
  });
  it('a correction the row never got (older stamp) goes into the row', () => {
    const met = agreeWithLogs([at(session(95), T0 + 900)], [row(90, { editedAt: T0 + 800 })])!;
    expect(met.logs![0]).toMatchObject({ w: 95, kg: 95, reps: '10', editedAt: T0 + 900 });
    expect(met.sessions[0]!.exercises![0]!.sets[0]!.kg).toBe(95);
  });
  it('an older client corrected Istoric before the row had arrived: the row takes it', () => {
    const met = agreeWithLogs([session(95, { editedAt: T0 + 900 })], [row(90)])!;
    expect(met.logs![0]).toMatchObject({ w: 95, editedAt: T0 + 900 });
  });
  it('nobody corrected it: a difference is left alone', () => {
    expect(agreeWithLogs([session(100)], [row(90)])).toBeNull();
  });
});
