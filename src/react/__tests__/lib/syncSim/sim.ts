// Deterministic multi-device sync simulator: the REAL firebase.js / storeSync.ts /
// liveSync.ts and stores, one module graph per device, over an in-memory RTDB.
// Virtual clock + seeded PRNG: the same seed replays the same interleaving.
// AsyncLocalStorage tells localStorage / Date / fetch / timers which device is running,
// so requests of several devices can be in flight at once.
import { AsyncLocalStorage } from 'node:async_hooks';
import { vi } from 'vitest';

const real = {
  setTimeout: globalThis.setTimeout,
  clearTimeout: globalThis.clearTimeout,
  setInterval: globalThis.setInterval,
  clearInterval: globalThis.clearInterval,
  setImmediate: globalThis.setImmediate,
  Date: globalThis.Date,
};

export function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** What RTDB stores: null / {} / [] vanish; arrays come back as arrays. */
export function rtdbNormalize(v: unknown): unknown {
  if (v === null || v === undefined) return null;
  if (Array.isArray(v)) {
    const out = v.map(rtdbNormalize);
    while (out.length > 0 && out[out.length - 1] === null) out.pop();
    return out.length > 0 ? out : null;
  }
  if (typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) {
      const n = rtdbNormalize(x);
      if (n !== null) out[k] = n;
    }
    return Object.keys(out).length > 0 ? out : null;
  }
  return v;
}

function hasForbiddenKey(v: unknown): boolean {
  if (!v || typeof v !== 'object') return false;
  if (Array.isArray(v)) return v.some(hasForbiddenKey);
  return Object.entries(v).some(([k, x]) => /[.$#[\]/]/.test(k) || k === '' || hasForbiddenKey(x));
}

export class FakeRtdb {
  root: Record<string, unknown> = {};
  patches: Array<{ t: number; device: string; path: string }> = [];
  rejected: string[] = [];
  get(path: string): unknown {
    let n: unknown = this.root;
    for (const p of path.split('/')) {
      if (n === null || typeof n !== 'object') return null;
      n = (n as Record<string, unknown>)[p];
      if (n === undefined) return null;
    }
    return structuredClone(n);
  }
  patch(path: string, body: Record<string, unknown>): boolean {
    if (hasForbiddenKey(body)) { this.rejected.push(`${path} ${JSON.stringify(body).slice(0, 200)}`); return false; }
    const segs = path.split('/');
    let n = this.root;
    for (const p of segs) {
      if (n[p] === null || typeof n[p] !== 'object') n[p] = {};
      n = n[p] as Record<string, unknown>;
    }
    for (const [k, v] of Object.entries(body)) {
      const x = rtdbNormalize(v);
      if (x === null) delete n[k];
      else n[k] = x;
    }
    return true;
  }
}

class MemStorage {
  m = new Map<string, string>();
  get length() { return this.m.size; }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, String(v)); }
  removeItem(k: string) { this.m.delete(k); }
  clear() { this.m.clear(); }
}

export interface Net { latency: [number, number]; loseRequest: number; loseResponse: number; timeout: number }
export const CLEAN_NET: Net = { latency: [40, 200], loseRequest: 0, loseResponse: 0, timeout: 0 };
export const BAD_NET: Net = { latency: [50, 9000], loseRequest: 0.1, loseResponse: 0.1, timeout: 0.05 };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Mods = Record<'fb' | 'ss' | 'ls' | 'db' | 'w' | 'p' | 'n' | 'a' | 's' | 'set' | 'o' | 'pr' | 'dr' | 'i18n' | 'friends' | 'rs' | 'auth' | 'gear' | 'sw', any>;

export interface Device {
  id: string;
  storage: MemStorage;
  skew: number;
  online: boolean;
  visible: boolean;
  /** Bumped when the app is killed: its timers and in-flight requests die with it. */
  life: number;
  listeners: Map<string, Set<(e: unknown) => void>>;
  mods: Mods;
}

