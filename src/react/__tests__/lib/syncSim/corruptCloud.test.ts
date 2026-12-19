// Audit 12-20: damaged or half-empty records in the account must not stop the sync, invent
// sessions or wipe the good records next to them. Synthetic data only.
import { describe, it, expect, afterEach, vi } from 'vitest';
import { Sim, type Device } from './sim';

vi.setConfig({ testTimeout: 60_000 });
const T0 = Date.parse('2026-12-07T07:00:00Z');
let sim: Sim;
afterEach(() => { sim?.uninstall(); });

const row = (ts: number, ex = 'Leg Press') => ({ date: '2026-12-01', ex, w: 80, kg: 80, set: 1, sets: 1, reps: '8', ts, session: 1 });
const sess = (ts: number) => ({ title: 'S', meta: '', ts, exercises: [{ exerciseId: 'a', exerciseName: 'A', engineName: 'Leg Press', totalVolume: 1, peakOneRM: 1, sets: [{ kg: 80, reps: 8, rating: 'potrivit', timestamp: ts - 1 }] }] });

/** A device with its own data whose account then holds `flat` / `wv2` as written below. */
async function pull(flat: Record<string, unknown>, wv2: Record<string, unknown> = {}): Promise<Device> {
  sim = new Sim(1, T0);
  sim.install();
  const d = await sim.addDevice('apk');
  await sim.on(d, (m) => { m.db.set('logs', [row(100)]); m.w.setState({ sessionsHistory: [sess(101)] }); });
  await sim.advance(10_000);
  const user = (sim.server.root.users as Record<string, Record<string, unknown>>)['uid-sim']!;
  Object.assign(user, flat);
  user.wv2 = { ...(user.wv2 as object), ...Object.fromEntries(Object.entries(wv2).map(([k, data]) => [k, { data, updatedAt: T0 }])) };
  await sim.advance(200_000);
  return d;
}
const logs = (d: Device) => sim.on(d, (m) => (m.db.get('logs') as Array<{ ts: number }>).map((l) => l.ts).sort());
const sessions = (d: Device) => sim.on(d, (m) => (m.w.getState().sessionsHistory as Array<{ ts: number }>).map((s) => s.ts).sort());

describe('damaged account data', () => {
  it('a hole in the cloud log does not stop the pull of everything else', async () => {
    const d = await pull({ logs: [row(200), null, row(300)], kcals: { '2026-12-01': 2100 } });
    expect(await logs(d)).toEqual([100, 200, 300]);
    expect(await sim.on(d, (m) => m.db.get('kcals'))).toEqual({ '2026-12-01': 2100 });
  });

  it('a sparse log (an object of rows) stays a log', async () => {
    expect(await logs(await pull({ logs: { 0: row(200), 9: row(300) } }))).toEqual([100, 200, 300]);
  });

  it('holes and sparse lists in the history add no empty session and lose none', async () => {
    expect(await sessions(await pull({}, { workout: { sessionsHistory: [sess(200), null, sess(300)] } }))).toEqual([101, 200, 300]);
    sim.uninstall();
    expect(await sessions(await pull({}, { workout: { sessionsHistory: { 0: sess(200), 9: sess(300) } } }))).toEqual([101, 200, 300]);
  });

  it('a sparse deletion list still deletes', async () => {
    expect(await sessions(await pull({}, { workout: { sessionsHistory: [sess(200), sess(300)], deletedSessionTs: { 4: 300 } } }))).toEqual([101, 200]);
  });

  it('wrong types everywhere: the good data survives and the sync goes quiet', async () => {
    const d = await pull(
      { logs: 'x', kcals: 7, tombstones: [1], 'pr-records': { a: 1 }, 'dp-cal-factors': 'bad', 'dp-gyms': 5, '_lww_phase-override': 'CUT', '_lww_dp-gyms': { ts: 'x' } },
      { workout: { sessionsHistory: 'no', streak: 'x', lastSession: 4, deletedSessionTs: 'x' }, progres: { weightLog: 3, bodyData: 'x', targetObiectiv: 9 }, nutrition: { dailyLog: { a: 1 } }, aerobic: { sessions: 'x', deletedTs: 2, subjectiveAt: 5, subjectiveByDate: 'x' }, schedule: { days: 'x' }, settings: 'x', onboarding: { data: 'x' } },
    );
    expect(await logs(d)).toEqual([100]);
    expect(await sessions(d)).toEqual([101]);
    const sent = sim.server.patches.length;
    await sim.advance(600_000);
    expect(sim.server.patches.length).toBe(sent);
  });
});
