// Web twin of bundles.js: one language per download (both were ~50 kB of the main chunk).
/** @type {Record<string, any>} the languages loaded so far */
export const BUNDLES = {};

const FETCH = { ro: () => import('./ro.json'), en: () => import('./en.json') };

/** Make sure `locale` is in BUNDLES. @param {'ro' | 'en'} locale @returns {Promise<void> | null} null = already there */
export function loadBundle(locale) {
  if (BUNDLES[locale]) return null;
  return FETCH[locale]().then((m) => { BUNDLES[locale] = m.default; });
}
