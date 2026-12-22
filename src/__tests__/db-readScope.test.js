// DB.readScope (perf 2026-12-19) — inside a synchronous scope each stored key is fetched
// from storage once; DB.set refreshes it; the scope never outlives the call.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { DB } from '../db.js';

describe('DB.readScope', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('outside a scope every read goes to storage', () => {
    const spy = vi.spyOn(Storage.prototype, 'getItem');
    localStorage.setItem('k', '1');
    expect(DB.readItem('k')).toBe('1');
    expect(DB.readItem('k')).toBe('1');
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it('inside a scope a key is fetched once (missing keys too)', () => {
    localStorage.setItem('logs', '[1]');
    const spy = vi.spyOn(Storage.prototype, 'getItem');
    const out = DB.readScope(() => [DB.readItem('logs'), DB.get('logs'), DB.getShared('logs'), DB.readItem('none'), DB.get('none')]);
    expect(out).toEqual(['[1]', [1], [1], null, null]);
    expect(spy.mock.calls.map((c) => c[0])).toEqual(['logs', 'none']);
  });

  it('DB.set inside the scope: the next read sees the new value', () => {
    DB.set('logs', [1]);
    const seen = DB.readScope(() => {
      const a = DB.get('logs');
      DB.set('logs', [2]);
      return [a, DB.get('logs'), DB.readItem('logs')];
    });
    expect(seen).toEqual([[1], [2], '[2]']);
  });

  it('nested scopes join the outer one; the scope closes on return and on throw', () => {
    localStorage.setItem('k', 'a');
    const spy = vi.spyOn(Storage.prototype, 'getItem');
    DB.readScope(() => {
      DB.readItem('k');
      DB.readScope(() => DB.readItem('k'));
      DB.readItem('k');
    });
    expect(spy).toHaveBeenCalledTimes(1);
    localStorage.setItem('k', 'b');
    expect(DB.readItem('k')).toBe('b');
    expect(() => DB.readScope(() => { DB.readItem('k'); throw new Error('x'); })).toThrow('x');
    localStorage.setItem('k', 'c');
    expect(DB.readItem('k')).toBe('c');
  });

  it('returns what fn returns', () => {
    expect(DB.readScope(() => 42)).toBe(42);
  });
});

describe('DB.readScope with seeded values', () => {
  it('serves the seed inside, storage outside, also within an open scope', () => {
    DB.set('logs', [1, 2]);
    const inScope = () => DB.readScope(() => { const seen = DB.get('logs'); DB.set('other', seen.length); return seen; }, [['logs', '[1]']]);
    expect(inScope()).toEqual([1]);
    const [before, seeded, after, other] = DB.readScope(() => { DB.get('other'); return [DB.get('logs'), inScope(), DB.get('logs'), DB.get('other')]; });
    expect([before, seeded, after, other]).toEqual([[1, 2], [1], [1, 2], 1]);
    expect(localStorage.getItem('logs')).toBe('[1,2]');
  });
});

describe('DB.scopeGen', () => {
  it('is 0 outside a scope and moves when a scope opens and on every DB.set inside it', () => {
    expect(DB.scopeGen()).toBe(0);
    const gens = DB.readScope(() => {
      const a = DB.scopeGen();
      const b = DB.scopeGen();
      DB.set('k', 1);
      const c = DB.scopeGen();
      DB.readScope(() => DB.set('k', 2));
      return [a, b, c, DB.scopeGen()];
    });
    expect(gens[0]).toBeGreaterThan(0);
    expect(gens[1]).toBe(gens[0]);
    expect(gens[2]).not.toBe(gens[1]);
    expect(gens[3]).not.toBe(gens[2]);
    expect(DB.scopeGen()).toBe(0);
    const next = DB.readScope(() => DB.scopeGen());
    expect(gens).not.toContain(next);
  });
});
