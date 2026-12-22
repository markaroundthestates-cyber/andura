// Choices that used to live only on the phone: language, character theme, the name friends
// see (audit 2026-12-22: a reinstall lost them).
import { it, expect, afterEach, vi } from 'vitest';
import { Sim, type Device } from './sim';
import { onboard } from './ops';

vi.setConfig({ testTimeout: 60_000 });
let sim: Sim;
afterEach(() => { sim?.uninstall(); });
const T0 = Date.parse('2026-12-22T07:00:00Z');
const MIN = 60_000;
const start = (seed: number): void => { sim = new Sim(seed, T0); sim.install(); };

const SKIN = { id: 'toji', mode: 'lite' };
const OTHER = { id: 'gojo', mode: 'full' };
const choose = (d: Device, lang: string, skin: unknown, name: string) => sim.on(d, (m) => {
  m.i18n.setLocale(lang); m.db.set('andura-skin', skin); m.friends.setMyPartnerName(name);
});
const seen = (d: Device) => sim.on(d, (m) => [m.i18n.getCurrentLocale(), m.db.get('andura-skin'), m.friends.myPartnerName()]);
const account = (uid = 'uid-sim') => (sim.server.get(`users/${uid}`) ?? {}) as Record<string, { ts: number; v: unknown }>;
/** Storage as a version from before the sync left it. */
const legacy = (lang: string, skin: unknown, name: string) => ({
  'sf.locale': lang, 'andura-skin': JSON.stringify(skin), 'wv2-partner-myname': JSON.stringify(name), 'data-owner-uid': 'uid-sim',
});

it('a reinstall brings them back, and its defaults change nothing in the account', async () => {
  start(1);
  const a = await sim.addDevice('a'); await onboard(sim, a);
  await choose(a, 'ro', SKIN, 'Dan');
  await sim.advance(MIN);
  const before = JSON.stringify([account()['_lww_app-locale'], account()['_lww_andura-skin'], account()['_lww_wv2-partner-myname']]);
  const b = await sim.addDevice('b');
  expect(await seen(b)).toEqual(['en', null, '']);
  await sim.advance(MIN);
  expect(await seen(b)).toEqual(['ro', SKIN, 'Dan']);
  await sim.advance(10 * MIN);
  expect(JSON.stringify([account()['_lww_app-locale'], account()['_lww_andura-skin'], account()['_lww_wv2-partner-myname']])).toBe(before);
  // Still there on the next start, without a network.
  b.online = false;
  await sim.restart(b);
  expect(await seen(b)).toEqual(['ro', SKIN, 'Dan']);
});

it('the name field left empty before the account was read clears nothing', async () => {
  start(14);
  const a = await sim.addDevice('a'); await onboard(sim, a);
  await choose(a, 'ro', SKIN, 'Dan');
  await sim.advance(MIN);
  sim.failGet = (d) => d.id === 'b';
  const b = await sim.addDevice('b');
  await sim.on(b, (m) => m.friends.setMyPartnerName(' '));
  sim.failGet = () => false;
  await sim.advance(5 * MIN);
  for (const d of [a, b]) expect((await seen(d))[2]).toBe('Dan');
});

it('a reinstall whose first read fails gets them on the next one', async () => {
  start(2);
  const a = await sim.addDevice('a'); await onboard(sim, a);
  await choose(a, 'ro', SKIN, 'Dan');
  await sim.advance(MIN);
  sim.failGet = (d) => d.id === 'b';
  const b = await sim.addDevice('b');
  await sim.on(b, (m) => m.p.getState().addWeightEntry({ kg: 80, date: '2026-12-22' }));
  await sim.advance(MIN);
  expect(account()['_lww_app-locale']!.v).toBe('ro');
  sim.failGet = () => false;
  await sim.advance(5 * MIN);
  expect(await seen(b)).toEqual(['ro', SKIN, 'Dan']);
});

