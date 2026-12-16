// Desktop feed (Crimson) opt-in toggle on SettingsPrefs — OFF by default,
// enable shows the feed URL + copy, disable hides it. desktopFeed mocked.

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const FEED_URL = 'https://fittracker-c34e8-default-rtdb.example.app/feeds/3f9a1c7e5b2d48a0c6e1f7b39d2a5e84.json';

const h = vi.hoisted(() => ({
  url: vi.fn<() => string | null>(),
  enable: vi.fn<() => Promise<string | null>>(),
  disable: vi.fn<() => Promise<boolean>>(),
  metabolicOn: vi.fn<() => boolean>(),
  setMetabolic: vi.fn<(on: boolean) => Promise<boolean>>(),
}));

vi.mock('../../../lib/desktopFeed', () => ({
  getDesktopFeedUrl: () => h.url(),
  enableDesktopFeed: () => h.enable(),
  disableDesktopFeed: () => h.disable(),
  isFeedMetabolicOn: () => h.metabolicOn(),
  setFeedMetabolic: (on: boolean) => h.setMetabolic(on),
  getMetabolicDashboardUrl: () => 'https://andura.app/metabolic.html#3f9a1c7e5b2d48a0c6e1f7b39d2a5e84',
}));

import { SettingsPrefs } from '../../../routes/screens/cont/SettingsPrefs';
import { _resetI18nCache, setLocale } from '../../../../i18n/index.js';

function renderScreen() {
  return render(
    <MemoryRouter>
      <SettingsPrefs />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  localStorage.clear();
  _resetI18nCache();
  setLocale('ro');
  h.url.mockReset().mockReturnValue(null);
  h.enable.mockReset().mockResolvedValue(FEED_URL);
  h.disable.mockReset().mockResolvedValue(true);
  h.metabolicOn.mockReset().mockReturnValue(false);
  h.setMetabolic.mockReset().mockResolvedValue(true);
});

describe('SettingsPrefs — desktop feed toggle', () => {
  it('is off by default with the RO label and no URL', () => {
    renderScreen();
    const toggle = screen.getByTestId('advanced-desktop-feed-toggle');
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    expect(toggle).toHaveTextContent('Feed desktop (Crimson)');
    expect(screen.queryByTestId('advanced-desktop-feed-url')).toBeNull();
  });

  it('enable shows the full feed URL and a working copy button', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    renderScreen();
    fireEvent.click(screen.getByTestId('advanced-desktop-feed-toggle'));
    await waitFor(() => expect(screen.getByTestId('advanced-desktop-feed-url')).toHaveTextContent(FEED_URL));
    expect(h.enable).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('advanced-desktop-feed-toggle')).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByTestId('advanced-desktop-feed-copy'));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(FEED_URL));
  });

  it('already-enabled feed renders ON; disable hides the URL', async () => {
    h.url.mockReturnValue(FEED_URL);
    renderScreen();
    expect(screen.getByTestId('advanced-desktop-feed-toggle')).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByTestId('advanced-desktop-feed-toggle'));
    await waitFor(() => expect(screen.queryByTestId('advanced-desktop-feed-url')).toBeNull());
    expect(h.disable).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('advanced-desktop-feed-toggle')).toHaveAttribute('aria-checked', 'false');
  });

  it('a failed disable (offline) stays ON with the URL', async () => {
    h.url.mockReturnValue(FEED_URL);
    h.disable.mockResolvedValue(false);
    renderScreen();
    fireEvent.click(screen.getByTestId('advanced-desktop-feed-toggle'));
    await waitFor(() => expect(h.disable).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByTestId('advanced-desktop-feed-toggle')).not.toBeDisabled());
    expect(screen.getByTestId('advanced-desktop-feed-toggle')).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByTestId('advanced-desktop-feed-url')).toHaveTextContent(FEED_URL);
  });

  it('a failed enable (anonymous) stays off', async () => {
    h.enable.mockResolvedValue(null);
    renderScreen();
    fireEvent.click(screen.getByTestId('advanced-desktop-feed-toggle'));
    await waitFor(() => expect(h.enable).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByTestId('advanced-desktop-feed-toggle')).not.toBeDisabled());
    expect(screen.getByTestId('advanced-desktop-feed-toggle')).toHaveAttribute('aria-checked', 'false');
    expect(screen.queryByTestId('advanced-desktop-feed-url')).toBeNull();
  });
});

describe('SettingsPrefs — metabolic data in feed (D178)', () => {
  it('hidden while the feed is off', () => {
    renderScreen();
    expect(screen.queryByTestId('advanced-desktop-feed-metabolic-toggle')).toBeNull();
  });

  it('with the feed on: OFF by default; turning it on shows the dashboard link', async () => {
    h.url.mockReturnValue(FEED_URL);
    renderScreen();
    const toggle = screen.getByTestId('advanced-desktop-feed-metabolic-toggle');
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    expect(toggle).toHaveTextContent('Date metabolice in feed');
    h.setMetabolic.mockImplementation(async (on) => {
      h.metabolicOn.mockReturnValue(on);
      return true;
    });
    fireEvent.click(toggle);
    await waitFor(() => expect(screen.getByTestId('advanced-desktop-feed-metabolic-toggle')).toHaveAttribute('aria-checked', 'true'));
    expect(h.setMetabolic).toHaveBeenCalledWith(true);
    expect(screen.getByTestId('advanced-desktop-feed-metabolic-url')).toHaveTextContent('/metabolic.html#3f9a1c7e5b2d48a0c6e1f7b39d2a5e84');
  });

  it('a failed write keeps the stored state', async () => {
    h.url.mockReturnValue(FEED_URL);
    h.setMetabolic.mockResolvedValue(false);
    renderScreen();
    fireEvent.click(screen.getByTestId('advanced-desktop-feed-metabolic-toggle'));
    await waitFor(() => expect(h.setMetabolic).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByTestId('advanced-desktop-feed-metabolic-toggle')).not.toBeDisabled());
    expect(screen.getByTestId('advanced-desktop-feed-metabolic-toggle')).toHaveAttribute('aria-checked', 'false');
  });
});
