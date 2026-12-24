// The movements the user refused or that hurt, as the planner builds them. A leaf module:
// both the plan composition and the swap list read it.
import { useOnboardingStore } from '../stores/onboardingStore';
import { buildExclusionTokens, contraindicatedGroupsFromPainCdl } from '../../engine/movementExclusion.js';
import { NO_SHOULDER_PRESS_SENTINEL, pressedOnOtherDay, pressTooHeavy } from '../../engine/dp/painLifts.js';
import { allLoggedRows } from '../../engine/dp/logIdentity.js';
import { DP } from '../../engine/dp.js';
import { roundToEquipmentWeight } from '../../config/weights.js';
import { isEnabled } from '../../util/featureFlags.js';

/** The user's refusals + pain contraindications, as the planner builds them; null when none. */
export function swapExclusions(): ReturnType<typeof buildExclusionTokens> | null {
  const refused = useOnboardingStore.getState().data?.refusedPatterns;
  const refusedPatterns = Array.isArray(refused) ? refused : [];
  const injuryGroups = contraindicatedGroupsFromPainCdl(Date.now());
  if (refusedPatterns.length === 0 && injuryGroups.length === 0) return null;
  const excluded = buildExclusionTokens(injuryGroups, refusedPatterns, {
    kneeSafeQuads: isEnabled('dp_knee_safe_quads_v1'),
    shoulderSafe: isEnabled('dp_shoulder_safe_v1'),
    beginner: useOnboardingStore.getState().data?.experience === 'incepator',
  });
  // One angled press a week with a sore shoulder: he has done this week's, or cannot do ten reps yet.
  if (isEnabled('dp_pain_safer_lift_v1') && injuryGroups.includes('umeri')
    && (pressedOnOtherDay(allLoggedRows(), Date.now()) || pressTooHeavy(DP, (ex) => roundToEquipmentWeight(1, ex)))) {
    excluded.tokens.add(NO_SHOULDER_PRESS_SENTINEL);
  }
  return excluded;
}
