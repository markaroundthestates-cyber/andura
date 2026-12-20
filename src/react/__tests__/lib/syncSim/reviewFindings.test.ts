// Independent review 12-20: writes that could be lost or overwritten by a stale device,
// and a damaged log landing on an empty phone.
import { describe, it, expect, afterEach, vi } from 'vitest';
import { Sim, type Device } from './sim';
import { onboard } from './ops';

vi.setConfig({ testTimeout: 60_000 });
const T0 = Date.parse('2026-12-07T07:00:00Z');
let sim: Sim;
afterEach(() => { sim?.uninstall(); });
const start = () => { sim = new Sim(1, T0); sim.install(); };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const cloud = (path: string) => sim.server.get(`users/uid-sim/${path}`) as any;
const weigh = (d: Device, date: string) => sim.on(d, (m) => m.p.getState().addWeightEntry({ kg: 80, date }));
const train = (d: Device) => sim.on(d, (m) => {
  const ts = Date.now();
  m.w.getState().startSession(ts - 60_000);
  m.w.getState().finishSession({ title: 'S', meta: '', sets: 1, volumeKg: 400, durationMin: 5, ts, rating: 'normala',
    exercises: [{ exerciseId: 'a', exerciseName: 'A', engineName: 'Leg Press', totalVolume: 400, peakOneRM: 60, sets: [{ kg: 50, reps: 8, rating: 'potrivit', timestamp: ts - 1000 }] }] });
});
const owes = (d: Device) => sim.on(d, (m) => [m.fb.hasPendingPush(), m.ss.hasPendingStorePushes()]);

describe('a write that never reached the cloud', () => {
  it('is still owed after the app was closed offline, so logout can warn', async () => {
    start();
    const d = await sim.addDevice('phone');
    await onboard(sim, d);
    await sim.advance(60_000);
    expect(await owes(d)).toEqual([false, false]);
    await sim.setOnline(d, false);
    await weigh(d, '2026-12-07');
    await train(d);
    await sim.advance(10_000);
    await sim.restart(d);
    await sim.advance(10_000);
    expect(await owes(d)).toEqual([true, true]);
    await sim.setOnline(d, true);
    await sim.advance(120_000);
    expect(await owes(d)).toEqual([false, false]);
    expect(cloud('wv2/progres/data/weightLog')).toHaveLength(1);
    expect(cloud('logs')).toHaveLength(1);
  });
});

describe('a device that was offline while another one wrote', () => {
  it('does not replace the other device\'s rows when its read fails and its write would pass', async () => {
    start();
    const a = await sim.addDevice('a');
    await onboard(sim, a);
    await weigh(a, '2026-12-01');
    await train(a);
    await sim.advance(30_000);
    const b = await sim.addDevice('b');
    await sim.advance(60_000);
    await sim.setOnline(b, false);
    await sim.fire(b, 'offline');
    await weigh(a, '2026-12-02');
    await train(a);
    await sim.advance(30_000);
    a.online = false; // signed out there: nobody puts the rows back
    await weigh(b, '2026-12-03');
    await train(b);
    await sim.advance(10_000);
    sim.failGet = (dev) => dev.id === 'b';
    await sim.setOnline(b, true);
    await sim.advance(60_000);
    await sim.setVisible(b, false);
    await sim.advance(10_000);
    expect([cloud('wv2/progres/data/weightLog').length, cloud('logs').length]).toEqual([2, 2]);
    sim.failGet = () => false;
    await sim.setVisible(b, true);
    await sim.advance(120_000);
    expect([cloud('wv2/progres/data/weightLog').length, cloud('wv2/workout/data/sessionsHistory').length, cloud('logs').length]).toEqual([3, 3, 3]);
  });

  it('still sends a finished session when the phone is locked right after a failed read', async () => {
    start();
    const d = await sim.addDevice('phone');
    await onboard(sim, d);
    await sim.advance(60_000);
    sim.failGet = () => true;
    await sim.advance(60_000);
    sim.failGet = () => false;
    await train(d);
    await sim.setVisible(d, false);
    await sim.advance(2000); // before the 3 s debounce
    expect([cloud('wv2/workout/data/sessionsHistory')?.length, cloud('logs')?.length]).toEqual([1, 1]);
  });
});

