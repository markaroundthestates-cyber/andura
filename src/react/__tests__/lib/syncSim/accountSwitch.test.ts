// Signing in with another account while the first one still has unsent data (audit 2026-12-22:
// it was wiped without a word). The real sign-in against the simulated server.
import { it, expect, afterEach, vi } from 'vitest';
import { Sim, type Device } from './sim';
import { onboard } from './ops';

vi.setConfig({ testTimeout: 60_000 });
let sim: Sim;
afterEach(() => { sim?.uninstall(); });
const T0 = Date.parse('2026-12-22T07:00:00Z');
const MIN = 60_000;
const start = (seed: number): void => {
  sim = new Sim(seed, T0); sim.install();
  sim.server.root = { v1: { 'accounts:signInWithEmailLink': { idToken: 'tok-b', refreshToken: 'r-b', localId: 'uid-b', expiresIn: '3600' } } };
};

const weigh = (d: Device, kg: number) => sim.on(d, (m) => m.p.getState().addWeightEntry({ kg, date: '2026-12-22' }));
const kgs = (d: Device) => sim.on(d, (m) => m.p.getState().weightLog.map((e: { kg: number }) => e.kg));
const cloud = (uid: string) => JSON.stringify(sim.server.get(`users/${uid}/wv2`) ?? {});
const uid = (d: Device) => sim.on(d, (m) => m.auth.getAuthState()?.uid ?? null);

/** The user follows B's sign-in link; `out.asked` = the question is open, `out.done` = the result. */
async function signInAsB(d: Device) {
  const out: { asked: boolean; answer: (go: boolean) => void; done: { ok: boolean; error?: string } | null } = { asked: false, answer: () => {}, done: null };
  await sim.on(d, (m) => {
    void m.auth.verifyMagicLink('b@example.com', 'code', {
      confirmSwitch: (id: string) => m.sw.confirmAccountSwitch(id, () => new Promise<boolean>((r) => { out.asked = true; out.answer = r; })),
    }).then((r: { ok: boolean; error?: string }) => { out.done = r; });
  });
  await sim.advance(10_000);
  return out;
}

async function withUnsent(seed: number): Promise<Device> {
  start(seed);
  const a = await sim.addDevice('a'); await onboard(sim, a);
  await sim.advance(MIN);
  sim.failGet = (_d, path) => path.startsWith('users/uid-sim');
  await sim.on(a, () => { window.dispatchEvent(new Event('offline')); }); // the next push reads again first
  a.online = false;
  await weigh(a, 81.4);
  await sim.advance(10_000);
  a.online = true;
  expect(cloud('uid-sim')).not.toContain('81.4');
  return a;
}

it('nothing unsent, or the same account: no question', async () => {
  start(1);
  const a = await sim.addDevice('a'); await onboard(sim, a);
  await sim.advance(MIN);
  expect(await sim.on(a, (m) => m.sw.confirmAccountSwitch('uid-sim', () => Promise.reject(new Error('asked'))))).toBe(true);
  const s = await signInAsB(a);
  expect([s.asked, s.done?.ok, await uid(a)]).toEqual([false, true, 'uid-b']);
});

it('unsent but it can still be sent: sent first, no question', async () => {
  start(2);
  const a = await sim.addDevice('a'); await onboard(sim, a);
  await sim.advance(MIN);
  await weigh(a, 81.4);
  const s = await signInAsB(a);
  expect([s.asked, s.done?.ok]).toEqual([false, true]);
  expect(cloud('uid-sim')).toContain('81.4');
});

it('cancelled: the first account stays signed in with its data, and sends it later', async () => {
  const a = await withUnsent(3);
  const s = await signInAsB(a);
  expect([s.asked, s.done, await uid(a)]).toEqual([true, null, 'uid-sim']); // nothing stored while asking
  await sim.on(a, () => s.answer(false));
  await sim.advance(1000);
  expect(s.done).toEqual({ ok: false, error: 'switch_cancelled' });
  expect(await uid(a)).toBe('uid-sim');
  expect(await kgs(a)).toContain(81.4);
  sim.failGet = () => false;
  await sim.advance(5 * MIN);
  expect(cloud('uid-sim')).toContain('81.4');
  expect(sim.server.get('users/uid-b')).toBeNull();
});

it('the app killed with the question open: still the first account', async () => {
  const a = await withUnsent(4);
  expect((await signInAsB(a)).asked).toBe(true);
  sim.failGet = () => false;
  await sim.restart(a);
  await sim.advance(5 * MIN);
  expect(await uid(a)).toBe('uid-sim');
  expect(cloud('uid-sim')).toContain('81.4');
});

it('accepted: the second account starts clean', async () => {
  const a = await withUnsent(5);
  const s = await signInAsB(a);
  await sim.on(a, () => s.answer(true));
  await sim.advance(1000);
  expect([s.done?.ok, await uid(a)]).toEqual([true, 'uid-b']);
  await sim.signIn(a, 'uid-b');
  await weigh(a, 60);
  await sim.advance(5 * MIN);
  expect(await kgs(a)).toEqual([60]);
  expect(cloud('uid-b')).not.toContain('81.4');
});

it('the first session had died: asked all the same, and cancelling keeps the data for its owner', async () => {
  const a = await withUnsent(6);
  await sim.on(a, (m) => m.auth.signOut());
  await sim.restart(a);
  const s = await signInAsB(a);
  expect(s.asked).toBe(true);
  await sim.on(a, () => s.answer(false));
  await sim.advance(1000);
  expect(await uid(a)).toBeNull();
  sim.failGet = () => false;
  await sim.signIn(a, 'uid-sim');
  await sim.advance(5 * MIN);
  expect(await kgs(a)).toContain(81.4);
  expect(cloud('uid-sim')).toContain('81.4');
});
