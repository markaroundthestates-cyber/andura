// ── Equipment-memory storage (founder Busy/Missing redesign 2026-06-12) ──────
// Split sibling of refusalFlowStorage / missingEquipmentStorage (barrel preserved).
//
// PER-EXERCISE missing-equipment memory, distinct from the COARSE 10-item
// wv2-missing-equipment picker (missingEquipmentStorage.js, Account › AparateLipsa):
//   - wv2-missing-equipment  → 10 coarse station IDs (gantere / leg-press / …)
//     the user manually toggles; getDailyWorkout subtracts the coarse TYPES.
//   - wv2-equipment-missing-exercises (THIS module) → the set of SPECIFIC EN
//     canonical EXERCISE names the user told the coach they cannot do because
//     THAT machine/station is absent (the in-session "Aparat lipsa" → confirm
//     flow). getDailyWorkout HARD-excludes exactly these names from future
//     composition (sessionBuilder, last-option guarded).
//
// KEY LEVEL + BLAST RADIUS (documented per founder spec): the exercise library
// (exercises.json) carries only a COARSE `equipment_type` (6 buckets: dumbbell/
// barbell/cable/machine/bodyweight/band) — there is NO fine-grained machine/
// station id, and NO same-machine "skip-substitute family" mapping to extend to.
// So the most HONEST identity available is the exercise's CANONICAL EN NAME (the
// same key DP / poolForGroup / sessionBuilder use). Remembering "Leg Extension is
// missing" therefore excludes EXACTLY that one named exercise from future
// composition — NOT the whole `machine` bucket (that would wrongly drop Leg Press,
// Chest Press, etc. too). Blast radius = one exercise name per entry. Same-name
// aliases collapse to ONE canonical key (canonicalLoggedName), mirroring the
// refusal/skipped read-side, so a movement remembered under a historical alias
// AND its current name yields one entry the (untouched) pipeline matches against.
//
// Both lists sync, each on its own (firebase.js LWW_SYNC_KEYS); neither ever edits the other.
// Cleared with the rest of the wv2 layer on a full data reset.
// Reversible: removeMissingEquipmentExercise (the
// Account list's remove action) makes the exercise available again.

import { DB } from '../../../db.js';
import { canonicalLoggedName } from '../../dp/logIdentity.js';
import { EXERCISE_METADATA } from '../../exerciseLibrary.js';
import { isEnabled } from '../../../util/featureFlags.js';

export const EQUIPMENT_MISSING_EXERCISES_KEY = 'wv2-equipment-missing-exercises';
// When and from where each entry of the list was excluded (founder 2026-12-22: eight
// exercises sat there for weeks and nothing told how they got in): {engineName: {ts, src}}.
// A key of its own because phones on an older version read the list as string[]. The list
// alone decides what is excluded; an entry without a record is one from before.
export const EXCLUSION_INFO_KEY = 'wv2-exclusion-info';

/**
 * Read the per-exercise missing-equipment list from localStorage. Collapses each
 * name to its CANONICAL identity (canonicalLoggedName) before the dedupe — an
 * alias + the current name fold to one entry the (untouched) pipeline consumer
 * matches on. Filters to non-empty strings. Safe against malformed JSON / non-
 * array / disabled storage (returns []).
 *
 * @returns {string[]} canonical EN exercise names the user marked equipment-missing
 */
export function getMissingEquipmentExercises() {
  let raw = null;
  try { raw = localStorage.getItem(EQUIPMENT_MISSING_EXERCISES_KEY); } catch { return []; }
  if (!raw) return [];
  let parsed = null;
  try { parsed = JSON.parse(raw); } catch { return []; }
  if (!Array.isArray(parsed)) return [];
  return [...new Set(parsed
    .filter(e => typeof e === 'string' && e.length > 0)
    .map(canonicalLoggedName))];
}

/**
 * The list as the plan builder needs it (it matches raw library names): every library entry
 * that is one of the excluded lifts under another name too. Excluding Wide-Grip Lat Pulldown
 * stores "Lat Pulldown", and Wide-Grip itself kept coming back (dp_exclusion_firm_v1).
 *
 * @returns {string[]}
 */
export function excludedLibraryNames() {
  const list = getMissingEquipmentExercises();
  if (list.length === 0 || !isEnabled('dp_exclusion_firm_v1')) return list;
  const listed = new Set(list);
  return [...new Set([...list, ...Object.keys(EXERCISE_METADATA).filter((n) => listed.has(canonicalLoggedName(n)))])];
}