it('two devices: the later change wins, also when it was made offline', async () => {
  start(3);
  const a = await sim.addDevice('a'); await onboard(sim, a);
  await choose(a, 'ro', SKIN, 'Dan');
  await sim.advance(MIN);
  const b = await sim.addDevice('b'); await sim.advance(MIN);
  await sim.setOnline(a, false);
  await sim.on(a, (m) => m.i18n.setLocale('en'));
  await sim.advance(MIN);
  await choose(b, 'ro', OTHER, 'Daniel'); // the same language again is no change
  await sim.advance(MIN);
  await sim.on(a, (m) => m.friends.setMyPartnerName('Dani'));
  await sim.setOnline(a, true);
  await sim.advance(5 * MIN);
  for (const d of [a, b]) expect(await seen(d)).toEqual(['en', OTHER, 'Dani']);
});

it('back to the classic look travels too', async () => {
  start(4);
  const a = await sim.addDevice('a'); await onboard(sim, a);
  await choose(a, 'en', SKIN, 'Dan');
  await sim.advance(MIN);
  const b = await sim.addDevice('b'); await sim.advance(MIN);
  await sim.on(a, (m) => m.db.set('andura-skin', { id: null, mode: 'full' }));
  await sim.advance(5 * MIN);
  expect((await seen(b))[1]).toEqual({ mode: 'full' }); // RTDB drops the null id
});

it('an update keeps choices never synced and sends them up', async () => {
  start(5);
  const a = await sim.addDevice('a', 0, legacy('ro', SKIN, 'Dan'));
  await onboard(sim, a);
  await sim.advance(5 * MIN);
  expect(await seen(a)).toEqual(['ro', SKIN, 'Dan']);
  const b = await sim.addDevice('b'); await sim.advance(MIN);
  expect(await seen(b)).toEqual(['ro', SKIN, 'Dan']);
});

it('an update with no signal still warns at sign-out that something is not in the account', async () => {
  start(6);
  const a = await sim.addDevice('a'); await onboard(sim, a);
  await sim.advance(MIN);
  a.storage.setItem('sf.locale', 'ro');
  a.online = false;
  await sim.restart(a);
  await sim.advance(MIN);
  expect(await sim.on(a, (m) => m.fb.hasPendingPush())).toBe(true);
});

it('neither device has a write time: each keeps its own until the next real change', async () => {
  start(7);
  const a = await sim.addDevice('a', 0, legacy('ro', SKIN, 'Dan')); await onboard(sim, a);
  await sim.advance(5 * MIN);
  const b = await sim.addDevice('b', 0, legacy('en', OTHER, 'Daniel'));
  await sim.advance(10 * MIN);
  expect(await seen(a)).toEqual(['ro', SKIN, 'Dan']);
  expect(await seen(b)).toEqual(['en', OTHER, 'Daniel']);
  const patches = sim.server.patches.length;
  await sim.advance(30 * MIN);
  expect(sim.server.patches.length).toBe(patches); // and they do not answer each other forever
  await choose(b, 'ro', OTHER, 'Daniel');
  await sim.on(b, (m) => m.friends.setMyPartnerName('Dani'));
  await sim.advance(5 * MIN);
  for (const d of [a, b]) expect(await sim.on(d, (m) => m.friends.myPartnerName())).toBe('Dani');
});

it('a real change beats a choice from before the sync, whichever device updates last', async () => {
  start(8);
  const a = await sim.addDevice('a'); await onboard(sim, a);
  await choose(a, 'ro', SKIN, 'Dan');
  await sim.advance(MIN);
  const b = await sim.addDevice('b', 0, legacy('en', OTHER, 'Daniel'));
  await sim.advance(5 * MIN);
  for (const d of [a, b]) expect(await seen(d)).toEqual(['ro', SKIN, 'Dan']);
});

