// Which lifts are done with help. Apart from assistedLift.js, which reads the machine ladders,
// so the readers of the log can ask too.

import { EXERCISE_METADATA } from '../exerciseLibrary.js';
import { isEnabled } from '../../util/featureFlags.js';

/** Each lift with the same movement done without help (its logs carry the body weight). */
export const ASSISTED = /** @type {Record<string, string[]>} */ ({
  'Assisted Dip Machine': ['Dip'],
  'Band-Assisted Dip': ['Dip'],
  'Band-Assisted Pull-up': ['Pull-up', 'Chin-up'],
  'Assisted Pullup Machine': ['Pull-up', 'Chin-up'],
  'Chin-Up Assisted Band': ['Chin-up', 'Pull-up'],
  'Chin-Up Assisted Machine': ['Chin-up', 'Pull-up'],
  'Nordic Hamstring Curl Assisted': [],
});
/** Old sessions carry only the Romanian name. */
const NAMES = new Set(Object.keys(ASSISTED).flatMap((n) => [n, /** @type {any} */ (EXERCISE_METADATA)[n]?.nameRo ?? n]));

/** The logged kg of this lift is help. @param {string|null|undefined} name @returns {boolean} */
export function isAssisted(name) {
  return typeof name === 'string' && NAMES.has(name) && isEnabled('dp_assisted_lifts_v1');
}
