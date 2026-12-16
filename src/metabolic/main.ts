// ══ METABOLIC DASHBOARD — entry (metabolic.html, D178) ═══════════════════
// Reads the PUBLIC feed by token (`#<32 hex>` in the hash, never sent to a
// server): plain unauthenticated GET of feeds/<token>.json, no Firebase auth, no
// app stores. Refreshes every 5 minutes; on a network error keeps the last good view.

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

export function start(root: HTMLElement, dbUrl: string): void {
  let last: ViewState | null = null;
  const tick = async (): Promise<void> => {
    const next = await loadState(location.hash, dbUrl);
    // A failed refresh keeps the last good view (marked stale) instead of blanking it.
    const shown: ViewState = next.kind === 'error' && last?.kind === 'ok' ? { ...last, stale: true } : next;
    if (next.kind !== 'error') last = next;
    render(root, shown);
  };
  render(root, { kind: 'loading' });
  void tick();
  setInterval(() => void tick(), REFRESH_MS);
  window.addEventListener('hashchange', () => void tick());
}

const root = typeof document !== 'undefined' ? document.getElementById('metabolic-root') : null;
if (root) start(root, (import.meta.env.VITE_FIREBASE_RTDB_URL as string | undefined) ?? '');
