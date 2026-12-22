// A set deleted from History on one phone stays deleted on every device and in the cloud,
// also when the other phone was offline or corrected the same session later.
import { describe, it, expect, afterEach, vi } from 'vitest';
import { Sim, type Device } from './sim';
import { onboard } from './ops';

vi.setConfig({ testTimeout: 60_000 });
const T0 = Date.parse('2026-12-07T07:00:00Z');
let sim: Sim;
afterEach(() => { sim?.uninstall(); });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const cloud = (path: string) => sim.server.get(`users/uid-sim/${path}`) as any;
const KGS = [80, 85, 140];

/** Phone a trains (80, 85, 140 x 8), phone b has pulled it. */
async function twoPhones(kgs = KGS): Promise<{ a: Device; b: Device; ts: number }> {
  sim = new Sim(1, T0);
  sim.install();
  const a = await sim.addDevice('a');
  await onboard(sim, a);
  const ts = await sim.on(a, (m) => {
    const now = Date.now();
    m.w.getState().startSession(now - 900_000);
    m.w.getState().finishSession({
      title: 'Legs', meta: '', sets: kgs.length, volumeKg: kgs.reduce((v, kg) => v + kg * 8, 0), durationMin: 15, ts: now, rating: 'normala',
      exercises: [{ exerciseId: 'ex-0', exerciseName: 'Presa picioare', engineName: 'Leg Press', totalVolume: 0, peakOneRM: 0,
        sets: kgs.map((kg, i) => ({ kg, reps: 8, rating: 'potrivit' as const, timestamp: now - 800_000 + i * 150_000 })) }],
    });
    m.pr.refreshPRRecordsFromLogs();
    return now;
  });
  await sim.advance(30_000);
  const b = await sim.addDevice('b');
  await sim.advance(60_000);
  expect(await seen(b)).toMatchObject({ sets: kgs, rows: kgs });
  return { a, b, ts };
}
const seen = (d: Device) => sim.on(d, (m) => {
  const s = m.w.getState().sessionsHistory[0];
  const rows = ((m.db.get('logs') ?? []) as Array<{ ts: number; w: number; set: number }>).sort((x, y) => x.ts - y.ts);
  return {
    sets: (s?.exercises?.[0]?.sets ?? []).map((x: { kg: number }) => x.kg), total: s?.sets, volumeKg: s?.volumeKg,
    rows: rows.map((r) => r.w), nos: rows.map((r) => r.set),
    record: ((m.db.get('pr-records') ?? []) as Array<{ kg: number }>).map((r) => r.kg),
  };
});
const remove = (d: Device, ts: number, i: number) => sim.on(d, (m) => m.w.getState().deleteHistorySet(ts, 'ex-0', i));
const AFTER = { sets: [80, 140], total: 2, volumeKg: 1760, rows: [80, 140], nos: [1, 2] };

describe('a set deleted from History', () => {
  it('is gone on the other phone, in the cloud and after a restart; its record too', async () => {
    const { a, b, ts } = await twoPhones();
    await remove(a, ts, 2);
    await sim.advance(180_000);
    for (const d of [a, b]) {
      await sim.restart(d);
      await sim.advance(60_000);
      expect(await seen(d)).toEqual({ sets: [80, 85], total: 2, volumeKg: 1320, rows: [80, 85], nos: [1, 2], record: [85] });
    }
    expect(cloud('logs')).toHaveLength(2);
    expect(cloud('wv2/workout/data/sessionsHistory')[0].exercises[0].sets).toHaveLength(2);
  });

  it('stays gone when the other phone was offline and corrected the same session later', async () => {
    const { a, b, ts } = await twoPhones();
    await sim.setOnline(b, false);
    await remove(a, ts, 1);
    await sim.advance(60_000);
    await sim.on(b, (m) => m.w.getState().editHistorySet(ts, 'ex-0', 0, { kg: 82, reps: 8 }));
    await sim.advance(10_000);
    await sim.setOnline(b, true);
    await sim.advance(400_000);
    for (const d of [a, b]) {
      const s = await seen(d);
      expect(s).toMatchObject({ sets: [82, 140], total: 2, volumeKg: 1776, rows: [82, 140] });
    }
    expect(cloud('wv2/workout/data/sessionsHistory')[0].exercises[0].sets).toHaveLength(2);
  });

  it('deleted offline, it wins over the copy the cloud still has', async () => {
    const { a, b, ts } = await twoPhones();
    await sim.setOnline(a, false);
    await remove(a, ts, 1);
    await sim.restart(a);
    await sim.advance(10_000);
    await sim.setOnline(a, true);
    await sim.advance(300_000);
    expect(await seen(a)).toMatchObject(AFTER);
    expect(await seen(b)).toMatchObject(AFTER);
  });

  it('two phones delete the last two sets, one each: the session is deleted', async () => {
    const { a, b, ts } = await twoPhones([80, 85]);
    await sim.setOnline(b, false);
    await remove(a, ts, 0);
    await sim.advance(30_000);
    await remove(b, ts, 1);
    await sim.setOnline(b, true);
    await sim.advance(400_000);
    for (const d of [a, b]) expect(await seen(d)).toMatchObject({ sets: [], rows: [], total: undefined });
    expect(cloud('wv2/workout/data/deletedSessionTs')).toEqual([ts]);
  });

  it('the sync goes quiet afterwards', async () => {
    const { a, ts } = await twoPhones();
    await remove(a, ts, 1);
    await sim.advance(400_000);
    const sent = sim.server.patches.length;
    await sim.advance(900_000);
    expect(sim.server.patches.length).toBe(sent);
  });
});
