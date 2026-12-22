// ── Missing equipment list storage (edges) ────────────────────────────────
// Split out of scheduleAdapter.js (barrel preserved). ZERO behavior change.

import { DB } from '../../../db.js';
import { MISSING_EQUIPMENT_KEY, VALID_EQUIPMENT_IDS } from './constants.js';

/**
 * Read missing-equipment list from localStorage, filter to known valid IDs.
 * Strips legacy single-string format from S1.5 era (exercise names pushed
 * before list-based normalization 2026-05-12) — parity mockup S1.7 demo JS
 * hydrateAparateLipsa() filter validIds.
 *
 * @returns {string[]} list of valid equipment IDs (subset of VALID_EQUIPMENT_IDS)
 */
export function getMissingEquipment() {
  let raw = null;
  try { raw = localStorage.getItem(MISSING_EQUIPMENT_KEY); } catch { return []; }
  if (!raw) return [];
  let parsed = null;
  try { parsed = JSON.parse(raw); } catch { return []; }
  if (!Array.isArray(parsed)) return [];
  return parsed.filter(e => typeof e === 'string' && VALID_EQUIPMENT_IDS.includes(e));
}

/**
 * Persist missing-equipment list. Filters to valid IDs before write so storage
 * never contains junk — defense-in-depth against caller bugs.
 *
 * @param {string[]} list
 */
export function setMissingEquipment(list) {
  const safe = Array.isArray(list)
    ? list.filter(e => typeof e === 'string' && VALID_EQUIPMENT_IDS.includes(e))
    : [];
  // Through DB.set (same JSON under the same key): the sync stamps it and sends it up.
  try { DB.set(MISSING_EQUIPMENT_KEY, safe); } catch { /* noop */ }
}

/**
 * Save what the user changed on the picker, not the whole list it was opened with: the
 * account's list may have arrived since. Nothing changed = nothing written.
 *
 * @param {Iterable<string>} opened the list the picker started from
 * @param {Iterable<string>} saved the list it was saved with
 */
export function saveMissingEquipment(opened, saved) {
  const before = new Set(opened);
  const after = new Set(saved);
  const added = [...after].filter((e) => !before.has(e));
  const removed = [...before].filter((e) => !after.has(e));
  if (added.length + removed.length === 0) return;
  setMissingEquipment([...new Set([...getMissingEquipment(), ...added])].filter((e) => !removed.includes(e)));
}

/**
 * Toggle a single equipment ID in the missing list. Returns the new list.
 * Unknown IDs (not in VALID_EQUIPMENT_IDS) are silently rejected — return
 * unchanged list.
 *
 * @param {string} equipmentId
 * @returns {string[]} new list post-toggle
 */
export function toggleMissingEquipment(equipmentId) {
  if (typeof equipmentId !== 'string' || !VALID_EQUIPMENT_IDS.includes(equipmentId)) {
    return getMissingEquipment();
  }
  const current = getMissingEquipment();
  const next = current.includes(equipmentId)
    ? current.filter(e => e !== equipmentId)
    : [...current, equipmentId];
  setMissingEquipment(next);
  return next;
}
