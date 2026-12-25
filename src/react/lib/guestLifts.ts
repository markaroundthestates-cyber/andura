// ══ GUEST LIFTS ═ dp_lift_access_v1 (2026-12-24)
// A friend in a live session gets the host's lifts. Only his refusals and pains were asked, so a man of
// 66 in his first month got the host's Nordic and Weighted Pull-up. Each lift now passes the checks of
// his own plan; one he does regularly always does. What fails becomes his best alternative.

import { getExerciseMetadata } from '../../engine/exerciseLibrary.js';
import { EXERCISE_TIER_RANK, onlyHisPick } from '../../engine/exerciseTierRank.js';
import { findRefusalPool } from '../../engine/alternativeFinder.js';
import { needsNoStation, overLevel, skillCeiling } from '../../engine/sessionBuilder.js';
import { floorLiftsFor, isRung, onLadders, ownRepsOf, slidesOwnReps } from '../../engine/dp/bodyweightLadder.js';
import { insteadOf, overOwnBody } from '../../engine/dp/barReady.js';
import { besideHinge } from '../../engine/dp/nordicDose.js';
import { isUnsupportedRow } from '../../engine/movementExclusion.js';
import { now as clockNow } from '../../engine/clock.js';
import { isEnabled } from '../../util/featureFlags.js';
import { useOnboardingStore } from '../stores/onboardingStore';
import { barProfile, buildSwappedExercise, hisLifts, mayPickBar, profileTierNow, tierForExperience, zeroKgRows } from './scheduleAdapterAggregate';
import { mayOfferExercise, movementKeyOf, resolveSwapPickList, unsafeAt } from './substitution';
import type { PlannedExercise } from './engineWrappers';

/** Which lifts I may get in the host's workout (`day` = its lifts). */
export function myLiftCheck(day: readonly string[]): (name: string) => boolean {
  if (!isEnabled('dp_lift_access_v1')) return mayOfferExercise;
  const tier = profileTierNow();
  const profile = { ...barProfile(), tier, saidTier: tierForExperience(useOnboardingStore.getState().data.experience), ...hisLifts() };
  const check = (name: string): boolean => mayOfferExercise(name) && (profile.kept?.has(name) === true || (
    !onlyHisPick(name) && (EXERCISE_TIER_RANK as Record<string, string>)[name] !== 'D'
    // The one-leg bridge and calf raise of the home ladder are tagged advanced; a failed rep is a foot down.
    && (!overLevel(name, skillCeiling(tier), profile) || (getExerciseMetadata(name)?.skill_level === 'advanced' && isRung(name)))
    && !overOwnBody(name, profile) && mayPickBar(name) && !besideHinge(name, zeroKgRows(name), day)));
  // The same lifts are asked about for every slot, and each answer may read his whole log.
  const known = new Map<string, boolean>();
  return (name) => {
    const may = known.get(name) ?? check(name);
    known.set(name, may);
    return may;
  };
}

/** Reps a replacement asks of a body-weight lift; who does fewer of it gets an easier version. */
const WHOLE_SET = 12;

const typeOf = (name: string): string | undefined => getExerciseMetadata(name)?.equipment_type;

/**
 * What the host's day shows of his room: with no machine and no cable in it, only his own equipment and the floor.
 * A pull-up bar or a bench for his own body is there when he trains with a bar or on another one of these.
 */
function roomOf(hostLifts: readonly string[]): { gym: boolean; has: (name: string) => boolean } {
  const seen = new Set(hostLifts.map(typeOf));
  const gym = seen.has('machine') || seen.has('cable');
  const station = seen.has('barbell') || hostLifts.some((n) => typeOf(n) === 'bodyweight' && !needsNoStation(n));
  return { gym, has: (name) => gym || (typeOf(name) === 'bodyweight' ? station || needsNoStation(name) : seen.has(typeOf(name))) };
}

/**
 * My best alternative to a lift of the host's; null = none. `day` = the lifts it stands among, `hostLifts` = the
 * host's own. What comes last, the worst at the end: the movement of another lift, a lift that is not in the
 * host's room, a second row with nothing under the chest, one that makes the day unsafe.
 */
export function myAlternative(name: string, idx: number, taken: readonly string[], sets: number | undefined, fits: (name: string) => boolean, day: readonly string[], hostLifts: readonly string[]): PlannedExercise | null {
  const rows = resolveSwapPickList(name, idx, taken, [], sets, day).rows;
  if (!isEnabled('dp_lift_access_v1')) return rows.find((r) => fits(r.engineName))?.exercise ?? null;
  // The lifts I will do beside it: not the one it replaces, nor the host's that I may not do.
  const beside = taken.filter((n) => n !== name && n !== day[idx] && fits(n));
  const moves = new Set(beside.map(movementKeyOf));
  const rowed = beside.some(isUnsupportedRow);
  const room = roomOf(hostLifts);
  const unsafe = unsafeAt(day, idx);
  const penalty = (n: string): number => (unsafe(n) ? 8 : 0) + (rowed && isUnsupportedRow(n) ? 4 : 0)
    + (room.has(n) ? 0 : 2) + (moves.has(movementKeyOf(n)) ? 1 : 0);
  // The list is short: the rest of the muscle comes after it, and in a home what needs nothing more than is there.
  const all = [...insteadOf(name), ...rows.map((r) => r.engineName), ...findRefusalPool(name, [...taken]).candidates.map((c) => c.name),
    ...(room.gym ? [] : floorLiftsFor(name))];
  const best = [...new Set(all)].filter((n) => !taken.includes(n)).map((n) => ({ n, cost: penalty(n) }))
    .sort((a, b) => a.cost - b.cost).find((c) => fits(c.n));
  if (!best) return null;
  // A push-up and the like I cannot do for a whole set: the version I can, with its reps, as in my own plan.
  // The slider curl has its own few reps, and its easier version is no hamstring lift.
  const me = { who: barProfile(), rowsOf: zeroKgRows };
  const own = slidesOwnReps(best.n) ? null : ownRepsOf(best.n, me);
  const mine = own && own.reps < WHOLE_SET ? onLadders([{ name: best.n, sets: sets ?? 3 }],
    { ...me, now: clockNow(), allowed: (n) => fits(n) && !taken.includes(n) && penalty(n) <= best.cost })[0] : undefined;
  return buildSwappedExercise(mine?.name ?? best.n, idx, '', sets, mine?.ownReps);
}
