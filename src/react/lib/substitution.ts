// ══ SUBSTITUTION — WP-5 moat: equipment-busy / missing / refused → NAMED swap ═
// The key to the moat (P3-MOAT-DESIGN.md §5.3): a blocked or refused exercise
// must produce a VISIBLE, NAMED alternative — never a silent drop or a navigate-
// away. This module is the single seam the UI (Workout in-session swap +
// EquipmentSwap preview recompose) calls to resolve an alternative and shape it
// into a ready-to-render PlannedExercise.
//
// Two resolution paths (mirrors the engine alternativeFinder contract):
//   - EQUIPMENT path (busy / missing): getFallbackCascade(name, availableTypes)
//     — ordered fallback_cascade, degrading to ranking; honest {noAlt} when zero.
//   - PREFERENCE path ("nu vreau"): findRefusalPool(name, triedNames) — ignores
//     equipment (taste decision) AND bypasses tier-1 strict, returning the FULL
//     broad-library same-muscle ranking minus the per-exIdx tried-set so the UI
//     cycles through every candidate ONCE before showing "ai incercat tot"
//     (Daniel smoke 2026-05-28 #2 + #6 + #3.2 — exhaustive cycle, no ping-pong).
//
// Names are resolved through toExerciseDisplay (Romanian-first). The swapped
// PlannedExercise re-uses the SAME DP / cold-start prescription path as the
// initial plan so the alternative arrives with real targetKg/targetReps/rest.
//
// Cross-refs:
//   - src/engine/alternativeFinder.js (findRefusalPool + getFallbackCascade)
//   - src/engine/equipmentMap.js (availableCoarseTypes — coarse SoT)
//   - 📥_inbox/wiring-audit-2026-05-26/P3-MOAT-DESIGN.md §5

import {
  buildSwapPickList,
  findRefusalPool,
  getFallbackCascade,
} from '../../engine/alternativeFinder.js';
import { EXERCISE_METADATA, getExerciseMetadata } from '../../engine/exerciseLibrary.js';
import { movementKey, needsNoStation } from '../../engine/sessionBuilder.js';
import { floorLiftsFor, isRung, otherRungs } from '../../engine/dp/bodyweightLadder.js';
import { usedVariantEquipmentGate } from '../../engine/dp/usedVariant.js';
import { breaksDay, daysThisWeek, hingesHad } from '../../engine/schedule/sessionSafety.js';
import { isHeavyHinge } from '../../engine/dp/backLoad.js';
import { useWorkoutStore } from '../stores/workoutStore';
import {
  availableCoarseTypes,
  COARSE_EQUIPMENT_TYPES,
} from '../../engine/equipmentMap.js';
import {
  getMissingEquipment,
  getMissingEquipmentExercises,
  isEquipmentMissingExercise,
} from '../../engine/schedule/scheduleAdapter.js';
import {
  isExcludedMovement,
  LUMBAR_REFUSED_SENTINEL,
} from '../../engine/movementExclusion.js';
import { isHeldForPain, painHeldNames } from '../../engine/dp/painMemory.js';
import { allLoggedRows, canonicalLoggedName } from '../../engine/dp/logIdentity.js';
import { hasSorePart, kinderThan } from '../../engine/dp/painLifts.js';
import { isEnabled } from '../../util/featureFlags.js';
import { getCurrentLocale, t } from '../../i18n/index.js';
import { toExerciseDisplay } from './exerciseDisplay';
import { bentOver, OWN_BODY, wallVersion } from '../../engine/dp/barReady.js';
import { bringInGate, buildSwappedExercise, hardLiftsDone, mayPickBar, profileTierNow, tierForExperience } from './scheduleAdapterAggregate';
import { swapExclusions } from './exclusions';
import { plannedSets } from './timeCut';
import { useOnboardingStore } from '../stores/onboardingStore';
import { availableEquipmentFor } from '../../engine/schedule/scheduleAdapter/availableEquipment.js';
import type { PlannedExercise } from './engineWrappers';

/** The composer's equipment gate for a home without a bar (dp_no_bar_no_bar_lifts_v1); null = a gym. */
function homeGate(): ((name: string) => boolean) | null {
  const equipmentProfile = useOnboardingStore.getState().data.equipmentProfile ?? [];
  return availableEquipmentFor({ equipmentProfile }, []).noBar ? usedVariantEquipmentGate({ equipmentProfile }) : null;
}

/**
 * What a list may offer: only lifts his own profile has the equipment for, at a home with a bar too; null = no
 * profile. Only where a list is built: canDoExercise also judges the lifts he has and those of a host in another gym.
 * With a bar at home, a guest also has what the host's day shows, and in a gym everything.
 */
export function ownGear(): ((name: string) => boolean) | null {
  const equipmentProfile = useOnboardingStore.getState().data.equipmentProfile ?? [];
  const noBar = homeGate();
  if (noBar || equipmentProfile.length === 0 || !isEnabled('dp_no_bar_no_bar_lifts_v1')) return noBar;
  const room = (useWorkoutStore.getState().sessionPlanOptions?.livePlan?.exercises ?? []).map((e) => getExerciseMetadata(e.engineName)?.equipment_type ?? '');
  return room.includes('machine') || room.includes('cable') ? null : usedVariantEquipmentGate({ equipmentProfile: [...equipmentProfile, ...room] });
}

