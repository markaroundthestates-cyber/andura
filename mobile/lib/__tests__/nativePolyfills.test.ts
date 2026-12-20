// ══ NATIVE POLYFILLS — crypto.getRandomValues on Hermes ═════════════════════
// Hermes ships no Web Crypto, so the desktop-feed token generator (shared
// src/react/lib/desktopFeed.ts) threw on the APK. The polyfill fills bytes from
// expo-modules-core's native uuidv4 (SecureRandom), dropping the UUID version and
// variant nibbles, and refuses to run without that source (no Math.random).

const g = globalThis as Record<string, unknown>;
const cryptoDesc = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
const expoBefore = g.expo;

function loadWithoutCrypto(expo: unknown): void {
  Object.defineProperty(globalThis, 'crypto', { value: undefined, configurable: true, writable: true });
  g.expo = expo;
  jest.isolateModules(() => {
    require('../nativePolyfills');
  });
}

afterEach(() => {
  if (cryptoDesc) Object.defineProperty(globalThis, 'crypto', cryptoDesc);
  g.expo = expoBefore;
});

it('installs getRandomValues from the native uuidv4, skipping the version/variant nibbles', () => {
  const uuids = ['00112233-4455-4677-8899-aabbccddeeff', 'ffeeddcc-bbaa-4988-b766-554433221100'];
  let n = 0;
  loadWithoutCrypto({ uuidv4: () => uuids[n++ % uuids.length] });
  const c = g.crypto as { getRandomValues: (a: Uint8Array) => Uint8Array };
  expect(typeof c.getRandomValues).toBe('function');

  const out = c.getRandomValues(new Uint8Array(16));
  // uuid 1 without dashes: 001122334455 4 677 8 899aabbccddeeff → 30 random hex.
  expect(Array.from(out.slice(0, 15))).toEqual([
    0x00, 0x11, 0x22, 0x33, 0x44, 0x55, 0x67, 0x78, 0x99, 0xaa, 0xbb, 0xcc, 0xdd, 0xee, 0xff,
  ]);
  // 16th byte comes from the next uuid.
  expect(out[15]).toBe(0xff);
  expect(n).toBe(2);
});

it('fills any integer typed array through its bytes and the desktop-feed token reads 32 hex', () => {
  loadWithoutCrypto({ uuidv4: () => '0123abcd-ef01-4234-a567-89abcdef0123' });
  const c = g.crypto as { getRandomValues: <T extends ArrayBufferView>(a: T) => T };
  const words = c.getRandomValues(new Uint32Array(4));
  expect(words).toBeInstanceOf(Uint32Array);
  expect(words.some((w) => w !== 0)).toBe(true);

  let token = '';
  jest.isolateModules(() => {
    const { generateFeedToken } = require('../../../src/react/lib/desktopFeed');
    token = generateFeedToken();
  });
  expect(token).toMatch(/^[0-9a-f]{32}$/);
});

it('throws without the native source instead of falling back to Math.random', () => {
  loadWithoutCrypto(undefined);
  const c = g.crypto as { getRandomValues: (a: Uint8Array) => Uint8Array };
  expect(() => c.getRandomValues(new Uint8Array(4))).toThrow(/no secure random source/);
});

it('leaves an existing getRandomValues alone', () => {
  const own = jest.fn((a: Uint8Array) => a);
  Object.defineProperty(globalThis, 'crypto', { value: { getRandomValues: own }, configurable: true, writable: true });
  g.expo = { uuidv4: () => '00000000-0000-4000-8000-000000000000' };
  jest.isolateModules(() => {
    require('../nativePolyfills');
  });
  expect((g.crypto as { getRandomValues: unknown }).getRandomValues).toBe(own);
});

it('without a global Event (Hermes), sign-out still reaches andura:signedout listeners', () => {
  const eventDesc = Object.getOwnPropertyDescriptor(globalThis, 'Event');
  const addDesc = Object.getOwnPropertyDescriptor(globalThis, 'addEventListener');
  const dispatchDesc = Object.getOwnPropertyDescriptor(globalThis, 'dispatchEvent');
  try {
    Object.defineProperty(globalThis, 'Event', { value: undefined, configurable: true, writable: true });
    Object.defineProperty(globalThis, 'addEventListener', { value: undefined, configurable: true, writable: true });
    Object.defineProperty(globalThis, 'dispatchEvent', { value: undefined, configurable: true, writable: true });
    jest.isolateModules(() => {
      require('../nativePolyfills');
    });
    const heard: string[] = [];
    (g.addEventListener as (t: string, fn: (e: { type: string }) => void) => void)('andura:signedout', (e) => heard.push(e.type));
    jest.isolateModules(() => {
      require('../../../src/auth.js').signOut();
    });
    expect(heard).toEqual(['andura:signedout']);
  } finally {
    for (const [k, d] of [['Event', eventDesc], ['addEventListener', addDesc], ['dispatchEvent', dispatchDesc]] as const) {
      if (d) Object.defineProperty(globalThis, k, d);
      else delete g[k];
    }
  }
});
