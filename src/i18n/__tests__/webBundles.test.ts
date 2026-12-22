// The web downloads only the active language (bundles.lazy.js, wired in vite.config.js).
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ro from '../ro.json';
import en from '../en.json';
import genericTitles from '../genericTitles.json';

vi.mock('../bundles.js', () => vi.importActual('../bundles.lazy.js'));

type I18n = typeof import('../index.js');
let i18n: I18n;

/** A fresh app start with this language stored. */
async function boot(locale: string): Promise<void> {
  localStorage.clear();
  localStorage.setItem('sf.locale', locale);
  vi.resetModules();
  const { BUNDLES } = await import('../bundles.js'); // a mocked module outlives the reset
  for (const k of Object.keys(BUNDLES)) delete BUNDLES[k];
  i18n = await import('../index.js');
}
const CTA = 'onboarding.continueCta';

describe('one language on the web', () => {
  beforeEach(() => boot('ro'));

  it('the start loads the active language only', async () => {
    await i18n.loadActiveBundle();
    expect(i18n.t(CTA)).toBe(ro.onboarding.continueCta);
    expect(i18n._getBundle('en')).toBeNull();
  });

  it('a switch shows nothing half done: the old language until the new one is here', async () => {
    await i18n.loadActiveBundle();
    const seen: string[] = [];
    const onChange = (): void => { seen.push(i18n.t(CTA)); };
    window.addEventListener('andura:localechange', onChange);
    expect(i18n.setLocale('en')).toBe(true);
    expect(i18n.t(CTA)).toBe(ro.onboarding.continueCta);
    await vi.waitFor(() => expect(seen).toEqual([en.onboarding.continueCta]));
    expect(document.documentElement.lang).toBe('en');
    window.removeEventListener('andura:localechange', onChange);
  });

  it('changing his mind while the other language downloads keeps the last choice', async () => {
    await i18n.loadActiveBundle();
    i18n.setLocale('en');
    i18n.setLocale('ro');
    await vi.waitFor(() => expect(i18n._getBundle('en')).not.toBeNull());
    await Promise.resolve();
    expect(i18n.getCurrentLocale()).toBe('ro');
    expect(localStorage.getItem('sf.locale')).toBe('ro');
  });
});

// A text read while the modules load would come before the language: a key on the screen.
it('no module of the app reads a text before the language is loaded', async () => {
  await boot('en');
  const { logger } = await import('../../util/logger.js');
  const warn = vi.spyOn(logger, 'warn');
  const modules = import.meta.glob(['../../react/**/*.{ts,tsx}', '!../../react/**/__tests__/**']);
  for (const load of Object.values(modules)) await load();
  expect(Object.keys(modules).length).toBeGreaterThan(100);
  expect(warn.mock.calls.flat().filter((m) => String(m).includes('Missing key'))).toEqual([]);
  expect(i18n._getBundle('en')).toBeNull();
}, 120_000);

it('no other module pulls a whole language into the main chunk', () => {
  const sources = import.meta.glob(['../../**/*.{js,ts,tsx}', '!../../**/__tests__/**', '!../../**/tests/**'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
  const users = Object.keys(sources).filter((f) => /['"][^'"]*\/(ro|en)\.json['"]/.test(sources[f]!));
  expect(users.sort()).toEqual(['../bundles.js', '../bundles.lazy.js']);
  expect(readFileSync('vite.config.js', 'utf8')).toContain('oneLanguage(),');
});

it('the generic titles are the ones of both languages', () => {
  const titles = [en, ro].flatMap((b) => [b.postRpe.fallbackTitle, b.workout.sessionTitle.fallback, b.coachToday.fallbackTitle, b.postSummary.fallbackTitle]);
  expect(genericTitles).toEqual(titles);
});