/** Nothing to load: today's "Fara aparate", or a profile of only his own body. */
export function nothingToLoad(): boolean {
  return availableEquipmentFor({
    equipmentProfile: useOnboardingStore.getState().data.equipmentProfile ?? [],
    bodyweightOnly: useWorkoutStore.getState().sessionBodyweightOnly,
  }, []).noStation;
}

/**
 * The lifts a beginner is not offered yet: skill_level above beginner, pull-ups and dips. Left out: the ones he has
 * done, and the one-leg bridge and calf raise of the home ladder (tagged advanced; a failed rep is a
 * foot back on the floor). Empty for everybody else, also for somebody who said he is past the first months
 * and whose lifts are still light: their lists hold every level.
 * With a sore back or a refused hinge, the rows bent over too, in the place of any other lift (`from`).
 */
function aboveHisLevel(from = ''): Set<string> {
  if (!isEnabled('dp_beginner_level_v1') || tierForExperience(useOnboardingStore.getState().data.experience) !== 'T0'
    || profileTierNow() !== 'T0') return new Set();
  const his = new Set(hardLiftsDone());
  const noHinge = !bentOver(from) && swapExclusions()?.tokens.has('deadlift') === true;
  const over = (n: string, level = 'beginner'): boolean => n in OWN_BODY || (level !== 'beginner' && !(level === 'advanced' && isRung(n)));
  return new Set(Object.entries(EXERCISE_METADATA)
    .filter(([n, m]) => (over(n, m.skill_level) && !his.has(n)) || (noHinge && bentOver(n))).map(([n]) => n));
}

/** A lift the app may put in or recommend by itself: he is ready for it (dp_lift_access_v1). */
export const mayPutIn = (name: string): boolean => !isEnabled('dp_lift_access_v1') || mayPickBar(name);

/**
 * The lifts that would make the day unsafe in the place of slot `at` (dp_session_back_load_v1): the third
 * heavy lift for the back, a heavy one out of order, the bar bench after the shoulders or the triceps, a
 * hinge too many this week. They stay on the list, last: only he may choose them.
 */
export function unsafeAt(session: readonly string[] | undefined, at: number): (name: string) => boolean {
  if (!session || !isEnabled('dp_session_back_load_v1')) return () => false;
  const hingesRest = (): boolean => {
    const has = usedVariantEquipmentGate({ equipmentProfile: useOnboardingStore.getState().data.equipmentProfile ?? [] });
    return hingesHad(daysThisWeek(allLoggedRows() ?? [], new Date(), isHeavyHinge),
      { allowed: (n) => has(n) && mayOfferExercise(n), regular: new Map() });
  };
  return (name) => breaksDay(session, at, name, isHeavyHinge(name) && hingesRest());
}

export interface SwapResolution {
  /** The swapped-in alternative, ready to render. null when no alternative. */
  exercise: PlannedExercise | null;
  /** True when an alternative was found and exercise is non-null. */
  swapped: boolean;
  /** Romanian display name of the alternative (empty when none). */
  alternativeName: string;
  /** Romanian display name of the original (what was replaced). */
  originalName: string;
  /** Honest "no good alternative" flag — anti-paternalism, UI offers skip. */
  noAlt: boolean;
  /**
   * Daniel smoke 2026-05-28 (#2 + #6) — "Nu vreau" exhaustive cycle. True when
   * the user has tried every same-muscle alternative we can offer this session
   * (refusal path only — equipment paths never set this). UI surfaces "ai
   * incercat tot ce pot oferi pentru [muscleGroup]" + offers skip / change
   * group. Mutually exclusive with `swapped:true` (you can't be exhausted AND
   * have a new candidate at the same time).
   */
  poolExhausted?: boolean;
  /**
   * Daniel smoke 2026-05-28 (#2 + #6) — RO display muscle group label used in
   * the pool-exhausted copy ("ai incercat tot pentru BICEPS"). Set only on the
   * refusal path; absent for equipment paths. Falls to '' when no metadata.
   */
  muscleGroup?: string;
  /**
   * Daniel smoke 2026-05-28 (#2 + #6) — English canonical engine name of the
   * alternative (the caller appends this to the per-exIdx refusal-tried set so
   * the NEXT "Nu vreau" tap skips it). Refusal path only. Empty when noAlt /
   * poolExhausted.
   */
  alternativeEngineName?: string;
}

/**
 * Coarse equipment types currently available to the user, minus the coarse
 * type(s) of ONE temporarily-busy exercise. Used by the in-session "Aparat
 * ocupat" swap: the machine the user is on is unavailable right now, so the
 * alternative must avoid that coarse type. Permanent missing-equipment is also
 * subtracted (the user never has it). bodyweight is always retained.
 *
 * @param busyEngineName English canonical name of the exercise whose equipment
 *   is busy (its coarse type is removed from the available set)
 * @returns coarse equipment_type values available for the substitution search
 */
export function availableTypesExcludingBusy(busyEngineName: string): string[] {
  const base = availableCoarseTypes(getMissingEquipment());
  const busyType = getExerciseMetadata(busyEngineName)?.equipment_type;
  if (typeof busyType !== 'string' || busyType === 'bodyweight') {
    // No meaningful coarse type to exclude (unknown / bodyweight is never busy).
    return base;
  }
  return base.filter((t) => t !== busyType);
}

