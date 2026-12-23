// ══ OWN SCALE — his rows and pulldowns speak for the curls (dp_own_scale_v1, 2026-12-23) ══
// A curl with no logged relative opened at the population start, whatever he had shown: a pulldown
// of 52 x 10 moved the rows and left the hammer curl at 8 kg. The pulls train the biceps and the
// rear delts too, so his place among lifters on the pulls says about where he stands there.
//
// Only this chain: replayed on real first sessions it came closer than the population start for
// the curls and the rear delts. Press to triceps, squat and hinge to leg curl or calves did not,
// and press to side delts or leg press to leg extension had one lift each to judge by.

import { isEnabled } from '../../util/featureFlags.js';

/**
 * One-rep maxes in kg of the 5th, 20th, 50th, 80th and 95th percentile of lifters, men then women
 * (published standards, strengthlevel.com, read 2026-12-23; dumbbells per hand).
 * @typedef {Record<string, [number[], number[]]>} Standards
 */
/** @type {Standards} */
const PULLS = {
  'Barbell Row': [[43, 62, 87, 116, 147], [18, 30, 44, 62, 82]],
  'Cable Row': [[41, 60, 84, 112, 142], [22, 33, 48, 65, 84]],
  'DB Row': [[17, 27, 42, 59, 78], [9, 14, 22, 30, 40]],
  'Lat Pulldown': [[42, 60, 82, 107, 134], [23, 34, 47, 63, 80]],
};
/** @type {Standards} */
const HELPED = {
  'DB Curl Standing': [[7, 13, 21, 31, 42], [4, 7, 12, 18, 25]],
  'DB Hammer Curl Standing': [[9, 15, 23, 32, 43], [5, 8, 12, 18, 23]],
  'Incline DB Curl': [[8, 13, 19, 25, 33], [5, 8, 11, 15, 20]],
  'Barbell Curl Standing': [[19, 30, 45, 62, 82], [8, 15, 24, 36, 50]],
  'EZ-bar Curl Standing': [[22, 33, 45, 60, 76], [11, 18, 27, 37, 49]],
  'EZ-bar Preacher Curl': [[18, 29, 43, 60, 79], [9, 16, 25, 37, 50]],
  'Cable Curl': [[17, 31, 49, 71, 97], [8, 15, 25, 38, 53]],
  'DB Rear Delt Fly': [[3, 8, 17, 28, 42], [3, 6, 10, 15, 22]],
  'Reverse Pec Deck': [[25, 42, 64, 90, 120], [11, 19, 30, 44, 59]],
  'Face Pull': [[14, 27, 45, 68, 95], [11, 20, 33, 49, 68]],
};

/** Strength older than this is not today's. */
const RECENT_MS = 42 * 86400000;
/** Past the strongest or the weakest by this much: a mistyped load. */
const FAR = 1.4;
/** A first try stays under the estimate, as a same-equipment transfer does. */
const CAREFUL = 0.9;
/** Another muscle's lift is half the word, the population start the other half. */
const HALF = 0.5;
/** Never further than this from the population start. */
const MOST = 2;
const LEAST = 0.6;

/** Place on the five steps (0..4) of a one-rep max; NaN = not believable. @param {number[]} row @param {number} e1rm */
function placeOf(row, e1rm) {
  if (e1rm > row[4] * FAR || e1rm < row[0] / FAR) return NaN;
  if (e1rm <= row[0]) return 0;
  for (let i = 0; i < 4; i++) if (e1rm <= row[i + 1]) return i + Math.log(e1rm / row[i]) / Math.log(row[i + 1] / row[i]);
  return 4;
}
/** @param {number[]} row @param {number} place */
function e1rmAt(row, place) {
  const i = Math.min(3, Math.floor(place));
  return row[i] * (row[i + 1] / row[i]) ** (place - i);
}
/** Lower middle, so an even split leans to the lighter side. @param {number[]} v */
const middle = (v) => [...v].sort((a, b) => a - b)[Math.floor((v.length - 1) / 2)];

/**
 * The one-rep max a first load of `ex` is worked out from: `start` (the population's) moved half
 * way toward what his recent pulls say. A pull with nothing but sets rated hard never raises it.
 * @param {any} dp DP (getLogs, e1RMForSet)
 * @param {string} ex a lift with no history @param {number} start
 * @param {string|null|undefined} sex @param {number} now
 * @returns {number}
 */
export function ownStart(dp, ex, start, sex, now) {
  const standard = HELPED[ex];
  if (!standard || !isEnabled('dp_own_scale_v1')) return start;
  const s = String(sex).toLowerCase() === 'f' ? 1 : 0;
  const places = [];
  let onlyHard = true;
  for (const pull of Object.keys(PULLS)) {
    const rows = dp.getLogs(pull, 12).filter((/** @type {any} */ l) => now - Number(l.ts) <= RECENT_MS);
    const ok = rows.filter((/** @type {any} */ l) => !(Number(l.rpe) >= 8.5));
    const shown = (ok.length ? ok : rows).map((/** @type {any} */ l) => dp.e1RMForSet(l.w, l.reps, l.rpe, pull)).filter((/** @type {any} */ e) => e > 0);
    const place = shown.length ? placeOf(PULLS[pull][s], middle(shown)) : NaN;
    if (!(place >= 0)) continue;
    places.push(place);
    if (ok.length) onlyHard = false;
  }
  if (!places.length) return start;
  const his = e1rmAt(standard[s], middle(places)) * CAREFUL;
  return start * Math.max(LEAST, Math.min((his / start) ** HALF, onlyHard ? 1 : MOST));
}
