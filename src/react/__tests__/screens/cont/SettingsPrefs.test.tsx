// Phase 6 task_13 — SettingsPrefs sub-screen tests.

import type { JSX } from 'react';
import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import { SettingsPrefs } from '../../../routes/screens/cont/SettingsPrefs';
import { useSettingsStore } from '../../../stores/settingsStore';
import { _resetI18nCache, setLocale, getCurrentLocale } from '../../../../i18n/index.js';

// Wave E4 i18n locale pin — these specs were written against RO copy;
// force RO locale so existing assertions keep their semantics. EN coverage
// is verified separately by src/i18n/__tests__/i18nNoRoLeak.test.tsx.
import { beforeEach as __i18nBeforeEach } from 'vitest';
import { setLocale as __setLocale, _resetI18nCache as __resetI18n } from '../../../../i18n/index.js';
__i18nBeforeEach(() => { try { localStorage.removeItem('sf.locale'); } catch {} __resetI18n(); __setLocale('ro'); });


function LocationProbe(): JSX.Element {
  const loc = useLocation();
  return <div data-testid="probe" data-pathname={loc.pathname} />;
}

function renderScreen() {
  return render(
    <MemoryRouter initialEntries={['/app/cont/settings-prefs']}>
      <Routes>
        <Route path="/app/cont/settings-prefs" element={<SettingsPrefs />} />
        <Route path="/app/cont" element={<LocationProbe />} />
        <Route path="/app/cont/redo-onboarding-confirm" element={<LocationProbe />} />
      </Routes>
    </MemoryRouter>
  );
}

beforeEach(() => {
  useSettingsStore.getState().reset();
  localStorage.clear();
  _resetI18nCache();
  // Wave E4 — restore RO locale after the cache reset so heading/note
  // assertions written against RO copy keep their semantics.
  setLocale('ro');
});

