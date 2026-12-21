// App crash log: errors are kept synchronously, deduplicated, capped and scrubbed,
// and after a cloud sync move into the debug log (debugLog.recordCrash + mirror).
// The debug log's own store/slice is covered by src/react/__tests__/lib/debugLog.test.tsx
// (its lazy store import does not load under jest).
const mockRecordCrash = jest.fn(async () => true);
const mockMirror = jest.fn(async () => {});
jest.mock('../../../src/react/lib/debugLog', () => ({
  debugLog: { recordCrash: (...a: unknown[]) => mockRecordCrash(...(a as [])), mirrorRecent: () => mockMirror() },
}));
import {
  recordCrash,
  readPending,
  flushCrashes,
  installCrashLog,
  handleRejection,
  setCrashRoute,
  scrub,
  PENDING_KEY,
  CRASH_CAP,
  __resetCrashLogForTest,
} from '../crashLog';

import { useSettingsStore } from '../../../src/react/stores/settingsStore';

function boom(msg: string): Error {
  try {
    throw new Error(msg);
  } catch (e) {
    return e as Error;
  }
}

beforeEach(() => {
  __resetCrashLogForTest();
  localStorage.removeItem(PENDING_KEY);
  mockRecordCrash.mockClear();
  mockRecordCrash.mockImplementation(async () => true);
  mockMirror.mockClear();
});

describe('recordCrash', () => {
  it('keeps nothing while "Crash reporting" is off', () => {
    useSettingsStore.getState().setTelemetryOptIn(false);
    recordCrash(boom('private'), 'error');
    expect(readPending()).toEqual([]);
    useSettingsStore.getState().setTelemetryOptIn(true);
    recordCrash(boom('kept'), 'error');
    expect(readPending()).toHaveLength(1);
  });

  it('keeps message, at most 8 stack lines, route and the time, synchronously', () => {
    setCrashRoute('/app/coach?x=1');
    const e = new Error('kaput');
    e.stack = ['Error: kaput', ...Array.from({ length: 12 }, (_, i) => `    at fn${i} (index.android.bundle:1:${i})`)].join('\n');
    recordCrash(e, 'error');
    const [row] = readPending();
    expect(row).toMatchObject({ type: 'error', msg: 'Error: kaput', count: 1, route: '/app/coach' });
    expect(row!.stack).toHaveLength(8);
    expect(row!.stack[0]).toBe('at fn0 (index.android.bundle:1:0)');
    expect(typeof row!.t).toBe('number');
  });

  it('counts a repeat instead of adding a row, and keeps the last CRASH_CAP distinct ones', () => {
    const e = boom('same');
    recordCrash(e, 'error');
    recordCrash(e, 'error');
    expect(readPending()).toHaveLength(1);
    expect(readPending()[0]!.count).toBe(2);
    for (let i = 0; i < CRASH_CAP + 5; i += 1) recordCrash(new Error(`n${i}`), 'error');
    const list = readPending();
    expect(list).toHaveLength(CRASH_CAP);
    expect(list[list.length - 1]!.msg).toBe(`Error: n${CRASH_CAP + 4}`);
  });

  it('never stores tokens, account ids, emails or the values of a non-Error rejection', () => {
    expect(scrub('GET https://x.firebaseio.com/users/AbCdEfGhIjKlMnOpQrStUvWxYz12/logs.json?auth=eyJhb.c.d failed for dan@mail.ro'))
      .toBe('GET https://x.firebaseio.com/users/<UID>/logs.json?auth=[REDACTED] failed for <EMAIL>');
    handleRejection(1, { weightKg: 82.5, email: 'a@b.ro' });
    const [row] = readPending();
    expect(row).toMatchObject({ type: 'rejection', msg: 'non-Error rejection (object Object)' });
    expect(JSON.stringify(row)).not.toMatch(/82\.5|a@b/);
  });
});

describe('installCrashLog', () => {
  it('persists a fatal error before the previous handler runs (it kills the process)', () => {
    const g = globalThis as unknown as { ErrorUtils: { getGlobalHandler: () => unknown; setGlobalHandler: (h: unknown) => void } };
    const saved = g.ErrorUtils;
    let handler: ((e: unknown, fatal?: boolean) => void) | null = null;
    let seenAtPrev: number | null = null;
    const prev = jest.fn(() => {
      seenAtPrev = readPending().length;
    });
    g.ErrorUtils = { getGlobalHandler: () => prev, setGlobalHandler: (h) => { handler = h as typeof handler; } };
    try {
      installCrashLog();
      handler!(boom('dead'), true);
      expect(prev).toHaveBeenCalledTimes(1);
      expect(seenAtPrev).toBe(1);
      expect(readPending()[0]).toMatchObject({ type: 'fatal', msg: 'Error: dead' });
    } finally {
      g.ErrorUtils = saved;
    }
  });

  it('after a sync, moves pending crashes into the debug log and rewrites the synced slice', async () => {
    installCrashLog();
    setCrashRoute('/app/workout');
    recordCrash(boom('before login'), 'fatal');
    expect(mockRecordCrash).not.toHaveBeenCalled(); // not signed in yet: stays pending
    window.dispatchEvent(new CustomEvent('andura:synced'));
    await flushCrashes();
    expect(readPending()).toEqual([]);
    expect(mockRecordCrash).toHaveBeenCalledTimes(1);
    const [t, payload, snap] = mockRecordCrash.mock.calls[0] as unknown as [number, Record<string, unknown>, unknown];
    expect(typeof t).toBe('number');
    expect(payload).toMatchObject({ type: 'fatal', msg: 'Error: before login', count: 1 });
    expect(snap).toEqual({ route: '/app/workout' });
    expect(mockMirror).toHaveBeenCalledTimes(1);
  });

  it('once synced, a non-fatal error is flushed right away', async () => {
    installCrashLog();
    window.dispatchEvent(new CustomEvent('andura:synced'));
    recordCrash(boom('later'), 'error');
    await flushCrashes();
    expect(mockRecordCrash).toHaveBeenCalledTimes(1);
    expect(readPending()).toEqual([]);
  });

  it('drops pending crashes the debug log refuses (collection switched off), without a mirror', async () => {
    mockRecordCrash.mockImplementation(async () => false);
    recordCrash(boom('private'), 'error');
    expect(await flushCrashes()).toBe(0);
    expect(readPending()).toEqual([]);
    expect(mockMirror).not.toHaveBeenCalled();
  });
});