describe('a damaged log restored on a phone with no log', () => {
  const row = (ts: number) => ({ date: '2026-12-01', ex: 'Leg Press', w: 80, kg: 80, set: 1, sets: 1, reps: '8', ts, session: 1 });
  for (const [name, logs] of [['sparse', { 0: row(200), 9: row(300) }], ['with a hole', [row(200), null, row(300)]]] as const) {
    it(`${name}: stays a list and takes the next workout`, async () => {
      start();
      sim.server.root = { users: { 'uid-sim': { logs } } };
      const d = await sim.addDevice('new');
      await sim.advance(10_000);
      await train(d);
      const got = await sim.on(d, (m) => m.db.get('logs'));
      expect(Array.isArray(got)).toBe(true);
      expect(got).toHaveLength(3);
      expect(got.every(Boolean)).toBe(true);
    });
    it(`${name}: already damaged on the phone, the next workout is still saved`, async () => {
      start();
      const d = await sim.addDevice('phone');
      await sim.on(d, (m) => m.db.set('logs', logs));
      await train(d);
      const got = await sim.on(d, (m) => m.db.get('logs'));
      expect(Array.isArray(got) && got.length === 3 && got.every(Boolean)).toBe(true);
    });
  }
});

describe('a log with a hole on the phone', () => {
  const row = (ts: number) => ({ date: '2026-12-01', ex: 'Leg Press', w: 80, kg: 80, set: 1, sets: 1, reps: '8', ts, session: 1 });
  for (const [name, bad] of [['hole', [row(200), null, row(300)]], ['object', { 0: row(200), 9: row(300) }]] as const) {
    it(`${name}: the pull repairs it and the sync goes quiet`, async () => {
      start();
      sim.server.root = { users: { 'uid-sim': { logs: [row(300), row(200)] } } };
      const d = await sim.addDevice('phone');
      await sim.advance(60_000);
      await sim.on(d, (m) => m.db.set('logs', bad));
      await sim.advance(120_000);
      const got = await sim.on(d, (m) => m.db.get('logs'));
      expect(got.map((r: { ts: number }) => r.ts).sort()).toEqual([200, 300]);
      const sent = sim.server.patches.length;
      await sim.advance(600_000);
      expect(sim.server.patches.length).toBe(sent);
    });
  }
});

describe('a reset after a failed read', () => {
  it('does not bring the old cloud copy back when the cloud delete is late', async () => {
    start();
    const d = await sim.addDevice('phone');
    await onboard(sim, d);
    await weigh(d, '2026-12-01');
    await train(d);
    await sim.advance(60_000);
    sim.failGet = () => true;
    await sim.advance(60_000);
    sim.failGet = () => false;
    await sim.on(d, (m) => {
      m.ss.forgetStaleReads();
      m.p.getState().reset();
      m.db.set('logs', []);
    });
    await sim.advance(5000);
    expect(await sim.on(d, (m) => [m.p.getState().weightLog.length, m.db.get('logs').length])).toEqual([0, 0]);
    expect(cloud('wv2/progres/data/weightLog')).toBeNull();
  });
});

describe('two tabs', () => {
  it('a tab that does not hold the unsent write neither sends for it nor settles it', async () => {
    start();
    const one = await sim.addDevice('tab1');
    await onboard(sim, one);
    await sim.advance(60_000);
    const two = await sim.addDevice('tab2');
    two.storage = one.storage;
    await sim.restart(two);
    await sim.advance(60_000);
    await weigh(one, '2026-12-07');
    one.life++; // closed inside the 3 s debounce
    one.listeners.clear();
    await sim.advance(120_000);
    expect((await owes(two))[1]).toBe(true);
    await sim.restart(two);
    await sim.advance(120_000);
    expect((await owes(two))[1]).toBe(false);
    expect(cloud('wv2/progres/data/weightLog')).toHaveLength(1);
  });
});

describe('aerobic duration from a client without stamps', () => {
  it('a new phone takes the account\'s duration, not its own default', async () => {
    start();
    sim.server.root = { users: { 'uid-sim': { wv2: { aerobic: { data: { lastDuration: 35 }, updatedAt: T0 } } } } };
    const d = await sim.addDevice('new');
    await sim.advance(60_000);
    expect(await sim.on(d, (m) => m.a.getState().lastDuration)).toBe(35);
    expect(cloud('wv2/aerobic/data/lastDuration')).toBe(35);
  });
});