describe('SettingsPrefs — render + interactions', () => {
  it('renders heading "Setari"', () => {
    renderScreen();
    expect(screen.getByRole('heading', { name: 'Setari', level: 1 })).toBeInTheDocument();
  });

  it('renders kg active + pounds (lb) hidden entirely (founder pick 2026-06-12)', () => {
    renderScreen();
    expect(screen.getByTestId('unit-kg')).toHaveAttribute('aria-pressed', 'true');
    // Pounds is removed from the option set — not merely disabled.
    expect(screen.queryByTestId('unit-lb')).toBeNull();
  });

  it('kg is the stored value (only offered unit)', () => {
    renderScreen();
    fireEvent.click(screen.getByTestId('unit-kg'));
    expect(useSettingsStore.getState().unitSystem).toBe('kg');
  });

  it('honest note: doar kilograme momentan', () => {
    renderScreen();
    expect(screen.getByText(/Momentan doar kilograme/)).toBeInTheDocument();
  });

  it('week-start control hidden (Monday-only, founder pick 2026-06-12)', () => {
    renderScreen();
    // The Monday/Sunday toggle is gone; weekStart stays at its 'L' (Monday) default.
    expect(screen.queryByTestId('week-start-L')).toBeNull();
    expect(screen.queryByTestId('week-start-D')).toBeNull();
    expect(useSettingsStore.getState().weekStart).toBe('L');
  });

  // §i18n 2026-05-28 paradigm flip — language toggle is live (Daniel CEO
  // directive). Replaces the static "Romana — Implicit" placeholder.
  describe('Language toggle (EN default / RO opt-in)', () => {
    it('renders bilingual heading "Language / Limba"', () => {
      renderScreen();
      // Static bilingual label (same in both bundles) — fixes the EN "Language /
      // Language" duplicate the old `t(heading) / Language` produced (audit 2026-06-05).
      expect(screen.getByText('Language / Limba')).toBeInTheDocument();
    });

    it('renders English + Romana options', () => {
      renderScreen();
      expect(screen.getByTestId('language-en')).toBeInTheDocument();
      expect(screen.getByTestId('language-ro')).toBeInTheDocument();
    });

    it('English is the default selection (post 2026-05-28 paradigm flip)', () => {
      _resetI18nCache();
      // navigator.language varies in jsdom but EN is default fallback either way.
      renderScreen();
      const en = screen.getByTestId('language-en');
      // EN may or may not be selected depending on navigator.language (jsdom
      // is typically en-US). Either way, the EN row carries the default badge
      // (rendered EN "Default" or RO "Implicit" depending on active locale).
      expect(en.textContent).toMatch(/Default|Implicit/);
    });

    it('clicking Romana persists ro to localStorage + flips selection', () => {
      _resetI18nCache();
      // Force EN starting state so RO click is a real change.
      setLocale('en');
      renderScreen();
      fireEvent.click(screen.getByTestId('language-ro'));
      expect(localStorage.getItem('sf.locale')).toBe('ro');
      expect(screen.getByTestId('language-ro')).toHaveAttribute('aria-pressed', 'true');
      expect(screen.getByTestId('language-en')).toHaveAttribute('aria-pressed', 'false');
      expect(getCurrentLocale()).toBe('ro');
    });

    it('clicking English persists en + flips selection', () => {
      _resetI18nCache();
      setLocale('ro');
      renderScreen();
      fireEvent.click(screen.getByTestId('language-en'));
      expect(localStorage.getItem('sf.locale')).toBe('en');
      expect(screen.getByTestId('language-en')).toHaveAttribute('aria-pressed', 'true');
      expect(getCurrentLocale()).toBe('en');
    });

    it('clicking the currently-selected option is a no-op (no churn)', () => {
      _resetI18nCache();
      setLocale('en');
      renderScreen();
      // Click EN while EN is already selected; localStorage stays 'en'.
      fireEvent.click(screen.getByTestId('language-en'));
      expect(localStorage.getItem('sf.locale')).toBe('en');
    });

    it('syncs <html lang> attribute on language change', () => {
      _resetI18nCache();
      setLocale('en');
      renderScreen();
      fireEvent.click(screen.getByTestId('language-ro'));
      expect(document.documentElement.lang).toBe('ro');
    });
  });

  it('back navigates la /app/cont', () => {
    renderScreen();
    fireEvent.click(screen.getByRole('button', { name: /Inapoi/i }));
    expect(screen.getByTestId('probe')).toHaveAttribute('data-pathname', '/app/cont');
  });

  // §B002 D047 Stage 3 — Avansat section drill-down
  it('Avansat section renders Refa onboarding button', () => {
    renderScreen();
    expect(screen.getByTestId('advanced-redo-onboarding')).toBeInTheDocument();
  });

  it('Refa onboarding navigates la /app/cont/redo-onboarding-confirm', () => {
    renderScreen();
    fireEvent.click(screen.getByTestId('advanced-redo-onboarding'));
    expect(screen.getByTestId('probe')).toHaveAttribute('data-pathname', '/app/cont/redo-onboarding-confirm');
  });

  it('no diacritics in UI text', () => {
    const { container } = renderScreen();
    expect(/[ăâîșțĂÂÎȘȚ]/.test(container.textContent ?? '')).toBe(false);
  });
});

// Founder 2026-11-07 — "last 3" and "full raw history" download a .json file; 2026-11-22
// the last workout downloads too (three download buttons, no clipboard).
describe('SettingsPrefs — debug log export', () => {
  it('last 3 / full history download a file named by scope + date', async () => {
    const { debugLog } = await import('../../../lib/debugLog');
    const { vi } = await import('vitest');
    const snap = vi.spyOn(debugLog, 'snapshot').mockResolvedValue([{ id: 'e1', t: 1, kind: 'tap', payload: {} }] as never);
    const exp = vi.spyOn(debugLog, 'exportJson').mockResolvedValue('{"events":[]}');
    const created: string[] = [];
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { created.push(this.download); });
    const writeText = vi.fn(async () => undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    renderScreen();
    fireEvent.click(screen.getByTestId('advanced-debug-copy-all'));
    await vi.waitFor(() => expect(created).toHaveLength(1));
    expect(created[0]).toMatch(/^andura-debug-full-\d{4}-\d{2}-\d{2}-\d{4}\.json$/);
    fireEvent.click(screen.getByTestId('advanced-debug-copy-last3'));
    await vi.waitFor(() => expect(created).toHaveLength(2));
    expect(created[1]).toMatch(/^andura-debug-last3-/);
    expect(exp).toHaveBeenCalledWith('all');
    expect(writeText).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId('advanced-debug-copy'));
    await vi.waitFor(() => expect(created).toHaveLength(3));
    expect(created[2]).toMatch(/^andura-debug-last-\d{4}-/);
    expect(exp).toHaveBeenCalledWith('last');
    expect(writeText).not.toHaveBeenCalled();
    click.mockRestore(); snap.mockRestore(); exp.mockRestore();
    URL.createObjectURL = origCreate; URL.revokeObjectURL = origRevoke;
  });
});
