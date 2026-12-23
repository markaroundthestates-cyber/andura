// Istoric and the engine's log hold the same corrected sets, whatever device corrected them
// (sync audit 12-23). Real values: Leg Press, two devices, one of them offline.
import { describe, it, expect, afterEach, vi } from 'vitest';
import { Sim, type Device } from './sim';
import { onboard } from './ops';
import { agreeWithLogs, streakOfBoth } from '../../../stores/workoutStore.logic';
import { correctionMark, laterRow } from '../../../../util/correctedRow.js';
import type { LastSessionSummary, LogEntry } from '../../../stores/workoutStore';

vi.setConfig({ testTimeout: 120_000 });
const T0 = Date.parse('2026-12-07T07:00:00Z');
const MIN = 60_000;
const DAY = 24 * 60 * MIN;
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
const badges = (d: Device) => sim.on(d, (m) => ({
  history: m.w.getState().sessionsHistory.flatMap((s: LastSessionSummary) => s.exercises!.flatMap((e) => e.sets.filter((x) => x.isPR).map((x) => x.kg))),
  logs: ((m.db.get('logs') ?? []) as LogEntry[]).filter((r) => r.isPR).map((r) => r.w),
}));
const records = (d: Device) => sim.on(d, (m) => ((m.db.get('pr-records') ?? []) as Array<{ kg: number }>).map((r) => r.kg));
/** Time goes by with the app in the background on every device. */
const days = async (ms: number) => { for (const d of sim.devices) await sim.setVisible(d, false); await sim.advance(ms); for (const d of sim.devices) await sim.setVisible(d, true); };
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
  it('a set deleted here does not undo a correction of the next one made there', async () => {
    const [a, b] = await two();
    const ts = await train(a, [[100, 10], [110, 10]]); await sim.advance(2 * MIN);
    await sim.setOnline(b, false);
    await fix(b, ts, 1, 115); await sim.advance(MIN);
    await sim.on(a, (m) => m.w.getState().deleteHistorySet(ts, 'ex-0', 0)); await sim.advance(MIN);
    await sim.setOnline(b, true); await sim.advance(10 * MIN);
    for (const d of [a, b]) expect(await kgs(d)).toEqual({ history: [115], logs: [115] });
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

describe('a badge worked out again is not a correction', () => {
  it('an older session corrected later does not undo a correction of a newer one', async () => {
    const [a, b] = await two();
    const first = await train(a, [[100, 10]]); await days(2 * DAY);
    const second = await train(a, [[120, 10]]); await sim.advance(3 * MIN);
    await sim.setOnline(b, false);
    await fix(b, second, 0, 102); await sim.advance(MIN);
    await fix(a, first, 0, 130); await sim.advance(MIN);
    await sim.setOnline(b, true); await sim.advance(10 * MIN);
    for (const d of [a, b]) {
      expect(await kgs(d)).toEqual({ history: [130, 102], logs: [130, 102] });
      expect(await badges(d)).toEqual({ history: [], logs: [] }); // 102 is no record after 130
    }
    expect(await quiet()).toBe(0);
  });

  it('the other device works the badges out too', async () => {
    const [a, b] = await two();
    const first = await train(a, [[100, 10]]); await days(DAY);
    await train(a, [[105, 10]]); await sim.advance(3 * MIN);
    expect(await badges(b)).toEqual({ history: [105], logs: [105] });
    await fix(a, first, 0, 110); await sim.advance(5 * MIN);
    for (const d of [a, b]) expect(await badges(d)).toEqual({ history: [], logs: [] });
    expect(await quiet()).toBe(0);
  });
});

type Row = { w: number; reps: string; rpe: number; editedAt?: number; was?: string[]; seen?: number[] };
describe('laterRow', () => {
  const T = 1_796_626_080_000;
  const old: Row = { w: 120, reps: '10', rpe: 7.5 };
  const fixed: Row = { w: 102, reps: '10', rpe: 7.5, editedAt: T, ...correctionMark(old, T) };
  it('a 0.81 or published client re-stamped the old value a minute later: the correction stays', () => {
    const restamped = { ...old, editedAt: T + 60_000 };
    for (const r of [laterRow(fixed, restamped), laterRow(restamped, fixed)]) expect(r).toMatchObject({ w: 102, editedAt: T + 60_001 });
  });
  it('put back to 120 by someone who saw the 102: 120 stays', () => {
    const back = { ...fixed, w: 120, editedAt: T + 60_000 }; // the mark is carried along
    expect(laterRow(fixed, back)).toBe(back);
  });
  it('another value, or no mark at all: the later one', () => {
    const other = { w: 115, reps: '10', rpe: 7.5, editedAt: T + 60_000 };
    expect(laterRow(fixed, other)).toBe(other);
    expect(laterRow({ ...old, editedAt: T }, other)).toBe(other);
    expect(laterRow(fixed, { ...old })).toBe(fixed);
  });
});

describe('laterRow, a set corrected twice', () => {
  it('the first value, stamped again by an old client, does not come back', () => {
    const T = 1_796_626_080_000;
    const first: Row = { w: 120, reps: '10', rpe: 7.5 };
    const second: Row = { ...first, w: 102, editedAt: T, ...correctionMark(first, T) };
    const third: Row = { ...second, w: 104, editedAt: T + 1000, ...correctionMark(second, T + 1000) };
    expect(laterRow(third, { ...first, editedAt: T + 60_000 })).toMatchObject({ w: 104 });
    expect(laterRow(third, { ...second, editedAt: T + 60_000 })).toMatchObject({ w: 104 });
  });
});

describe('a clock that ran five hours ahead', () => {
  it('two devices correcting after it do not tie: one value on all, then silence', async () => {
    const [a, b] = await two();
    const fast = await sim.addDevice('fast', 5 * 60 * MIN); await sim.advance(MIN);
    const ts = await train(a, [[100, 10]]); await sim.advance(2 * MIN);
    const both = async (d: Device, weight: number, kg: number) => { await sim.on(d, (m) => m.p.getState().addWeightEntry({ kg: weight, date: '2026-12-07' })); await fix(d, ts, 0, kg); };
    await both(fast, 84, 101); await sim.advance(5 * MIN);
    await sim.setOnline(a, false); await sim.setOnline(b, false);
    await both(a, 85.1, 95); await sim.advance(61_234);
    await both(b, 89.5, 97.5); await sim.advance(MIN);
    await sim.setOnline(a, true); await sim.setOnline(b, true); await sim.advance(20 * MIN);
    const seen = [];
    for (const d of [a, b, fast]) seen.push(JSON.stringify([await kgs(d), await sim.on(d, (m) => m.p.getState().weightLog.map((e: { kg: number }) => e.kg))]));
    expect(new Set(seen).size).toBe(1);
    expect(await quiet()).toBe(0);
  });
});

describe('two devices settle, then stop writing', () => {
  it('a deleted session and a correction: the same record on both', async () => {
    const [a, b] = await two();
    const first = await train(a, [[80, 8]]); await days(DAY);
    const second = await train(a, [[85, 8]]); await sim.advance(3 * MIN);
    await sim.setOnline(b, false);
    await sim.on(a, (m) => m.w.getState().deleteSession(second)); await sim.advance(MIN);
    await fix(b, first, 0, 82, 8); await sim.advance(10_000);
    await sim.setOnline(b, true); await sim.advance(10 * MIN);
    for (const d of [a, b]) expect(await records(d)).toEqual([82]);
    expect(await quiet()).toBe(0);
  });

  it('a deleted set and a correction: gone from the last session too', async () => {
    const [a, b] = await two();
    const ts = await train(a, [[80, 8], [85, 8]]); await sim.advance(3 * MIN);
    await sim.setOnline(b, false);
    await sim.on(a, (m) => m.w.getState().deleteHistorySet(ts, 'ex-0', 1)); await sim.advance(MIN);
    await fix(b, ts, 0, 82, 8); await sim.advance(10_000);
    await sim.setOnline(b, true); await sim.advance(10 * MIN);
    for (const d of [a, b]) {
      expect(await kgs(d)).toEqual({ history: [82], logs: [82] });
      expect(await sim.on(d, (m) => m.w.getState().lastSession.exercises[0].sets.map((s: { kg: number }) => s.kg))).toEqual([82]);
      expect(await records(d)).toEqual([82]);
    }
    expect(await quiet()).toBe(0);
  });
});

describe('the streak of workouts split between two devices', () => {
  it('Mon, Tue and an offline Thu on the phone, Fri on the web: 4', async () => {
    const [a, b] = await two(); // plan: Mon Tue Thu Fri
    await train(a, [[100, 10]]); await days(DAY);
    await train(a, [[100, 10]]); await days(2 * DAY);
    await sim.setOnline(a, false);
    await train(a, [[100, 10]]); await days(DAY);
    await train(b, [[100, 10]]);
    await sim.setOnline(a, true); await sim.advance(5 * MIN);
    for (const d of [a, b]) expect(await sim.on(d, (m) => [m.w.getState().streak, m.w.getState().lastStreakDate])).toEqual([4, '2026-12-11']);
    expect(await quiet()).toBe(0);
  });
});

describe('streakOfBoth', () => {
  const week = [true, true, false, true, true, false, false];
  const on = (...days: string[]) => days.map((d) => ({ title: 'S', meta: '', ts: Date.parse(`${d}T10:00:00Z`), sets: 1, durationMin: 15, volumeKg: 0 })) as unknown as LastSessionSummary[];
  it('a planned day nobody trained breaks it', () => {
    expect(streakOfBoth({ streak: 1, date: '2026-12-11' }, { streak: 2, date: '2026-12-08' }, on('2026-12-07', '2026-12-08', '2026-12-11'), true, week)).toBe(1);
  });
  it('a session deleted since does not take it back', () => {
    expect(streakOfBoth({ streak: 4, date: '2026-12-11' }, { streak: 3, date: '2026-12-10' }, on('2026-12-11'), true, week)).toBe(4);
  });
  it('a history that no longer goes back that far keeps the older count', () => {
    expect(streakOfBoth({ streak: 1, date: '2026-12-11' }, { streak: 30, date: '2026-12-10' }, on('2026-12-10', '2026-12-11'), false, week)).toBe(31);
  });
});

describe('a device closed for months', () => {
  it('does not bring back a set deleted meanwhile; the old marks leave and nobody argues', async () => {
    const [a, b] = await two();
    const ts = await train(a, [[80, 8], [85, 8], [140, 8]]); await sim.advance(3 * MIN);
    const gone = await train(a, [[60, 8]]); await sim.advance(3 * MIN);
    b.life++; b.listeners.clear(); // closed
    await sim.on(a, (m) => { m.w.getState().deleteHistorySet(ts, 'ex-0', 2); m.w.getState().deleteSession(gone); });
    await sim.advance(MIN);
    a.life++; a.listeners.clear();
    await sim.advance(95 * DAY);
    await sim.restart(a); await sim.advance(5 * MIN);
    await sim.restart(b); await sim.advance(5 * MIN);
    for (const d of [a, b]) {
      expect(await kgs(d)).toEqual({ history: [80, 85], logs: [80, 85] });
      expect(await sim.on(d, (m) => Object.values(m.db.get('tombstones')).map((x) => (x as { key: string }).key))).toEqual(['logs:set']);
    }
    expect(await quiet()).toBe(0);
  });
});

describe('values nobody chose', () => {
  it('a class logged before the stamps: its duration on both, then silence', async () => {
    sim = new Sim(1, T0); sim.install();
    const a = await sim.addDevice('phone', 0, { 'wv2-aerobic-store': JSON.stringify({ state: { sessions: [{ date: '2026-02-01', type: 'zumba', minutes: 45, kcal: 200, ts: T0 - 300 * DAY }], lastDuration: 45 }, version: 1 }) });
    await onboard(sim, a); await sim.advance(MIN);
    const b = await sim.addDevice('web'); await sim.advance(2 * MIN);
    for (const d of [a, b]) expect(await sim.on(d, (m) => m.a.getState().lastDuration)).toBe(45);
    expect(await quiet()).toBe(0);
  });

  it('the onboarding weight never replaces a weigh-in of that morning', async () => {
    const [a] = await two();
    await sim.on(a, (m) => m.p.getState().addWeightEntry({ kg: 81.4, date: '2026-12-07' })); await sim.advance(MIN);
    let down = true;
    sim.failGet = (d) => down && d.id === 'new';
    const n = await sim.addDevice('new'); await sim.advance(10_000);
    await onboard(sim, n);
    await sim.on(n, (m) => m.p.getState().seedFromProfileIfEmpty(85, '2026-12-07'));
    await sim.advance(20_000);
    down = false; await sim.advance(3 * MIN);
    for (const d of [a, n]) expect(await sim.on(d, (m) => m.p.getState().weightLog.map((e: { kg: number }) => e.kg))).toEqual([81.4]);
    // A weigh-in typed over the onboarding weight counts as usual.
    await sim.on(n, (m) => m.p.getState().addWeightEntry({ kg: 81.2, date: '2026-12-07' })); await sim.advance(MIN);
    expect(await sim.on(a, (m) => m.p.getState().weightLog[0].kg)).toBe(81.2);
  });
});