/**
 * Resolve the EQUIPMENT substitution for an in-session "Aparat ocupat" (the
 * current machine is busy). Traverses the ordered fallback_cascade for an
 * alternative performable without the busy machine's coarse type; degrades to
 * ranking; honest noAlt when nothing fits.
 *
 * BUG 5 — `excludeNames` are the still-PENDING (not-yet-completed) exercises in
 * the session: a swap result that duplicates one of them (same name OR same
 * movement) is rejected in favor of the next candidate, so the cascade can never
 * hand back a movement that already lives later in the plan. Optional with a safe
 * default ([]) so existing callers keep working unchanged.
 *
 * @param engineName English canonical name of the current exercise
 * @param exIdx position in the session (for the swapped exercise id slug)
 * @param excludeNames English canonical names already present / pending elsewhere
 */
export function resolveBusySwap(
  engineName: string,
  exIdx: number,
  excludeNames: readonly string[] = [],
  prescribedSets?: number,
): SwapResolution {
  const available = availableTypesExcludingBusy(engineName);
  return resolveCascade(engineName, available, exIdx, 'Aparat ocupat', excludeNames, prescribedSets);
}

/**
 * Resolve the EQUIPMENT substitution when the missing-equipment set blocks the
 * current exercise (permanent home-gym constraint surfaced mid-session). Uses
 * the user's full available coarse set (missing already subtracted).
 *
 * @param engineName English canonical name of the current exercise
 * @param exIdx position in the session
 */
export function resolveMissingSwap(
  engineName: string,
  exIdx: number,
  excludeNames: readonly string[] = [],
  prescribedSets?: number,
): SwapResolution {
  const available = availableCoarseTypes(getMissingEquipment());
  return resolveCascade(engineName, available, exIdx, 'Aparat lipsa', excludeNames, prescribedSets);
}

// Daniel smoke 2026-05-28 (#3.3 etc) — RO display labels for engine muscle
// targets so the "ai incercat tot pentru [muscleGroup]" copy reads naturally.
// Keys MUST match the actual EXERCISE_METADATA muscle_target_primary values;
// misses fall to the raw key as a defensive last-line baseline. NO_DIACRITICS.
//
// Recon Section C fix (2026-06-05): the prior map carried DEAD keys that no
// CORE_AUTO entry ever uses (`picioare-fesieri`, `picioare-gambe`, `fesieri`,
// `abdomen`, `oblici`, `trapezi`, `cardio`, `corp-intreg`), while the REAL keys
// (`fese`, `core`, `gambe`) were missing or mis-spelled — so a refusal on a
// glute/core/calf movement fell through to the raw key ("fese"/"core") in the
// exhausted-pool copy. Realigned to the 11 muscle groups actually present in the
// active set (verified against exercises.json CORE_AUTO).
const MUSCLE_GROUP_RO: Readonly<Record<string, string>> = {
  piept: 'piept',
  spate: 'spate',
  umeri: 'umeri',
  biceps: 'biceps',
  triceps: 'triceps',
  antebrate: 'antebrate',
  'picioare-quads': 'cvadriceps',
  'picioare-hamstrings': 'hamstring',
  gambe: 'gambe',
  fese: 'fesieri',
  core: 'abdomen',
};

function muscleGroupLabel(key: string): string {
  if (getCurrentLocale() !== 'ro') {
    const i18nKey = `coachEngine.muscleGroupsBare.${key}`;
    const label = t(i18nKey);
    if (label !== i18nKey) return label.toLowerCase();
  }
  return MUSCLE_GROUP_RO[key] ?? key.replace(/-/g, ' ');
}

/**
 * Resolve the PREFERENCE substitution for "Nu vreau" — the user does not want
 * this exercise (taste, not a hard blocker), so equipment is IGNORED. Daniel
 * smoke 2026-05-28 (#2 + #6 + #3.2) — returns an EXHAUSTIVE same-muscle pool
 * cycled one-at-a-time across the session: the caller passes the per-exIdx
 * `triedNames` (from workoutStore.refusalTriedByEx[exIdx]) and we return the
 * first not-yet-tried candidate from the broad 657-library same-muscle ranking.
 *
 * When the pool runs out, returns `poolExhausted:true` + `muscleGroup` (RO
 * label) so the UI can show "ai incercat tot ce pot oferi pentru [muscleGroup]"
 * + offer skip / change group (anti-paternalism — we never force inferior).
 *
 * Tier-1 strict rule is NOT enforced here (unlike equipment paths): "Nu vreau"
 * is a taste decision, not equipment failure, so e.g. Cheat Curl Barbell (tier
 * 1) honestly opens onto every biceps variant — Daniel #3.2 (no alternatives
 * surfaced on Flexii cu avant cu bara was caused by the strict rule kicking in
 * when only 2 curated alts existed; the broad pool here bypasses it entirely
 * because refusal != "you can't perform this", it's "you don't want this").
 *
 * @param engineName English canonical name of the current exercise
 * @param exIdx position in the session (for the swapped exercise id slug)
 * @param triedNames English canonical names already refused this session (the
 *   original + every prior swap); caller tracks via workoutStore. Defaults to
 *   [] (cold first refusal) so callers / tests that don't track yet still work.
 */
