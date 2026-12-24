// ══ GUEST LIFTS ═ dp_lift_access_v1 (2026-12-24)
// A friend in a live session gets the host's lifts. Only his refusals and pains were asked, so a man of
// 66 in his first month got the host's Nordic and Weighted Pull-up. Each lift now passes the checks of
// his own plan; one he does regularly always does. What fails becomes his best alternative.

import { getExerciseMetadata } from '../../engine/exerciseLibrary.js';
import { EXERCISE_TIER_RANK, onlyHisPick } from '../../engine/exerciseTierRank.js';
import { findRefusalPool } from '../../engine/alternativeFinder.js';
import { overLevel, skillCeiling } from '../../engine/sessionBuilder.js';
import { isRung } from '../../engine/dp/bodyweightLadder.js';
import { insteadOf, overOwnBody } from '../../engine/dp/barReady.js';
import { besideHinge } from '../../engine/dp/nordicDose.js';
import { isEnabled } from '../../util/featureFlags.js';
import { useOnboardingStore } from '../stores/onboardingStore';
import { barProfile, buildSwappedExercise, hisLifts, mayPickBar, profileTierNow, tierForExperience, zeroKgRows } from './scheduleAdapterAggregate';
import { mayOfferExercise, resolveSwapPickList, unsafeAt } from './substitution';
import type { PlannedExercise } from './engineWrappers';

/** Which lifts I may get in the host's workout (`day` = its lifts). */
export function myLiftCheck(day: readonly string[]): (name: string) => boolean {
  if (!isEnabled('dp_lift_access_v1')) return mayOfferExercise;
  const tier = profileTierNow();
  const profile = { ...barProfile(), tier, saidTier: tierForExperience(useOnboardingStore.getState().data.experience), ...hisLifts() };
  return (name) => mayOfferExercise(name) && (profile.kept?.has(name) === true || (
    !onlyHisPick(name) && (EXERCISE_TIER_RANK as Record<string, string>)[name] !== 'D'
    // The one-leg bridge and calf raise of the home ladder are tagged advanced; a failed rep is a foot down.
    && (!overLevel(name, skillCeiling(tier), profile) || (getExerciseMetadata(name)?.skill_level === 'advanced' && isRung(name)))
    && !overOwnBody(name, profile) && mayPickBar(name) && !besideHinge(name, zeroKgRows(name), day)));
}

/** My best alternative to a lift of the host's; null = none. `day` = the lifts it stands among: one that makes the day unsafe comes last. */
export function myAlternative(name: string, idx: number, taken: readonly string[], sets: number | undefined, fits: (name: string) => boolean, day?: readonly string[]): PlannedExercise | null {
  const on = isEnabled('dp_lift_access_v1');
  const named = on ? insteadOf(name).find((n) => !taken.includes(n) && fits(n)) : undefined;
  if (named) return buildSwappedExercise(named, idx, '', sets);
  const row = resolveSwapPickList(name, idx, taken, [], sets, day).rows.find((r) => fits(r.engineName));
  if (row || !on) return row?.exercise ?? null;
  // The list is short: the rest of the muscle.
  const rest = findRefusalPool(name, [...taken]).candidates.filter((c) => fits(c.name));
  const unsafe = unsafeAt(day, idx);
  const next = rest.find((c) => !unsafe(c.name)) ?? rest[0];
  return next ? buildSwappedExercise(next.name, idx, '', sets) : null;
}
