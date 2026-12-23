// The kg he last used on a lift, for the swap list (swap_known_kg_v1): only from his own sets.

import { DP } from '../../engine/dp.js';
import { isAssisted } from '../../engine/dp/assistedLift.js';
import { getExerciseMetadata } from '../../engine/exerciseLibrary.js';
import { isPerHandLoad } from './exerciseDisplay';
import { isEnabled } from '../../util/featureFlags.js';
import { t } from '../../i18n/index.js';

interface Row { w?: number; ts?: number; session?: number }

/** "Ultima data 52.5 kg", or null for a lift he never logged (or one without a load of its own). */
export function knownKgText(engineName: string): string | null {
  // A bodyweight row holds the part of his weight he moves, not a load he would recognise.
  if (!isEnabled('swap_known_kg_v1') || getExerciseMetadata(engineName).equipment_type === 'bodyweight') return null;
  const rows = (DP.getLogs(engineName, 12) as Row[]).filter((r) => Number(r.w) > 0);
  const last = rows[0];
  if (!last) return null;
  const loads = rows.filter((r) => r === last || (r.session !== undefined && r.session === last.session)).map((r) => Number(r.w));
  // The hardest set of that day: on an assisted lift, the one with the least help.
  const assisted = isAssisted(engineName);
  const kg = assisted ? Math.min(...loads) : Math.max(...loads);
  const load = isPerHandLoad(engineName) ? t('setLog.kgPerHand', { kg }) : `${kg} ${assisted ? t('setLog.kgHelp') : 'kg'}`;
  return t('workout.swap.pickLastKg', { load });
}