export function resolveRefusalSwap(
  engineName: string,
  exIdx: number,
  triedNames: readonly string[] = [],
  prescribedSets?: number,
): SwapResolution {
  const originalName = toExerciseDisplay(engineName).name;
  const { candidates, muscleGroup } = findRefusalPool(
    engineName,
    triedNames as string[],
  ) as { candidates: Array<{ name: string }>; muscleGroup: string };

  // Honest noAlt — original has no metadata or muscle target is unknown
  // (cannot build a same-muscle pool). Distinct from poolExhausted (we COULD
  // never have offered anything).
  if (muscleGroup === 'unknown') {
    return {
      exercise: null,
      swapped: false,
      alternativeName: '',
      originalName,
      noAlt: true,
    };
  }

  // Pool exhausted — every same-muscle alternative tried this session.
  if (candidates.length === 0) {
    return {
      exercise: null,
      swapped: false,
      alternativeName: '',
      originalName,
      noAlt: false,
      poolExhausted: true,
      muscleGroup: muscleGroupLabel(muscleGroup),
    };
  }

  const altName = candidates[0]!.name;
  return {
    exercise: buildSwappedExercise(altName, exIdx, 'Schimbat la cerere', prescribedSets),
    swapped: true,
    alternativeName: toExerciseDisplay(altName).name,
    alternativeEngineName: altName,
    originalName,
    noAlt: false,
    muscleGroup: muscleGroupLabel(muscleGroup),
  };
}

// ══ SWAP PICK-LIST — founder redesign 2026-06-05 (manual short list) ════════
export interface SwapPickRow {
  /** Ready-to-render alternative (real DP/cold-start prescription). */
  exercise: PlannedExercise;
  /** English canonical engine name (for the tried-set + dedup). */
  engineName: string;
  /** RO display name (sheet row label). */
  displayName: string;
  /** True for ROW 1 — the pre-selected smart default. */
  prePick: boolean;
  /** True when this is the single universal-fallback bodyweight row. */
  isBodyweight: boolean;
  /** True when it would make the day unsafe here (unsafeAt): last on the list, never pre-picked. */
  unsafe?: true;
}

export interface SwapPickList {
  /** Ranked 4-5 rows (row 0 = prePick). Empty when no same-muscle option. */
  rows: SwapPickRow[];
  /** RO display name of the original being replaced. */
  originalName: string;
  /** RO muscle-group label (header copy). '' when unknown. */
  muscleGroup: string;
}

export { swapExclusions };

/**
 * Build the manual swap PICK-LIST for the current exercise (founder redesign).
 * Wraps the engine buildSwapPickList ranking into renderable PlannedExercise
 * rows. The UI renders these as a short sheet and lets the user pick any row;
 * row 0 (`prePick:true`) is the default. Equipment is IGNORED here — the
 * pick-list is the user's deliberate choice (busy / "want something else"), the
 * same taste-decision semantics as the old refusal path. Honest empty `rows`
 * when the muscle has no same-muscle active alternative (UI falls to skip).
 *
 * @param engineName English canonical name of the exercise to replace
 * @param exIdx position in the session (for each row's swapped id slug)
 * @param excludeNames English canonical names already in today's session (any
 *   slot) — never offered (no duplicate-in-session, ever)
 * @param triedNames English canonical names already tried/busy at THIS slot —
 *   drives diversify-modality + excluded from the list (never re-offered)
 * @param session the day's lifts in order (English names), this slot included: what would make that day
 *   unsafe goes last. Omitted → not checked
 */
export function resolveSwapPickList(
  engineName: string,
  exIdx: number,
  excludeNames: readonly string[] = [],
  triedNames: readonly string[] = [],
  prescribedSets?: number,
  session?: readonly string[],
): SwapPickList {
  const hard = aboveHisLevel(engineName);
  const unsafe = unsafeAt(session, exIdx);
  if (hard.size === 0) return swapPickList(engineName, exIdx, excludeNames, triedNames, unsafe, prescribedSets);
  const list = swapPickList(engineName, exIdx, excludeNames, triedNames, unsafe, prescribedSets, hard);
  if (list.rows.length > 0) return list;
  // Nothing else for the muscle: a harder lift, in its easier version when it has one.
  const last = swapPickList(engineName, exIdx, excludeNames, triedNames, unsafe, prescribedSets);
  return { ...last, rows: last.rows.map((r, i) => {
    const easier = hard.has(r.engineName)
      ? otherRungs(r.engineName).find((n) => !hard.has(n) && mayOfferExercise(n) && ![engineName, ...excludeNames, ...triedNames].includes(n))
      : undefined;
    return easier === undefined ? r : {
      ...r,
      exercise: buildSwappedExercise(easier, exIdx, 'Schimbat la cerere', prescribedSets),
      engineName: easier,
      displayName: toExerciseDisplay(easier).name,
      prePick: i === 0 && mayPutIn(easier),
      isBodyweight: true,
    };
  }) };
}

