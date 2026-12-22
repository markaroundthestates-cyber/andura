// What the app says about personal data must match what it does (inventory 2026-12-22).
// Signed in, everything is saved to the account automatically; the last 3 workouts of the
// activity log and the app errors go there too; the desktop link is readable by anyone.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import en from '../en.json';
import ro from '../ro.json';

const leaves = (o: unknown): string[] => (typeof o === 'string' ? [o] : Object.values(o as object).flatMap(leaves));

const FALSE_CLAIMS = [
  /never leaves your device/i, /nu paraseste niciodata/i, /local-first/i,
  /^your data stays on your phone/i, /^datele tale raman pe telefon/i,
  /all data is stored on your phone/i, /toate datele se stocheaza pe telefonul/i,
  /sync only what you choose/i, /doar ce alegi sa salvezi/i,
  /optional (firebase|cloud)|backup (is )?optional|backup-ul firebase|separate consent|consimtamantul tau separat|enable cloud backup|activezi backup/i,
  /or other gdpr art\. 9|alte categorii speciale/i, /strictly sporting|strict sportiv/i,
  /collect usage|metrici de utilizare/i, /cloud backup unchanged|backup-ul cloud ramane/i,
];

describe.each([['en', en], ['ro', ro]])('%s: statements about personal data', (_l, dict) => {
  it('makes none of the false claims', () => {
    const bad = leaves(dict).filter((s) => FALSE_CLAIMS.some((re) => re.test(s)));
    expect(bad).toEqual([]);
  });

  it('the desktop link names readiness, logged calories and that anyone can read it', () => {
    const s = dict.settings.prefs.advanced.desktopFeedDesc;
    for (const re of [/readiness|pregatire/i, /calorie|calorii/i, /logged|consumat/i, /anyone|oricine/i, /includ/i]) expect(s).toMatch(re);
  });

  it('Health Connect is explained before the permission: what, in the background, saved in the account', () => {
    const s = dict.settings.prefs.advanced.healthConnectAskBody;
    for (const re of [/weight|greutatea/i, /calor/i, /background|fundal/i, /in your account|in contul tau/i]) expect(s).toMatch(re);
  });

  it('the activity log says it is copied to the account and that off deletes the copy', () => {
    expect(dict.settings.prefs.advanced.collectDesc).toMatch(/saved in your account.*deletes that copy|in contul tau.*copie se sterge/i);
  });
});

// The pages first-time visitors, crawlers and the stores open (public/) are static copies.
describe('static legal pages', () => {
  const page = (name: string): string => readFileSync(join(process.cwd(), 'public', name, 'index.html'), 'utf8')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  const L = en.legalPage;

  it('/privacy/ and /terms/ say what the app says', () => {
    const date = L.versionLine.match(/\d{4}-\d{2}-\d{2}/)![0];
    for (const s of [date, L.privacyIntro, L.privacyCollectBody, L.privacyBasisBody, L.privacyStorageBody, L.privacyProcessorsBody, L.privacyRetentionBody, L.privacySecurityBody]) expect(page('privacy')).toContain(s);
    for (const s of [date, L.termsIntro, L.termsBackupBody, L.termsErrorsBody]) expect(page('terms')).toContain(s);
  });

  it.each(['privacy', 'terms', 'account-deletion'])('/%s/ makes none of the false claims', (name) => {
    expect(FALSE_CLAIMS.filter((re) => re.test(page(name))).map(String)).toEqual([]);
  });
});
