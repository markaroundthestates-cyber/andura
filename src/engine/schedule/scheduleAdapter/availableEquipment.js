// The coarse equipment types the composer may select from (getDailyWorkout → buildSession
// ctx.equipment). Shared so the plan's later renames (dp/usedVariant) read the SAME list
// (dp_used_variant_equipment_v1, 2026-12-21).

import { isEnabled } from '../../../util/featureFlags.js';
import { availableCoarseTypes } from '../../equipmentMap.js';

/** Where one of these stands there is a rack, a bench and a bar. */
const GYM_TYPES = new Set(['barbell', 'machine', 'cable']);

/**
 * #82 EQUIPMENT PROFILE (fresh-eyes M5): a user with an explicit AVAILABLE
 * equipment profile (e.g. home gym = ['dumbbell','bodyweight'] for DB+bench+pull-up)
 * filters the pool to ONLY what they have — the subtractive missing-picker can't
 * express "I only have dumbbells" cleanly. When user.equipmentProfile is a non-empty
 * list of coarse types it REPLACES the missing-picker-derived availability (bodyweight
 * is always implicitly available). Absent/empty → the missing-picker path.
 * dp_vacation_no_station_v1 — the user picked "Fara aparate" for TODAY (vacation,
 * home): floor/wall/chair only, whatever the profile or the gym says.
 * dp_no_bar_no_bar_lifts_v1 — "bodyweight" alone in the profile promises the same floor /
 * wall / chair / table day, every day. Dumbbells or bands at home do not say "bar" either
 * ("Alege doar ce ai" lists no pull-up bar), so noBar drops the lifts that hang from one;
 * a barbell, a machine or a cable is a gym and keeps them. In both, a station lift he has
 * logged stays: he does have the bar.
 * @param {any} user userState.user
 * @param {any} missingUserIds getMissingEquipment()
 * @returns {{ available: string[], noStation: boolean, noBar?: true }}
 */
export function availableEquipmentFor(user, missingUserIds) {
  const profile = Array.isArray(user?.equipmentProfile)
    ? user.equipmentProfile.filter((t) => typeof t === 'string' && t.length > 0)
    : [];
  const today = user?.bodyweightOnly === true && isEnabled('dp_vacation_no_station_v1');
  const available = today
    ? ['bodyweight']
    : profile.length > 0
      ? [...new Set([...profile, 'bodyweight'])] // bodyweight always performable
      : availableCoarseTypes(missingUserIds);
  if (today) return { available, noStation: true };
  const noBar = isEnabled('dp_no_bar_no_bar_lifts_v1')
    && profile.length > 0 && !profile.some((t) => GYM_TYPES.has(t));
  return { available, noStation: noBar && !profile.includes('dumbbell'), ...(noBar ? { noBar: true } : {}) };
}