function swapPickList(
  engineName: string,
  exIdx: number,
  excludeNames: readonly string[],
  triedNames: readonly string[],
  unsafe: (name: string) => boolean,
  prescribedSets?: number,
  hard: ReadonlySet<string> = new Set(),
): SwapPickList {
  const originalName = toExerciseDisplay(engineName).name;
  const firm = isEnabled('dp_exclusion_firm_v1');
  const { items, muscleGroup } = buildSwapPickList(
    engineName,
    [...excludeNames, ...hard, ...(firm ? barredSiblings(engineName) : [])],
    triedNames as string[],
  ) as {
    items: Array<{ name: string; prePick: boolean; isBodyweight: boolean }>;
    muscleGroup: string;
  };

  // The empty sheet still names the group ("Nu am alt exercitiu pentru biceps").
  const none = { rows: [], originalName, muscleGroup: firm && muscleGroup !== 'unknown' ? muscleGroupLabel(muscleGroup) : '' };
  if (muscleGroup === 'unknown') return none;

  // §C6 audit fix — subtract the per-exercise equipment-missing set (the SPECIFIC
  // names the user marked "Aparat lipsa", canonical-aware via
  // isEquipmentMissingExercise) so the swap never re-offers an exercise the
  // composition pipeline (getDailyWorkout under dp_equipment_memory_v1) hard-
  // excludes. Nothing left = an empty list: the user skips the exercise.
  const offerable = items.filter((it) => !isEquipmentMissingExercise(it.name));
  const usableAny = offerable.length > 0 || firm ? offerable : items;
  // The planner's hard exclusion (getDailyWorkout #81) applies to the swap too: a
  // refused pattern (onboarding refusedPatterns) or a pain-contraindicated movement is
  // never offered (founder 2026-10-23 — his friend refuses squat / deadlift / hip
  // thrust for his back; "Nu vreau" on Leg Press offered a squat). No last-option
  // fallback: the refusal is explicit, an empty list falls to skip.
  const excl = swapExclusions();
  const usable = excl
    ? usableAny.filter((it) => !isExcludedMovement(it.name, movementKey(it.name, getExerciseMetadata(it.name)).split('::')[1] ?? '', excl))
    : usableAny;
  // A no-gym day (TimeBudget "Fara aparate"): only what needs nothing is offered.
  const here = useWorkoutStore.getState().sessionBodyweightOnly && isEnabled('dp_vacation_no_station_v1')
    ? usable.filter((it) => needsNoStation(it.name))
    : usable;
  // dp_bar_ready_v1 — a bar he cannot lift yet, or a lift the plan would not give him, is his own pick
  // only: last, never pre-picked. So is what would make the day unsafe.
  const mayBringIn = bringInGate();
  const ready = here.filter((it) => mayBringIn(it.name) && !unsafe(it.name));
  const best = ready.find((it) => it.prePick) ?? ready.find((it) => !it.isBodyweight) ?? ready[0];
  // dp_pain_safer_lift_v1 — for a sore part the plan's own first pick: pushdowns, not another extension.
  const kinder = best && kinderThan(best.name, ready.map((it) => it.name), excl?.tokens);
  const first = kinder ? ready.find((it) => it.name === kinder) : best;
  const fits = !first || (ready.length === here.length && !kinder) ? here
    : [first, ...ready.filter((it) => it !== first), ...here.filter((it) => !ready.includes(it))].map((it, i) => ({ ...it, prePick: i === 0 }));
  // dp_bodyweight_ladder_v1 — nothing to load, or nothing else left for the muscle at his home: the easier
  // and harder versions of the lift come first. With weights at home that are all too much for him today, the
  // ones that need none too: told of a sore back in the middle of a workout, his shoulders ended at 0 sets.
  // On a no-gym day not the ones that need a bar to hang under.
  const noneFits = ownGear() !== null && !fits.some((it) => mayPutIn(it.name));
  const versions = isEnabled('dp_bodyweight_ladder_v1') && (nothingToLoad() || noneFits)
    ? [...new Set([...otherRungs(engineName), ...(noneFits ? floorLiftsFor(engineName).filter((n) => !nothingToLoad() || needsNoStation(n)) : [])])].filter((n) => n !== engineName && !excludeNames.includes(n) && !triedNames.includes(n) && mayOfferExercise(n)).slice(0, 2)
    : [];
  const version = (name: string) => ({ name, prePick: false, isBodyweight: true });
  const listed = versions.length === 0 ? fits : [
    ...versions.filter(mayPutIn).map(version),
    ...fits.filter((it) => !versions.includes(it.name)),
    ...versions.filter((n) => !mayPutIn(n)).map(version),
  ].map((it, i) => ({ ...it, prePick: i === 0 }));
  if (listed.length === 0) return none;

  const rows: SwapPickRow[] = listed.map((it) => ({
    exercise: buildSwappedExercise(it.name, exIdx, 'Schimbat la cerere', prescribedSets),
    engineName: it.name,
    displayName: toExerciseDisplay(it.name).name,
    prePick: it.prePick && mayPutIn(it.name),
    isBodyweight: it.isBodyweight,
    ...(unsafe(it.name) ? { prePick: false, unsafe: true as const } : {}),
  }));

  return { rows, originalName, muscleGroup: muscleGroupLabel(muscleGroup) };
}

