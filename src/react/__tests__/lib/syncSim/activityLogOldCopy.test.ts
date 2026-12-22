// Founder 2026-12-22: an activity log switched off before "off" deleted its copy left the copy
// in the account. The phone deletes it once, by the newest choice, never the log of an account
// that has it on elsewhere.
import { it, expect, afterEach, vi } from 'vitest';
import { Sim, type Device } from './sim';
import { onboard } from './ops';

// Each device's own durable log (IndexedDB on the web), kept in its storage here.
vi.mock('../../../../storage/behaviorStore.js', () => ({
  allEvents: async () => JSON.parse(localStorage.getItem('own-rows') ?? '[]'),
  putEvent: async () => {}, deleteBefore: async () => {}, clearEvents: async () => {},
}));

vi.setConfig({ testTimeout: 60_000 });
let sim: Sim;
afterEach(() => { sim?.uninstall(); });

const T = Date.parse('2026-12-07T07:00:00Z');
const row = (t: number) => ({ id: `${t}-1`, t, kind: 'log' });
const byId = (...ts: number[]) => Object.fromEntries(ts.map((t) => [`${t}-1`, row(t)]));
const copy = () => sim.server.get('users/uid-sim/debug-recent');
const setCopy = (v: unknown) => sim.server.patch('users/uid-sim', { 'debug-recent': v });
// The pulls of the open app.
const pull = async (d: Device) => { await sim.restart(d); await sim.advance(60_000); };

/** An account whose first phone was switched off by the old version. */
async function oldOff(ownRows: number[], cloudRows: number[]): Promise<Device> {
  sim = new Sim(1, T); sim.install();
  const first = await sim.addDevice('first');
  await onboard(sim, first);
  await sim.advance(60_000);
  setCopy(byId(...cloudRows));
  const phone = await sim.addDevice('phone', 0, {
    'andura-behavior-collect': 'false', 'own-rows': JSON.stringify(ownRows.map(row)), 'debug-recent': JSON.stringify(byId(...cloudRows)),
  });
  await sim.advance(60_000);
  return phone;
}

it('the old copy goes, once', async () => {
  const phone = await oldOff([T - 9000, T - 5000], [T - 9000, T - 5000]);
  expect(copy()).toBeNull();
  expect(phone.storage.getItem('debug-recent')).toBeNull();
  // A device that still logs sends its rows again: not fought over.
  setCopy(byId(T - 7000));
  await pull(phone);
  expect(copy()).toEqual(byId(T - 7000));
});

it('someone logged after this phone was switched off: the log stays', async () => {
  const phone = await oldOff([T - 9000], [T - 9000, T - 1000]);
  await pull(phone);
  expect(copy()).toEqual(byId(T - 9000, T - 1000));
});

it('nothing tells when this phone was switched off: the log stays', async () => {
  await oldOff([], [T - 9000]);
  expect(copy()).toEqual(byId(T - 9000));
});

it('the account switched it on later on another phone: the old off deletes nothing', async () => {
  const phone = await oldOff([T - 9000], [T - 9000, T - 1000]);
  await sim.on(phone, (m) => m.set.getState().setActivityLog(false));
  await sim.advance(60_000);
  expect(copy()).toBeNull();
  phone.online = false;
  await sim.on(sim.devices[0]!, (m) => m.set.getState().setActivityLog(true));
  await sim.advance(60_000);
  setCopy(byId(T + 50_000));
  phone.online = true;
  await pull(phone);
  expect(copy()).toMatchObject(byId(T + 50_000)); // next to rows the other phone still had
});