interface Task { t: number; seq: number; dev: Device | null; life: number; fn: () => unknown; every?: number; id: number }

export class Sim {
  now: number;
  rand: () => number;
  server = new FakeRtdb();
  net: Net = CLEAN_NET;
  /** Reads that answer 503 while it returns true. */
  failGet: (dev: Device, path: string) => boolean = () => false;
  devices: Device[] = [];
  private als = new AsyncLocalStorage<Device>();
  private tasks = new Map<number, Task>();
  private seq = 0;

  constructor(seed: number, start: number) { this.rand = prng(seed); this.now = start; }

  private add(dev: Device | null, fn: () => unknown, ms: number, every?: number): number {
    const id = ++this.seq;
    this.tasks.set(id, { t: this.now + Math.max(0, ms || 0), seq: id, dev, life: dev?.life ?? 0, fn, id, ...(every ? { every } : {}) });
    return id;
  }

  install(): void {
    const sim = this;
    const cur = () => sim.als.getStore();
    const fallback = new MemStorage();
    const storage = new Proxy({}, {
      get: (_t, p) => {
        const s = cur()?.storage ?? fallback;
        const v = (s as unknown as Record<PropertyKey, unknown>)[p];
        return typeof v === 'function' ? v.bind(s) : v;
      },
    });
    vi.stubGlobal('localStorage', storage);
    const RD = real.Date;
    class SimDate extends RD {
      constructor(...a: unknown[]) {
        // @ts-expect-error spread into the overloaded Date constructor
        if (a.length === 0) super(SimDate.now()); else super(...a);
      }
      static override now() { const d = cur(); return Math.floor(d ? sim.now + d.skew : sim.now); }
    }
    vi.stubGlobal('Date', SimDate);
    vi.stubGlobal('setTimeout', (fn: () => void, ms: number) => (cur() ? sim.add(cur()!, fn, ms) : real.setTimeout(fn, ms)));
    vi.stubGlobal('clearTimeout', (id: never) => { if (typeof id === 'number') sim.tasks.delete(id); else real.clearTimeout(id); });
    vi.stubGlobal('setInterval', (fn: () => void, ms: number) => (cur() ? sim.add(cur()!, fn, ms, ms) : real.setInterval(fn, ms)));
    vi.stubGlobal('clearInterval', (id: never) => { if (typeof id === 'number') sim.tasks.delete(id); else real.clearInterval(id); });
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => sim.fetch(cur(), String(url), init));
    vi.spyOn(window, 'addEventListener').mockImplementation(((type: string, fn: (e: unknown) => void) => {
      const d = cur();
      if (!d) return;
      if (!d.listeners.has(type)) d.listeners.set(type, new Set());
      d.listeners.get(type)!.add(fn);
    }) as never);
    const dispatch = window.dispatchEvent.bind(window);
    vi.spyOn(window, 'dispatchEvent').mockImplementation((e: Event) => {
      const d = cur();
      if (!d) return dispatch(e);
      for (const fn of d.listeners.get(e.type) ?? []) fn(e);
      return true;
    });
    vi.spyOn(document, 'addEventListener').mockImplementation(((type: string, fn: (e: unknown) => void) => {
      window.addEventListener(type, fn as never);
    }) as never);
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (cur()?.visible === false ? 'hidden' : 'visible') });
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => cur()?.online !== false });
  }

  uninstall(): void { vi.unstubAllGlobals(); vi.restoreAllMocks(); }

  private fetch(dev: Device | undefined, url: string, init?: RequestInit): Promise<unknown> {
    if (!dev) return Promise.reject(new Error('fetch outside a device'));
    const u = new URL(url, 'https://sim.test');
    const path = decodeURIComponent(u.pathname).replace(/^\//, '').replace(/\.json$/, '');
    const life = dev.life;
    const net = this.net;
    const lat = () => net.latency[0] + this.rand() * (net.latency[1] - net.latency[0]);
    const [up, down] = [lat(), lat()];
    const [r1, r2, r3] = [this.rand(), this.rand(), this.rand()];
    return new Promise((resolve, reject) => {
      const settle = (fn: () => void, ms: number) => {
        const id = this.add(dev, fn, ms);
        this.tasks.get(id)!.life = life;
      };
      if (!dev.online) { settle(() => reject(new TypeError('offline')), 5); return; }
      if ((init?.method ?? 'GET') === 'GET' && this.failGet(dev, path)) { settle(() => resolve({ ok: false, status: 503, json: async () => null }), up); return; }
      if (r1 < net.loseRequest) { settle(() => reject(new TypeError('network')), up); return; }
      if (r3 < net.timeout) { settle(() => reject(new DOMException('t', 'TimeoutError')), 15_000); return; }
      // The server side is not owned by the device: it lands even if the app dies.
      this.add(null, () => {
        let body: unknown = null;
        let ok = true;
        if (init?.method === 'PATCH') {
          const b = JSON.parse(String(init.body)) as Record<string, unknown>;
          ok = this.server.patch(path, b);
          this.server.patches.push({ t: this.now, device: dev.id, path });
        } else if (init?.method === 'DELETE') {
          const at = path.lastIndexOf('/');
          this.server.patch(path.slice(0, at), { [path.slice(at + 1)]: null });
        } else {
          body = this.server.get(path);
          if (u.searchParams.get('shallow') && body && typeof body === 'object') {
            body = Object.fromEntries(Object.keys(body).map((k) => [k, true]));
          }
        }
        if (dev.life !== life) return;
        if (r2 < net.loseResponse) settle(() => reject(new TypeError('network')), down);
        else settle(() => resolve({ ok, status: ok ? 200 : 400, json: async () => body }), down);
      }, up);
    });
  }

  private async settle(): Promise<void> {
    for (let i = 0; i < 3; i++) await new Promise<void>((r) => real.setImmediate(() => r()));
  }

  /** Run fn as that device, then let its microtasks finish. */
  async on<T>(dev: Device, fn: (m: Mods) => T): Promise<T> {
    const r = this.als.run(dev, () => fn(dev.mods));
    await this.settle();
    return r;
  }

  async advance(ms: number): Promise<void> {
    const end = this.now + ms;
    for (;;) {
      let next: Task | null = null;
      for (const t of this.tasks.values()) {
        if (t.t <= end && (!next || t.t < next.t || (t.t === next.t && t.seq < next.seq))) next = t;
      }
      if (!next) break;
      this.now = Math.max(this.now, next.t);
      const task = next;
      if (task.every && (!task.dev || task.dev.life === task.life)) task.t = this.now + task.every;
      else this.tasks.delete(task.id);
      if (task.dev && task.dev.life !== task.life) continue;
      if (task.dev) this.als.run(task.dev, () => { task.fn(); });
      else task.fn();
      await this.settle();
    }
    this.now = end;
  }

  /** `stored`: what the phone's storage already holds (an app updated over an older version). */
  async addDevice(id: string, skew = 0, stored: Record<string, string> = {}): Promise<Device> {
    const dev: Device = { id, storage: new MemStorage(), skew, online: true, visible: true, life: 0, listeners: new Map(), mods: {} as Mods };
    dev.storage.setItem('firebase-uid', 'uid-sim');
    dev.storage.setItem('firebase-id-token', 'tok');
    dev.storage.setItem('firebase-id-token-expiry', String(this.now + 10 * 365 * 86_400_000));
    for (const [k, v] of Object.entries(stored)) dev.storage.setItem(k, v);
    this.devices.push(dev);
    await this.boot(dev);
    return dev;
  }

  /** Sign in with `uid` on a running app, in the order runPostAuthSync does it. */
  async signIn(dev: Device, uid: string): Promise<void> {
    dev.storage.setItem('firebase-uid', uid);
    dev.storage.setItem('firebase-id-token', 'tok');
    dev.storage.setItem('firebase-id-token-expiry', String(this.now + 10 * 365 * 86_400_000));
    await this.on(dev, (m) => {
      if (m.dr.ownedByAnother(uid)) { m.ss.stopStoreSyncSubscriptions(); m.ss.clearPendingStorePushes(); m.rs.resetInMemoryStores(); }
      void (async () => {
        await m.dr.enforceDataOwner(uid);
        await m.fb.initFirebaseSync(); await m.ss.hydrateStoresFromCloud();
        m.ss.startStoreSyncSubscriptions();
      })();
    });
  }

  /** LogoutConfirm's sign-out. */
  async signOut(dev: Device): Promise<void> {
    await this.on(dev, (m) => { m.auth.signOut(); m.rs.resetInMemoryStores(); void m.dr.wipeUserDataOnLogout(); });
  }

  /** Load a fresh module graph over the device's storage, as a cold start does. */
  async load(dev: Device): Promise<void> {
    await this.als.run(dev, async () => {
      vi.resetModules();
      const fb = await import('../../../../firebase.js');
      const ss = await import('../../../lib/storeSync');
      const ls = await import('../../../lib/liveSync');
      const { DB } = await import('../../../../db.js');
      await import('../../../../util/tombstones.js');
      // Fetched later by runPostAuthSync: still loading when a test kills the app, it left the
      // next start with stores that had not read this device's storage.
      await import('../../../lib/desktopFeed');
      dev.mods = {
        fb, ss, ls, db: DB,
        w: (await import('../../../stores/workoutStore')).useWorkoutStore,
        p: (await import('../../../stores/progresStore')).useProgresStore,
        n: (await import('../../../stores/nutritionStore')).useNutritionStore,
        a: (await import('../../../stores/aerobicStore')).useAerobicStore,
        s: (await import('../../../stores/scheduleStore')).useScheduleStore,
        set: (await import('../../../stores/settingsStore')).useSettingsStore,
        o: (await import('../../../stores/onboardingStore')).useOnboardingStore,
        pr: await import('../../../lib/prRecordsWriteback'),
        dr: await import('../../../../util/dataReset.js'),
        i18n: await import('../../../../i18n/index.js'),
        friends: await import('../../../lib/partner'),
        rs: await import('../../../lib/resetStores'),
        auth: await import('../../../../auth.js'),
        gear: await import('../../../../engine/schedule/scheduleAdapter.js'),
        sw: await import('../../../lib/accountSwitch'),
      };
    });
  }

  /** The sync part of runReactBoot + runPostAuthSync, in the same order. */
  async boot(dev: Device): Promise<void> {
    await this.load(dev);
    await this.on(dev, (m) => {
      m.ss.startStoreSyncSubscriptions();
      m.ls.startLiveSync();
      void (async () => { await m.dr.enforceDataOwner(m.auth.getAuthState()?.uid); await m.fb.initFirebaseSync(); await m.ss.hydrateStoresFromCloud(); })();
    });
  }

  /** OS kill + reopen: module state, timers and pending answers are gone; storage stays. */
  async restart(dev: Device): Promise<void> {
    dev.life++;
    dev.listeners.clear();
    dev.visible = true;
    await this.boot(dev);
  }

  async fire(dev: Device, type: string): Promise<void> {
    await this.on(dev, () => { for (const fn of [...(dev.listeners.get(type) ?? [])]) fn({ type }); });
  }
  async setOnline(dev: Device, on: boolean): Promise<void> {
    if (dev.online === on) return;
    dev.online = on;
    if (on) await this.fire(dev, 'online');
  }
  async setVisible(dev: Device, on: boolean): Promise<void> {
    if (dev.visible === on) return;
    dev.visible = on;
    await this.fire(dev, 'visibilitychange');
  }
}