/**
 * What "Aparat lipsa" puts in without showing a list: the best row on other equipment, else on the same; never a
 * lift he is not ready for. `list` builds the rows without the names it is given: it keeps five, and with the ones
 * on the missing equipment out, what is left may be only a pull-up he never did.
 */
export function missingPick(engineName: string, list: (gone: readonly string[]) => readonly SwapPickRow[]): SwapPickRow | undefined {
  const type = getExerciseMetadata(engineName)?.equipment_type;
  const same = Object.keys(EXERCISE_METADATA).filter((n) => EXERCISE_METADATA[n]?.equipment_type === type);
  const rows = list([]);
  const other = rows.filter((r) => !same.includes(r.engineName));
  const pick = other.find((r) => r.prePick) ?? other[0];
  if (pick && mayPutIn(pick.engineName)) return pick;
  const next = pick ? list(same) : [];
  return [...next, ...rows].find((r) => mayPutIn(r.engineName));
}

/**
 * `names` with every library name of the same lifts (swap_alias_known_v1): a pulldown already in
 * the workout is not offered again as "Wide-Grip Lat Pulldown", nor a machine his gym has once.
 */
export function withAliases(names: readonly string[]): string[] {
  if (names.length === 0 || !isEnabled('swap_alias_known_v1')) return [...names];
  const lifts = new Set(names.map((n) => canonicalLoggedName(n)));
  return [...new Set([...names, ...Object.keys(EXERCISE_METADATA).filter((n) => lifts.has(canonicalLoggedName(n)))])];
}

/**
 * The rows only the user can choose: library exercises the coach never proposes (status
 * MANUAL) with the same movement as `engineName`. Kept out of resolveSwapPickList because
 * the automatic replacements read that list too.
 */
export function manualSwapRows(
  engineName: string,
  exIdx: number,
  excludeNames: readonly string[] = [],
  prescribedSets?: number,
): SwapPickRow[] {
  if (useWorkoutStore.getState().sessionBodyweightOnly) return [];
  const key = movementKeyOf(engineName);
  const gear = ownGear();
  return Object.entries(EXERCISE_METADATA)
    .filter(([name, m]) => m.status === 'MANUAL' && name !== engineName && !excludeNames.includes(name)
      && movementKeyOf(name) === key && mayOfferExercise(name) && gear?.(name) !== false)
    .map(([name]) => ({
      exercise: buildSwappedExercise(name, exIdx, 'Schimbat la cerere', prescribedSets),
      engineName: name,
      displayName: toExerciseDisplay(name).name,
      prePick: false,
      isBodyweight: false,
    }));
}

/**
 * Movement key for an engine name (BUG 5) — single source of truth in
 * sessionBuilder so the swap layer dedups movements the SAME way the session
 * builder does. Unknown metadata falls back to a name-unique key.
 */
export function movementKeyOf(engineName: string): string {
  return movementKey(engineName, getExerciseMetadata(engineName) ?? {});
}

/**
 * Shared cascade resolver: run getFallbackCascade and shape the result into a
 * SwapResolution. muscle_group_compose (a 1-2 exercise cascade step) is handled
 * by surfacing the FIRST exercise of the bundle as the swap (the simplest UX
 * that keeps one row = one exercise); the 2-for-1 detail is deferred (flagged in
 * the WP-5 report). noAlt → honest skip.
 *
 * BUG 5 — `excludeNames` are the still-pending (not-yet-completed) session
 * exercises. The cascade pick is REJECTED when it duplicates one of them by name
 * OR by movement (so a busy-swap of a chest fly can't hand back another chest
 * fly that is already planned later). On collision we fall forward to the broad
 * ranked same-muscle pool (findRefusalPool) and take the first candidate that is
 * both performable with availableTypes and movement-distinct from the excludes.
 */
function resolveCascade(
  engineName: string,
  availableTypes: string[],
  exIdx: number,
  reason: string,
  excludeNames: readonly string[] = [],
  prescribedSets?: number,
): SwapResolution {
  const originalName = toExerciseDisplay(engineName).name;
  const res = getFallbackCascade(engineName, availableTypes) as {
    exercise?: string;
    exercises?: string[];
    isAlternative: boolean;
    noAlt?: boolean;
  };
  // Original still performable (caller asked but equipment fits) → no swap.
  if (res.isAlternative === false && !res.noAlt && res.exercise === engineName) {
    return { exercise: null, swapped: false, alternativeName: '', originalName, noAlt: false };
  }
  if (res.noAlt) {
    return { exercise: null, swapped: false, alternativeName: '', originalName, noAlt: true };
  }
  // muscle_group_compose returns `exercises` (1-2); surface the first as the swap.
  let altName = res.exercise ?? (Array.isArray(res.exercises) ? res.exercises[0] : undefined);
  if (typeof altName !== 'string' || altName.length === 0) {
    return { exercise: null, swapped: false, alternativeName: '', originalName, noAlt: true };
  }

  // BUG 5 — reject a swap that would duplicate a still-pending exercise (name or
  // movement). Build the forbidden movement-key set from the excludes, then if
  // the cascade pick collides, walk the broad ranked same-muscle pool for the
  // first performable, movement-distinct candidate.
  const excludedNameSet = new Set(excludeNames);
  const excludedMovementSet = new Set(excludeNames.map(movementKeyOf));
  const gate = homeGate();
  const collides = (name: string): boolean =>
    gate?.(name) === false || excludedNameSet.has(name) || excludedMovementSet.has(movementKeyOf(name));

  if (collides(altName)) {
    const available = new Set(availableTypes);
    const performable = (name: string): boolean => {
      const type = getExerciseMetadata(name)?.equipment_type;
      return type === 'bodyweight' || (typeof type === 'string' && available.has(type));
    };
    const { candidates } = findRefusalPool(engineName, [...excludeNames]) as {
      candidates: Array<{ name: string }>;
    };
    const next = candidates.find((c) => performable(c.name) && !collides(c.name));
    if (!next) {
      // Every performable same-muscle alternative duplicates a pending movement —
      // honest skip rather than re-offering a movement already in the plan.
      return { exercise: null, swapped: false, alternativeName: '', originalName, noAlt: true };
    }
    altName = next.name;
  }

  return {
    exercise: buildSwappedExercise(altName, exIdx, reason, prescribedSets),
    swapped: true,
    alternativeName: toExerciseDisplay(altName).name,
    originalName,
    noAlt: false,
  };
}

