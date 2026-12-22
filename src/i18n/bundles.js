// The texts of both languages, in the app from the start: native app and tests. The web build
// uses bundles.lazy.js instead (vite.config.js), which downloads only the language shown.
import ro from './ro.json';
import en from './en.json';

/** @type {Record<string, any>} the languages loaded so far */
export const BUNDLES = { ro, en };

/** Make sure `locale` is in BUNDLES. @param {'ro' | 'en'} _locale @returns {Promise<void> | null} null = already there */
export function loadBundle(_locale) {
  return null;
}