it('sign-out, then another account on the same phone: nothing passes over', async () => {
  start(9);
  const a = await sim.addDevice('a'); await onboard(sim, a);
  await choose(a, 'ro', SKIN, 'Dan');
  await sim.advance(MIN);
  await sim.signOut(a);
  expect(await seen(a)).toEqual(['en', null, '']);
  await sim.signIn(a, 'uid-b');
  await sim.on(a, (m) => m.p.getState().addWeightEntry({ kg: 60, date: '2026-12-22' }));
  await sim.advance(10 * MIN);
  expect(await seen(a)).toEqual(['en', null, '']);
  expect(JSON.stringify(account('uid-b'))).not.toMatch(/toji|Dan|app-locale/);
  // Back in: the account still has them.
  await sim.signOut(a);
  await sim.signIn(a, 'uid-sim');
  await sim.advance(MIN);
  expect(await seen(a)).toEqual(['ro', SKIN, 'Dan']);
});

it('another account over a session that died: nothing passes over', async () => {
  start(10);
  const a = await sim.addDevice('a'); await onboard(sim, a);
  await choose(a, 'ro', SKIN, 'Dan');
  await sim.advance(MIN);
  await sim.on(a, (m) => m.auth.signOut());
  await sim.signIn(a, 'uid-b');
  await sim.advance(10 * MIN);
  expect(await seen(a)).toEqual(['en', null, '']);
  expect(JSON.stringify(account('uid-b'))).not.toMatch(/toji|Dan|app-locale/);
});

it('left on the phone by a sign-out from before the sync: the next account does not get them', async () => {
  start(11);
  const a = await sim.addDevice('a', 0, { 'sf.locale': 'ro', 'andura-skin': JSON.stringify(SKIN) });
  await sim.advance(MIN);
  // Signed out by the old version: no account, no profile, the look still there.
  for (const k of [...a.storage.m.keys()]) if (k !== 'sf.locale' && k !== 'andura-skin') a.storage.removeItem(k);
  sim.server.root = {};
  await sim.restart(a);
  await sim.signIn(a, 'uid-b');
  await sim.on(a, (m) => m.p.getState().addWeightEntry({ kg: 60, date: '2026-12-22' }));
  await sim.advance(5 * MIN);
  await sim.restart(a);
  await sim.advance(5 * MIN);
  expect(await seen(a)).toEqual(['en', null, '']);
  expect(JSON.stringify(account('uid-b'))).not.toMatch(/toji|app-locale/);
});

it('"Reset all data" keeps language and theme, on the phone and in the account', async () => {
  start(12);
  const a = await sim.addDevice('a'); await onboard(sim, a);
  await choose(a, 'ro', SKIN, 'Dan');
  await sim.advance(MIN);
  await sim.on(a, (m) => { m.ss.forgetStaleReads(); m.rs.resetInMemoryStores(); m.dr.clearUserDataKeys(); void m.dr.clearUserCloudData(); });
  await sim.advance(10 * MIN);
  expect((await seen(a)).slice(0, 2)).toEqual(['ro', SKIN]);
  const b = await sim.addDevice('b'); await sim.advance(MIN);
  expect(await seen(b)).toEqual(['ro', SKIN, '']);
});

it('an older version alongside neither loses them nor is changed by them', async () => {
  start(13);
  const a = await sim.addDevice('a'); await onboard(sim, a);
  await choose(a, 'ro', SKIN, 'Dan');
  await sim.advance(MIN);
  // The per-key write times off: the device neither sends nor reads these keys, as before.
  const old = await sim.addDevice('old', 0, { ...legacy('en', OTHER, 'Daniel'), _devFlags: JSON.stringify({ sync_lww_settings_v1: false }) });
  await sim.on(old, (m) => m.p.getState().addWeightEntry({ kg: 80, date: '2026-12-22' }));
  await sim.on(old, (m) => m.db.set('current-kcal', 2100));
  await sim.advance(10 * MIN);
  await sim.restart(old);
  await sim.advance(10 * MIN);
  expect(await seen(old)).toEqual(['en', OTHER, 'Daniel']);
  expect(await seen(a)).toEqual(['ro', SKIN, 'Dan']);
  expect(account()['_lww_app-locale']!.v).toBe('ro');
  const b = await sim.addDevice('b'); await sim.advance(MIN);
  expect(await seen(b)).toEqual(['ro', SKIN, 'Dan']);
});