/**
 * F4 (Daniel live 2026-06-10) — POST-SWAP queue dedup. After a swap lands at
 * `swapIdx`, the swap TARGET can collide (same movement family) with an exercise
 * still PENDING later in the session — the original compose was valid, the swap
 * introduced the redundancy. Live case: Y Raise → DB Lateral Raise while Cable
 * Lateral Raise was queued next ⇒ two lateral raises back-to-back, the user had to
 * swap again. The existing BUG-5 dedup protects the swap PICK from duplicating a
 * pending movement, but not the REVERSE (a pending slot now duplicating the new
 * target). This re-checks indices AFTER swapIdx and substitutes each slot whose
 * movement matches the target, reusing the SAME ranked same-muscle pick-list
 * (resolveSwapPickList → row 0) the manual swap uses, excluding the whole session
 * + the target so the replacement is movement-distinct. Last-option guard: if a
 * colliding slot has no movement-distinct substitute, it is LEFT untouched (never
 * empty/drop a slot). Performed/earlier slots (≤ swapIdx) are never touched.
 *
 * @param exercises the session list AFTER the swap was applied at swapIdx
 * @param swapIdx index of the just-swapped slot
 * @param targetEngineName English canonical name swapped IN at swapIdx
 * @param gone lifts that may not come in either (on the station he just said is missing, or the one he just gave up)
 * @returns the same array reference when nothing collides, else a new list with
 *   the colliding downstream slot(s) substituted
 */
export function dedupQueueAfterSwap(
  exercises: readonly PlannedExercise[],
  swapIdx: number,
  targetEngineName: string,
  gone: readonly string[] = [],
): readonly PlannedExercise[] {
  if (typeof targetEngineName !== 'string' || targetEngineName.length === 0) return exercises;
  const targetKey = movementKeyOf(targetEngineName);
  // Names already committed across the session (any slot) — the pick must avoid
  // every one of them, plus the target itself, so it is movement-distinct.
  const sessionNames = exercises
    .map((ex) => ex.engineName ?? ex.name)
    .filter((n): n is string => typeof n === 'string' && n.length > 0);
  const exclude = new Set<string>([...sessionNames, targetEngineName]);
  let next: PlannedExercise[] | null = null;
  for (let i = swapIdx + 1; i < exercises.length; i++) {
    const ex = exercises[i]!;
    const name = ex.engineName ?? ex.name;
    if (typeof name !== 'string' || name.length === 0) continue;
    if (movementKeyOf(name) !== targetKey) continue;
    // Colliding pending slot — find a movement-distinct same-muscle substitute.
    // It keeps the sets the plan gave this slot.
    const { rows } = resolveSwapPickList(name, i, [...exclude, ...gone], [], isEnabled('swap_remaining_sets_v1') ? plannedSets(ex) : undefined, (next ?? exercises).map((e) => e.engineName ?? e.name));
    const pick = rows.find((r) => movementKeyOf(r.engineName) !== targetKey && mayPutIn(r.engineName));
    if (!pick) continue; // last-option guard — leave the slot rather than empty it
    if (next === null) next = exercises.slice();
    next[i] = pick.exercise;
    exclude.delete(name);
    exclude.add(pick.engineName);
  }
  return next ?? exercises;
}

/** A lift the user refuses (onboarding) or that loads a place he reported pain in. */
export function isContraindicated(name: string): boolean {
  const excl = swapExclusions();
  if (!excl) return false;
  const token = movementKey(name, getExerciseMetadata(name)).split('::')[1] ?? '';
  return isExcludedMovement(name, token, excl);
}

const canDoWith = (gate: ReturnType<typeof homeGate>, name: string): boolean =>
  !isEquipmentMissingExercise(name) && !isContraindicated(name) && gate?.(name) !== false;

/** True when this user can do the lift (not refused, not pain-contraindicated, not on his "Nu pot face asta" list). */
export function canDoExercise(name: string): boolean {
  return canDoWith(homeGate(), name);
}

