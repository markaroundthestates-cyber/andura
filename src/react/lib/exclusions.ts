// The movements the user refused or that hurt, as the planner builds them. A leaf module:
// both the plan composition and the swap list read it.
import { useOnboardingStore } from '../stores/onboardingStore';
import { buildExclusionTokens, contraindicatedGroupsFromPainCdl } from '../../engine/movementExclusion.js';
import { isEnabled } from '../../util/featureFlags.js';

/** The user's refusals + pain contraindications, as the planner builds them; null when none. */
export function swapExclusions(): ReturnType<typeof buildExclusionTokens> | null {
  const refused = useOnboardingStore.getState().data?.refusedPatterns;
  const refusedPatterns = Array.isArray(refused) ? refused : [];
  const injuryGroups = contraindicatedGroupsFromPainCdl(Date.now());
  if (refusedPatterns.length === 0 && injuryGroups.length === 0) return null;
  return buildExclusionTokens(injuryGroups, refusedPatterns, {
    kneeSafeQuads: isEnabled('dp_knee_safe_quads_v1'),
    shoulderSafe: isEnabled('dp_shoulder_safe_v1'),
    beginner: useOnboardingStore.getState().data?.experience === 'incepator',
  });
}
