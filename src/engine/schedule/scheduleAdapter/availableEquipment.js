// The coarse equipment types the composer may select from (getDailyWorkout → buildSession
// ctx.equipment). Shared so the plan's later renames (dp/usedVariant) read the SAME list
// (dp_used_variant_equipment_v1, 2026-12-21).

import { isEnabled } from '../../../util/featureFlags.js';
import { availableCoarseTypes } from '../../equipmentMap.js';

/**
 * #82 EQUIPMENT PROFILE (fresh-eyes M5): a user with an explicit AVAILABLE
 * equipment profile (e.g. home gym = ['dumbbell','bodyweight'] for DB+bench+pull-up)
 * filters the pool to ONLY what they have — the subtractive missing-picker can't
 * express "I only have dumbbells" cleanly. When user.equipmentProfile is a non-empty
 * list of coarse types it REPLACES the missing-picker-derived availability (bodyweight
 * is always implicitly available). Absent/empty → the missing-picker path.
 * dp_vacation_no_station_v1 — the user picked "Fara aparate" for TODAY (vacation,
 * home): floor/wall/chair only, whatever the profile or the gym says.
 * @param {any} user userState.user
 * @param {any} missingUserIds getMissingEquipment()
 * @returns {{ available: string[], noStation: boolean }}
 */
export function availableEquipmentFor(user, missingUserIds) {
  const profile = Array.isArray(user?.equipmentProfile)
    ? user.equipmentProfile.filter((t) => typeof t === 'string' && t.length > 0)
    : [];
  const noStation = user?.bodyweightOnly === true && isEnabled('dp_vacation_no_station_v1');
  const available = noStation
    ? ['bodyweight']
    : profile.length > 0
      ? [...new Set([...profile, 'bodyweight'])] // bodyweight always performable
      : availableCoarseTypes(missingUserIds);
  return { available, noStation };
}
