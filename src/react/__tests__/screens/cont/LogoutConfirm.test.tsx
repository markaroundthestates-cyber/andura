// D047 RIP-OUT — LogoutConfirm drill-down tests.

import type { JSX } from 'react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import { LogoutConfirm } from '../../../routes/screens/cont/LogoutConfirm';
import { useAppStore } from '../../../stores/appStore';
import { useAerobicStore } from '../../../stores/aerobicStore';
import { useCoachStore } from '../../../stores/coachStore';

// Wave E4 i18n locale pin — these specs were written against RO copy;
// force RO locale so existing assertions keep their semantics. EN coverage
// is verified separately by src/i18n/__tests__/i18nNoRoLeak.test.tsx.
import { beforeEach as __i18nBeforeEach } from 'vitest';
import { setLocale as __setLocale, _resetI18nCache as __resetI18n } from '../../../../i18n/index.js';
__i18nBeforeEach(() => { try { localStorage.removeItem('sf.locale'); } catch {} __resetI18n(); __setLocale('ro'); });


vi.mock('../../../../auth.js', () => ({
  signOut: vi.fn(() => {
    localStorage.removeItem('firebase-id-token');
    localStorage.removeItem('firebase-uid');
    localStorage.removeItem('firebase-refresh-token');
  }),
}));

// Sync owed to the cloud: controlled per test (default: nothing owed).
const sync = vi.hoisted(() => ({ fbPending: false, storePending: false, online: false, account: true, gate: null as null | Promise<void> }));
vi.mock('../../../../firebase.js', () => ({
  hasPendingPush: () => sync.fbPending,
  flushPendingPush: async () => { if (sync.gate) await sync.gate; if (sync.online) sync.fbPending = false; return sync.online; },
  getUserPath: () => (sync.account ? 'users/u1' : null),
}));
vi.mock('../../../lib/storeSync', () => ({
  hasPendingStorePushes: () => sync.storePending,
  flushPendingStorePushes: async () => { if (sync.online) sync.storePending = false; return sync.online; },
}));

function LocationProbe(): JSX.Element {
  const loc = useLocation();
  return <div data-testid="probe" data-pathname={loc.pathname} />;
}

function renderScreen() {
  return render(
    <MemoryRouter initialEntries={['/app/cont/logout-confirm']}>
      <Routes>
        <Route path="/app/cont/logout-confirm" element={<LogoutConfirm />} />
        <Route path="/app/cont/settings-danger" element={<LocationProbe />} />
        <Route path="/auth" element={<LocationProbe />} />
      </Routes>
    </MemoryRouter>
  );
}

beforeEach(() => {
  sync.fbPending = false; sync.storePending = false; sync.online = false; sync.account = true; sync.gate = null;
  localStorage.clear(); __resetI18n(); __setLocale("ro");
  useAppStore.setState({ isSkipAuth: false, isAuthenticated: false });
});

