// ══ METABOLIC DASHBOARD — entry (metabolic.html, D178) ═══════════════════
// Reads the PUBLIC feed by token (`#<32 hex>` in the hash, never sent to a
// server): plain unauthenticated GET of feeds/<token>.json, no Firebase auth, no
// app stores. Refreshes every 5 minutes; on a network error keeps the last good view
// of the SAME token. A token change resets the view, and a response that is no
// longer the latest request (older tick / previous token) is dropped.

import { render } from './render';
import type { ViewState } from './render';
import { buildDashboard, parseToken, readFeed } from './viewModel';

export const REFRESH_MS = 5 * 60_000;

export async function loadState(hash: string, dbUrl: string, fetchFn: typeof fetch = fetch): Promise<ViewState> {
  const token = parseToken(hash);
  if (!token) return { kind: 'no-token' };
  if (!dbUrl) return { kind: 'no-config' };
  try {
    // no-store: always the current snapshot, never the HTTP cache.
    const res = await fetchFn(`${dbUrl}/feeds/${token}.json`, { cache: 'no-store' });
    if (!res.ok) return { kind: 'error' };
    const read = readFeed(await res.json());
    if (read.kind !== 'ok') return read;
    return { kind: 'ok', vm: buildDashboard(read.ts, read.m) };
  } catch {
    return { kind: 'error' };
  }
}

/** One refresh step; keyed by token, stale responses ignored (generation counter). */
export function createTick(root: HTMLElement, dbUrl: string, fetchFn: typeof fetch = fetch): () => Promise<void> {
  let gen = 0;
  let last: { token: string | null; state: ViewState } | null = null;
  return async () => {
    const my = ++gen;
    const hash = location.hash;
    const token = parseToken(hash);
    if (last && last.token !== token) {
      last = null; // never show the previous token's data, not even as stale
      render(root, { kind: 'loading' });
    }
    const next = await loadState(hash, dbUrl, fetchFn);
    if (my !== gen) return; // a newer request (or another token) owns the view
    // A failed refresh keeps the last good view of this token (marked stale) instead of blanking it.
    const shown: ViewState = next.kind === 'error' && last?.state.kind === 'ok' ? { ...last.state, stale: true } : next;
    if (next.kind !== 'error') last = { token, state: next };
    render(root, shown);
  };
}

export function start(root: HTMLElement, dbUrl: string): void {
  const tick = createTick(root, dbUrl);
  render(root, { kind: 'loading' });
  void tick();
  setInterval(() => void tick(), REFRESH_MS);
  window.addEventListener('hashchange', () => void tick());
}

const root = typeof document !== 'undefined' ? document.getElementById('metabolic-root') : null;
if (root) start(root, (import.meta.env.VITE_FIREBASE_RTDB_URL as string | undefined) ?? '');