/**
 * Persist the per-exercise missing-equipment list. Dedupes (canonicalized) +
 * filters to non-empty strings before write so storage never holds junk.
 *
 * @param {string[]} list
 */
export function setMissingEquipmentExercises(list) {
  const safe = Array.isArray(list)
    ? [...new Set(list.filter(e => typeof e === 'string' && e.length > 0).map(canonicalLoggedName))]
    : [];
  // Through DB.set (same JSON under the same key): the sync wrapper stamps the edit
  // and schedules the push, so an exclusion or an un-exclude reaches every device.
  try { DB.set(EQUIPMENT_MISSING_EXERCISES_KEY, safe); } catch { /* noop */ }
  pruneExclusionInfo();
}

/** @returns {Record<string, any>} the stored records as they are */
function _rawInfo() {
  let raw = null;
  try { raw = DB.get(EXCLUSION_INFO_KEY); } catch { return {}; }
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? /** @type {Record<string, any>} */ (raw) : {};
}

/**
 * When and from where the exercises on the list were excluded. Only entries of the list,
 * only records with a real time; an unknown source reads as null.
 *
 * @returns {Record<string, {ts: number, src: string | null}>}
 */
export function getExclusionInfo() {
  const listed = new Set(getMissingEquipmentExercises());
  /** @type {Record<string, {ts: number, src: string | null}>} */
  const out = {};
  for (const [name, r] of Object.entries(_rawInfo())) {
    const canon = canonicalLoggedName(name);
    if (!listed.has(canon) || typeof r?.ts !== 'number' || !(r.ts > 0)) continue;
    out[canon] = { ts: r.ts, src: typeof r.src === 'string' ? r.src : null };
  }
  return out;
}

/**
 * Drop the records of exercises no longer on the list. Also run after a pull (firebase.js):
 * a phone on an older version takes an exercise off the list and knows nothing of the record.
 */
export function pruneExclusionInfo() {
  const info = _rawInfo();
  const listed = new Set(getMissingEquipmentExercises());
  const kept = Object.entries(info).filter(([name]) => listed.has(canonicalLoggedName(name)));
  if (kept.length === Object.keys(info).length) return;
  try { DB.set(EXCLUSION_INFO_KEY, Object.fromEntries(kept)); } catch { /* noop */ }
}

/**
 * Remember ONE exercise as equipment-missing (in-session "Aparat lipsa" confirm).
 * Idempotent — adding an already-remembered name is a no-op. Empty / non-string
 * input silently rejected. Returns the new list.
 *
 * @param {string} exerciseName English canonical engine name
 * @param {'library' | 'equipment' | 'workout' | 'calendar'} [src] the screen it came from
 * @returns {string[]} new list post-add (canonical)
 */
export function addMissingEquipmentExercise(exerciseName, src) {
  if (typeof exerciseName !== 'string' || exerciseName.length === 0) {
    return getMissingEquipmentExercises();
  }
  const canon = canonicalLoggedName(exerciseName);
  const current = getMissingEquipmentExercises();
  if (current.includes(canon)) return current;
  const next = [...current, canon];
  setMissingEquipmentExercises(next);
  if (src) try { DB.set(EXCLUSION_INFO_KEY, { ..._rawInfo(), [canon]: { ts: Date.now(), src } }); } catch { /* noop */ }
  return next;
}

/**
 * Forget ONE exercise (the Account list's remove action — the user got the
 * equipment, so the coach may recommend it again). Preserves the other entries.
 * No-op when the entry is absent / input invalid. Returns the new list.
 *
 * @param {string} exerciseName English canonical engine name
 * @returns {string[]} new list post-remove (canonical)
 */
export function removeMissingEquipmentExercise(exerciseName) {
  if (typeof exerciseName !== 'string' || exerciseName.length === 0) {
    return getMissingEquipmentExercises();
  }
  const canon = canonicalLoggedName(exerciseName);
  const current = getMissingEquipmentExercises();
  if (!current.includes(canon)) return current;
  const next = current.filter(e => e !== canon);
  setMissingEquipmentExercises(next);
  return next;
}

/**
 * True when the given exercise is remembered as equipment-missing. Canonical-
 * aware (matches an alias against its current-name entry and vice-versa).
 *
 * @param {string} exerciseName English canonical engine name
 * @returns {boolean}
 */
export function isEquipmentMissingExercise(exerciseName) {
  if (typeof exerciseName !== 'string' || exerciseName.length === 0) return false;
  return getMissingEquipmentExercises().includes(canonicalLoggedName(exerciseName));
}
