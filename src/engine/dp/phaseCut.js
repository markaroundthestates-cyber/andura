// dp_resolved_phase_v1 (audit 2026-12-21): "am I in a cut?" asked of the RAW phase-override
// disagreed with the rest of the app, which resolves the phase from the override, the
// target weight and the onboarding goal (resolveActivePhase). A user losing toward a lower
// target with no override got maintenance rep ranges while nutrition said cut; a user with
// a leftover CUT override climbing toward a higher target got cut wording on a bulk. When
// the caller hands the resolved phase, it decides; without it, the legacy reading stays.
import { isEnabled } from '../../util/featureFlags.js';
import { TARGET_DATE } from '../../constants.js';

/** @param {string|null|undefined} energyPhase @returns {boolean} */
function resolvedOn(energyPhase) {
  return typeof energyPhase === 'string' && isEnabled('dp_resolved_phase_v1');
}

/**
 * The cut test behind the phase-aware rep range (legacy: an AUTO override counted as a
 * cut until TARGET_DATE).
 * @param {string} phaseOverride @param {number} ms @param {string|null|undefined} [energyPhase]
 */
export function inCutPhase(phaseOverride, ms, energyPhase) {
  if (resolvedOn(energyPhase)) return energyPhase === 'CUT';
  return phaseOverride === 'CUT' || (phaseOverride === 'AUTO' && ms < TARGET_DATE.getTime());
}

/**
 * An explicit cut (legacy: only a CUT override, never AUTO).
 * @param {unknown} phaseOverride @param {string|null|undefined} [energyPhase]
 */
export function explicitCut(phaseOverride, energyPhase) {
  return resolvedOn(energyPhase) ? energyPhase === 'CUT' : phaseOverride === 'CUT';
}