// Second review 12-20: requests that overlap. Each case holds the older one back on purpose.
describe('overlapping requests', () => {
  const dates = () => ((cloud('wv2/progres/data/weightLog') ?? []) as Array<{ date: string }>).map((w) => w.date).sort();
  const slow = (ms: number) => { sim.net = { ...sim.net, latency: [ms, ms] }; };
  const ready = async (id = 'phone') => {
    const d = await sim.addDevice(id);
    await onboard(sim, d);
    await weigh(d, '2026-12-01');
    await sim.advance(60_000);
    return d;
  };
  const secondTab = async (one: Device) => {
    const two = await sim.addDevice('tab2');
    two.storage = one.storage;
    await sim.restart(two);
    return two;
  };
  const kill = (d: Device) => { d.life++; d.listeners.clear(); };

  it('an older push never lands over a newer one', async () => {
    start();
    const d = await ready();
    const kg = (v: number) => sim.on(d, (m) => { m.p.getState().addWeightEntry({ kg: v, date: '2026-12-07' }); void m.ss.flushPendingStorePushes(true); });
    slow(4000);
    await kg(60);
    slow(50);
    await kg(65);
    await sim.advance(9000);
    const row = (cloud('wv2/progres/data/weightLog') as Array<{ date: string; kg: number }>).find((w) => w.date === '2026-12-07');
    expect(row?.kg).toBe(65);
    expect(await owes(d)).toEqual([false, false]);
  });

  it('a read that left before a reset brings nothing back', async () => {
    start();
    const d = await ready();
    sim.failGet = () => true;
    await sim.advance(50_000);
    sim.failGet = () => false;
    await weigh(d, '2026-12-07');
    slow(2500);
    await sim.on(d, (m) => { void m.ss.flushPendingStorePushes(true); });
    await sim.advance(3000); // the server has answered, the phone has not heard yet
    await sim.on(d, (m) => {
      m.ss.forgetStaleReads();
      m.p.getState().reset();
      delete (sim.server.root.users as Record<string, { wv2: Record<string, unknown> }>)['uid-sim']!.wv2.progres;
    });
    await sim.advance(60_000);
    expect(await sim.on(d, (m) => m.p.getState().weightLog)).toEqual([]);
    expect(dates()).toEqual([]);
  });

  it('a read that left before the signal dropped does not count as fresh', async () => {
    start();
    const b = await ready('b');
    const a = await sim.addDevice('a');
    await sim.advance(60_000);
    slow(3000);
    await sim.on(b, (m) => { void m.ss.hydrateStoresFromCloud(); });
    await sim.advance(4000);
    await sim.fire(b, 'offline');
    b.online = false;
    await sim.advance(4000);
    slow(50);
    await weigh(a, '2026-12-02');
    await sim.advance(10_000);
    a.online = false;
    await weigh(b, '2026-12-03');
    await sim.advance(10_000);
    b.online = true; // locked before any pull
    await sim.setVisible(b, false);
    await sim.advance(5000);
    expect(dates()).toEqual(['2026-12-01', '2026-12-02', '2026-12-03']);
  });

  it('one tab\'s answer does not settle what another tab wrote meanwhile', async () => {
    start();
    const one = await ready();
    const two = await secondTab(one);
    await sim.advance(60_000);
    slow(3000);
    await sim.on(one, (m) => { m.db.set('readiness', { '2026-12-06': 3 }); void m.fb.flushPendingPush(); });
    await sim.on(two, (m) => m.db.set('kcals', { '2026-12-07': 2100 }));
    kill(two);
    await sim.advance(6500);
    expect((await owes(one))[0]).toBe(true);
    slow(50);
    await sim.advance(60_000);
    expect(cloud('kcals')).toEqual({ '2026-12-07': 2100 });
    expect((await owes(one))[0]).toBe(false);
  });

  it('a tab that once took over a write does not settle the next one', async () => {
    start();
    const one = await ready();
    await weigh(one, '2026-12-06');
    const two = await secondTab(one); // opens while 12-06 is unsent
    await sim.advance(60_000);
    expect((await owes(two))[1]).toBe(false);
    await weigh(one, '2026-12-07');
    kill(one);
    await sim.setVisible(two, false);
    await sim.advance(10_000);
    expect((await owes(two))[1]).toBe(true);
  });

  it('a second write under a receipt another tab is sending stays owed', async () => {
    start();
    const one = await ready();
    const two = await secondTab(one);
    await sim.advance(60_000);
    await sim.on(two, (m) => m.db.set('kcals', { '2026-12-06': 2000 }));
    slow(3000);
    await sim.on(one, (m) => { void m.fb.flushPendingPush(); });
    await sim.advance(500);
    await sim.on(two, (m) => m.db.set('kcals', { '2026-12-06': 2000, '2026-12-07': 2100 }));
    kill(two);
    await sim.advance(6500);
    expect((await owes(one))[0]).toBe(true);
  });

  it('a second write after another tab took the first one over stays owed', async () => {
    start();
    const one = await ready();
    one.online = false;
    await sim.fire(one, 'offline');
    await weigh(one, '2026-12-06');
    await sim.advance(5000);
    const two = await sim.addDevice('tab2');
    two.storage = one.storage;
    two.online = false;
    await sim.restart(two);
    await weigh(one, '2026-12-07');
    kill(one);
    await sim.setOnline(two, true);
    await sim.advance(120_000);
    expect((await owes(two))[1]).toBe(true);
  });

  // The reset screen's order: stale marks, stores, storage, then the cloud delete.
  const reset = (d: Device) => sim.on(d, (m) => {
    m.ss.forgetStaleReads();
    m.p.getState().reset();
    m.dr.clearUserDataKeys();
    void m.dr.clearUserCloudData();
  });
  const left = async (d: Device) => [cloud('kcals'), dates(), await sim.on(d, (m) => [m.db.get('kcals'), m.p.getState().weightLog])];

  for (const how of ['queued', 'sent while leaving'] as const) {
    it(`a push on its way at reset (${how}) does not put the data back, nor does a pull meanwhile`, async () => {
      start();
      const d = await ready();
      await sim.on(d, (m) => m.db.set('kcals', { '2026-12-07': 2100 }));
      slow(6000);
      await sim.on(d, (m) => { void m.fb.flushPendingPush(); });
      if (how !== 'queued') {
        await weigh(d, '2026-12-07');
        await sim.setVisible(d, false);
        await sim.setVisible(d, true);
      }
      await sim.advance(200);
      slow(100);
      await reset(d);
      await sim.advance(1000);
      await sim.fire(d, 'online'); // an unthrottled pull while the delete is not final
      await sim.advance(180_000);
      expect(await left(d)).toEqual([null, [], [null, []]]);
    });
  }

  it('after a reset the sync works again', async () => {
    start();
    const d = await ready();
    await reset(d);
    await sim.advance(60_000);
    await weigh(d, '2026-12-08');
    await sim.on(d, (m) => m.db.set('kcals', { '2026-12-08': 1900 }));
    await sim.advance(60_000);
    expect([cloud('kcals'), dates()]).toEqual([{ '2026-12-08': 1900 }, ['2026-12-08']]);
  });

  for (const kind of ['store', 'flat'] as const) {
    it(`${kind}: locking the phone sends the last write even while an older push hangs`, async () => {
      start();
      const d = await ready();
      const write = (n: number) => (kind === 'store' ? weigh(d, `2026-12-0${n}`) : sim.on(d, (m) => m.db.set('kcals', { [`2026-12-0${n}`]: 2000 })));
      const has = () => (kind === 'store' ? dates().includes('2026-12-07') : !!cloud('kcals')?.['2026-12-07']);
      slow(6000);
      await write(6);
      await sim.advance(3200);
      slow(100);
      await write(7);
      await sim.setVisible(d, false);
      await sim.advance(2000);
      expect(has()).toBe(true);
      await sim.advance(20_000); // the hung one lands now, over it
      if (!has()) expect((await owes(d))[kind === 'store' ? 1 : 0]).toBe(true);
      await sim.setVisible(d, true);
      await sim.advance(60_000);
      expect([has(), (await owes(d))[kind === 'store' ? 1 : 0]]).toEqual([true, false]);
    });
  }

  it('a signal flap during the first read does not hold a new phone back', async () => {
    start();
    await ready();
    slow(1500);
    const n = await sim.addDevice('new');
    await sim.advance(3500);
    await sim.fire(n, 'offline');
    await sim.fire(n, 'online');
    await sim.advance(6000);
    expect(await sim.on(n, (m) => m.p.getState().weightLog.length)).toBe(1);
  });
});