describe('LogoutConfirm — D047 drill-down', () => {
  it('renders heading "Iesi din cont"', () => {
    renderScreen();
    expect(screen.getByRole('heading', { name: /Iesi din cont/i, level: 1 })).toBeInTheDocument();
  });

  it('no account: says the workouts are only on this phone and will be lost', () => {
    sync.account = false;
    renderScreen();
    const text = screen.getByTestId('logout-confirm').textContent ?? '';
    expect(text).toMatch(/doar pe acest telefon/);
    expect(text).toMatch(/se sterg definitiv/);
    expect(text).not.toMatch(/salvate in contul tau/);
  });

  it('renders confirm question + honest cloud-vs-local body', () => {
    renderScreen();
    expect(screen.getByRole('heading', { name: /Iesi din cont\?/i })).toBeInTheDocument();
    // Cloud-safe reassurance: account + logged workouts + PRs come back.
    expect(screen.getByText(/antrenamentele logate.*raman/i)).toBeInTheDocument();
    // Honest local-wipe disclosure: visible history + weight chart + streak
    // clear on this device (shared-device privacy, NOT recoverable on re-login).
    expect(screen.getByText(/istoricul.*se sterg de pe acest/i)).toBeInTheDocument();
  });

  it('confirm clears firebase tokens + navigates /auth (signOut path A007 preserved)', () => {
    localStorage.setItem('firebase-id-token', 'test-token');
    localStorage.setItem('firebase-uid', 'test-uid');
    renderScreen();
    fireEvent.click(screen.getByTestId('logout-confirm-accept'));
    expect(localStorage.getItem('firebase-id-token')).toBeNull();
    expect(localStorage.getItem('firebase-uid')).toBeNull();
    expect(screen.getByTestId('probe')).toHaveAttribute('data-pathname', '/auth');
  });

  it('H1 — confirm wipes local user data (not just tokens) so next user starts clean', () => {
    // Seed user A's local data + the data-owner marker.
    localStorage.setItem('logs', JSON.stringify([{ ts: 1, ex: 'Squat', w: 100 }]));
    localStorage.setItem('weights', JSON.stringify({ '2026-05-01': 80 }));
    localStorage.setItem('wv2-workout-store', 'a-state');
    localStorage.setItem('data-owner-uid', 'uid-A');
    renderScreen();
    fireEvent.click(screen.getByTestId('logout-confirm-accept'));
    // Shared-device leak vector closed: A's data gone after logout.
    expect(localStorage.getItem('logs')).toBeNull();
    expect(localStorage.getItem('weights')).toBeNull();
    expect(localStorage.getItem('wv2-workout-store')).toBeNull();
    expect(localStorage.getItem('data-owner-uid')).toBeNull();
  });

  it('XCUT-2 confirm resets aerobicStore + coachStore in memory (shared-device leak)', () => {
    useAerobicStore.setState({ sessions: [{ date: '2026-05-30', type: 'zumba', minutes: 40, kcal: 260, ts: 7 }], lastDuration: 40 });
    useCoachStore.setState({ reactivateDismissed: true, persona: 'marius' });
    renderScreen();
    fireEvent.click(screen.getByTestId('logout-confirm-accept'));
    expect(useAerobicStore.getState().sessions).toEqual([]);
    expect(useCoachStore.getState().reactivateDismissed).toBe(false);
    expect(useCoachStore.getState().persona).toBe('gigica');
  });

  it('U-14 confirm resets isSkipAuth so skip-auth user truly exits', () => {
    useAppStore.setState({ isSkipAuth: true, isAuthenticated: false });
    renderScreen();
    fireEvent.click(screen.getByTestId('logout-confirm-accept'));
    expect(useAppStore.getState().isSkipAuth).toBe(false);
    expect(screen.getByTestId('probe')).toHaveAttribute('data-pathname', '/auth');
  });

  it('a workout not yet in the cloud is sent before the wipe', async () => {
    sync.storePending = true; sync.online = true;
    localStorage.setItem('firebase-uid', 'test-uid');
    renderScreen();
    fireEvent.click(screen.getByTestId('logout-confirm-accept'));
    await waitFor(() => expect(screen.getByTestId('probe')).toHaveAttribute('data-pathname', '/auth'));
    expect(sync.storePending).toBe(false);
  });

  it('offline with an unsent workout: warns first, signs out only on "Iesi oricum"', async () => {
    sync.fbPending = true;
    localStorage.setItem('firebase-uid', 'test-uid');
    localStorage.setItem('logs', JSON.stringify([{ ts: 1, ex: 'Squat', w: 100 }]));
    renderScreen();
    fireEvent.click(screen.getByTestId('logout-confirm-accept'));
    await waitFor(() => expect(screen.getByTestId('logout-unsynced')).toBeInTheDocument());
    expect(localStorage.getItem('firebase-uid')).toBe('test-uid');
    expect(localStorage.getItem('logs')).not.toBeNull();
    expect(screen.getByTestId('logout-confirm-accept')).toHaveTextContent('Iesi oricum');
    fireEvent.click(screen.getByTestId('logout-confirm-accept'));
    expect(localStorage.getItem('firebase-uid')).toBeNull();
    expect(screen.getByTestId('probe')).toHaveAttribute('data-pathname', '/auth');
  });

  it('cancel while saving keeps the user signed in after the save lands (Codex fix-review 12-16 sync #6)', async () => {
    sync.fbPending = true; sync.online = true;
    let release: () => void = () => {};
    sync.gate = new Promise<void>((r) => { release = r; });
    localStorage.setItem('firebase-uid', 'test-uid');
    localStorage.setItem('logs', JSON.stringify([{ ts: 1, ex: 'Squat', w: 100 }]));
    useAppStore.setState({ isAuthenticated: true });
    renderScreen();
    fireEvent.click(screen.getByTestId('logout-confirm-accept'));
    fireEvent.click(screen.getByTestId('logout-confirm-cancel'));
    expect(screen.getByTestId('probe')).toHaveAttribute('data-pathname', '/app/cont/settings-danger');
    release();
    await waitFor(() => expect(sync.fbPending).toBe(false));
    await new Promise((r) => setTimeout(r, 0));
    sync.gate = null;
    expect(localStorage.getItem('firebase-uid')).toBe('test-uid');
    expect(localStorage.getItem('logs')).not.toBeNull();
    expect(useAppStore.getState().isAuthenticated).toBe(true);
  });

  it('in a live session: the friends are told before the token goes', async () => {
    const live = await import('../../../lib/liveSession');
    const { useWorkoutStore } = await import('../../../stores/workoutStore');
    localStorage.setItem('firebase-id-token', 'tok');
    let tokenThen: string | null = null;
    const leave = vi.spyOn(live, 'leaveLive').mockImplementation(async () => { tokenThen = localStorage.getItem('firebase-id-token'); });
    useWorkoutStore.setState({ liveSession: { host: 'daniel', startedAt: 1 } });
    renderScreen();
    fireEvent.click(screen.getByTestId('logout-confirm-accept'));
    await waitFor(() => expect(screen.getByTestId('probe').getAttribute('data-pathname')).toBe('/auth'));
    expect(tokenThen).toBe('tok');
    expect(localStorage.getItem('firebase-id-token')).toBeNull();
    leave.mockRestore();
  });

  it('cancel navigates back settings-danger', () => {
    renderScreen();
    fireEvent.click(screen.getByTestId('logout-confirm-cancel'));
    expect(screen.getByTestId('probe')).toHaveAttribute('data-pathname', '/app/cont/settings-danger');
  });

  it('back arrow navigates settings-danger', () => {
    renderScreen();
    fireEvent.click(screen.getByRole('button', { name: /Inapoi/i }));
    expect(screen.getByTestId('probe')).toHaveAttribute('data-pathname', '/app/cont/settings-danger');
  });

  it('no diacritics in UI text', () => {
    const { container } = renderScreen();
    expect(/[ăâîșțĂÂÎȘȚ]/.test(container.textContent ?? '')).toBe(false);
  });
});
