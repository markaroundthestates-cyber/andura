// ══ I18N KEYS — every literal t('...') key in the native app exists ═════════
// The native screens share the PWA bundles (src/i18n/en.json + ro.json). A key
// that exists in neither renders as the raw key on the device. Scan the native
// source for literal t('a.b') calls and require a string leaf in BOTH locales.

import * as fs from 'fs';
import * as path from 'path';
import en from '../../../src/i18n/en.json';
import ro from '../../../src/i18n/ro.json';

const MOBILE = path.resolve(__dirname, '../..');

function leaf(bundle: unknown, key: string): unknown {
  let cur: unknown = bundle;
  for (const part of key.split('.')) {
    if (cur === null || typeof cur !== 'object' || !(part in (cur as Record<string, unknown>))) return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === '__tests__' || e.name === '__mocks__' || e.name.startsWith('.')) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) sourceFiles(p, out);
    else if (/\.(tsx?|jsx?)$/.test(e.name) && !/\.test\./.test(e.name)) out.push(p);
  }
  return out;
}

it('resolves every literal t() key under mobile/ in en and ro', () => {
  const files = ['app', 'components', 'lib'].flatMap((d) => sourceFiles(path.join(MOBILE, d)));
  expect(files.length).toBeGreaterThan(50);
  const missing: string[] = [];
  let checked = 0;
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8');
    for (const m of src.matchAll(/\bt\(\s*(['"])([A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)+)\1/g)) {
      const key = m[2] as string;
      checked += 1;
      if (typeof leaf(en, key) !== 'string' || typeof leaf(ro, key) !== 'string') {
        missing.push(`${path.relative(MOBILE, f)}: ${key}`);
      }
    }
  }
  expect(checked).toBeGreaterThan(500);
  expect(missing).toEqual([]);
});