/** canDoExercise, and not pinned as painful: what a swap or a shared session may bring in. */
export function mayOfferExercise(name: string): boolean {
  return canDoExercise(name) && !isHeldForPain(name);
}

/** The lifts of this muscle he may not get, once he excluded or pinned any, or the rows bent over are out for
 *  his back, or his home has not the equipment: left out before the short list is cut, so the next good ones take their rows. */
function barredSiblings(engineName: string): string[] {
  const gate = ownGear();
  const tokens = swapExclusions()?.tokens;
  if (getMissingEquipmentExercises().length === 0 && painHeldNames().length === 0 && !gate
    && !tokens?.has(LUMBAR_REFUSED_SENTINEL) && !hasSorePart(tokens)) return [];
  const group = getExerciseMetadata(engineName)?.muscle_target_primary;
  return Object.entries(EXERCISE_METADATA)
    .filter(([n, m]) => m.muscle_target_primary === group && (!canDoWith(gate, n) || isHeldForPain(n)))
    .map(([n]) => n);
}

/**
 * Recompute a planned exercise LIST with a set of coarse equipment types marked
 * temporarily unavailable (EquipmentSwap "busy" preview). Each exercise that can
 * no longer be performed is replaced via the cascade; performable ones pass
 * through untouched. Exercises with no alternative are kept (the UI shows the
 * honest "fara alternativa" note rather than dropping the row).
 *
 * Pure-ish: reads DP/cold-start/library through buildSwappedExercise; takes the
 * busy coarse types explicitly so the caller controls the "what is unavailable"
 * decision.
 *
 * @param exercises the current planned list
 * @param busyCoarseTypes coarse equipment_type values temporarily unavailable
 */
export function recomposeWithBusyTypes(
  exercises: readonly PlannedExercise[],
  busyCoarseTypes: readonly string[],
): PlannedExercise[] {
  const busy = new Set(busyCoarseTypes);
  const available = COARSE_EQUIPMENT_TYPES.filter((t) => !busy.has(t));
  // bodyweight is never unavailable.
  if (!available.includes('bodyweight')) available.push('bodyweight');
  const hard = aboveHisLevel();
  const mayBringIn = bringInGate();
  const day = exercises.map((e) => e.engineName ?? e.name);
  return exercises.map((ex, idx) => {
    const engineName = ex.engineName;
    if (typeof engineName !== 'string' || engineName.length === 0) return ex;
    const res = getFallbackCascade(engineName, available) as {
      exercise?: string;
      exercises?: string[];
      isAlternative: boolean;
      noAlt?: boolean;
    };
    if (res.isAlternative === false) return ex; // performable as-is OR no metadata
    if (res.noAlt) return ex; // honest: keep original, UI notes no alternative
    let altName = res.exercise ?? (Array.isArray(res.exercises) ? res.exercises[0] : undefined);
    // The cascade knows machines, not the user: a refused / painful / missing lift is
    // never the answer to a busy machine (the same filter as the swap sheet).
    // A beginner gets no harder lift either, while an easier one is free.
    // Nor one that makes the day unsafe where it stands (unsafeAt).
    const unsafe = unsafeAt(day, idx);
    if (typeof altName === 'string' && (hard.has(altName) || !(mayOfferExercise(altName) && mayBringIn(altName)) || unsafe(altName))) {
      const taken = exercises.map((e) => e.engineName ?? e.name);
      const free = (n: string): boolean => mayOfferExercise(n)
        && (available as string[]).includes(String(getExerciseMetadata(n)?.equipment_type));
      const usable = resolveSwapPickList(engineName, idx, taken, [], ex.sets, day).rows.map((r) => r.engineName)
        .filter((n) => free(n) && !hard.has(n));
      // A press head down goes to the wall before it goes to a bar he cannot lift (dp/barReady.js).
      const wall = [altName, ...usable].map(wallVersion).find((n) => n && !taken.includes(n) && mayOfferExercise(n));
      const access = isEnabled('dp_lift_access_v1');
      if ((hard.size > 0 || access) && !wall && !usable.some((n) => mayBringIn(n) && !unsafe(n))) {
        // The short list has nothing here: the whole muscle, then an easier version of a harder lift, then that lift.
        const { candidates } = findRefusalPool(engineName, taken) as { candidates: Array<{ name: string }> };
        const all = candidates.map((c) => c.name).filter(free);
        const harder = all.filter((n) => hard.has(n));
        usable.push(...all.filter((n) => !hard.has(n)),
          ...harder.flatMap((n) => otherRungs(n)).filter((n) => free(n) && !hard.has(n) && !taken.includes(n)), ...harder);
      }
      // The easier version of a push-up is not on the coach's list; it still comes before the harder one.
      altName = usable.find((n) => !hard.has(n) && mayBringIn(n) && !unsafe(n)) ?? usable.find((n) => mayPickBar(n) && !unsafe(n))
        ?? wall ?? usable.find(mayPickBar) ?? (access ? undefined : usable[0]);
    }
    if (typeof altName !== 'string' || altName.length === 0) return ex;
    day[idx] = altName;
    const originalName = toExerciseDisplay(engineName).name;
    return buildSwappedExercise(altName, idx, `${originalName} ocupat`, ex.sets);
  });
}
