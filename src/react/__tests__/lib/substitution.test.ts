// ══ SUBSTITUTION TESTS — WP-5 moat: NAMED alternative, not a drop ════════════
// Drives the substitution seam with REAL library names so the test fails if the
// cascade/ranking ever stops producing a named alternative (anti-recurrence of
// the audit's "verde pe gol" — green tests on an empty feature).

import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import {
  resolveBusySwap,
  resolveRefusalSwap,
  resolveMissingSwap,
  resolveSwapPickList,
  recomposeWithBusyTypes,
  availableTypesExcludingBusy,
  dedupQueueAfterSwap,
  manualSwapRows,
} from '../../lib/substitution';
import { movementKey } from '../../../engine/sessionBuilder.js';
import { getExerciseMetadata } from '../../../engine/exerciseLibrary.js';
import { DB } from '../../../db.js';
import { setMissingEquipmentExercises } from '../../../engine/schedule/scheduleAdapter.js';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { isExcludedMovement, buildExclusionTokens } from '../../../engine/movementExclusion.js';
import type { PlannedExercise } from '../../lib/engineWrappers';
import { setLocale } from '../../../i18n/index.js';
import { isHeavyHinge } from '../../../engine/dp/backLoad.js';

beforeEach(() => {
  localStorage.clear();
});

describe('resolveBusySwap — equipment cascade produces a NAMED alternative', () => {
  it('barbell exercise + barbell busy → named machine/dumbbell alternative (not a drop)', () => {
    // Incline Barbell Bench (barbell) → cascade first step Smith Incline Bench
    // (machine), reachable when barbell is the busy type.
    const res = resolveBusySwap('Incline Barbell Bench', 0);
    expect(res.swapped).toBe(true);
    expect(res.noAlt).toBe(false);
    expect(res.exercise).not.toBeNull();
    // NAMED — the whole point of the moat. Romanian display, non-empty.
    expect(res.alternativeName.length).toBeGreaterThan(0);
    expect(res.alternativeName).not.toBe(res.originalName);
    // The swapped exercise carries a swap marker for the UI sub slot.
    expect(res.exercise?.swapReason).toBeTruthy();
    expect(res.exercise?.engineName).toBeTruthy();
  });

  it('availableTypesExcludingBusy removes the busy coarse type', () => {
    const avail = availableTypesExcludingBusy('Incline Barbell Bench'); // barbell
    expect(avail).not.toContain('barbell');
    expect(avail).toContain('bodyweight'); // bodyweight always retained
  });
});

// ── BUG 5 — a busy-swap never returns a movement already pending elsewhere ──
// Root cause: the cascade picked the alternative for THAT exercise alone, blind
// to the rest of the session, so it could hand back a chest-fly variant whose
// movement already lives later in the plan (user got a chest fly twice).
describe('resolveBusySwap — BUG 5 excludeNames (movement-aware)', () => {
  const mk = (name: string) => movementKey(name, getExerciseMetadata(name));

  it('without excludes, a busy chest fly resolves to ANOTHER fly (the bug)', () => {
    const res = resolveBusySwap('Cable Fly', 0);
    expect(res.swapped).toBe(true);
    // Documents the pre-fix collision surface: the natural cascade pick is itself
    // a chest-fly movement (same movementKey as the original).
    expect(mk(res.exercise!.engineName as string)).toBe(mk('Cable Fly'));
  });

  it('with the other fly variants excluded, the swap is a DIFFERENT movement', () => {
    const otherFlyes = [
      'DB Fly', 'Incline DB Fly', 'Decline DB Fly', 'Pec Deck / Cable Fly',
      'Cable Fly Mid', 'Incline Cable Fly', 'Single-Arm Cable Fly',
      'Cable Fly Low-to-High', 'Decline Cable Fly', 'Cable Pec Deck',
      'Floor DB Fly', 'Single-Arm DB Fly',
    ];
    const res = resolveBusySwap('Cable Fly', 0, otherFlyes);
    expect(res.swapped).toBe(true);
    const altKey = mk(res.exercise!.engineName as string);
    // The result is NOT a fly movement, and collides with none of the excludes.
    expect(altKey).not.toBe(mk('Cable Fly'));
    for (const ex of otherFlyes) expect(altKey).not.toBe(mk(ex));
  });
});

// ── F4 — post-swap queue dedup (Daniel live 2026-06-10) ─────────────────────
// Real case: he swapped Y Raise → DB Lateral Raise, and the NEXT planned exercise
// was Cable Lateral Raise (same movement) — he had to swap again. After a swap the
// remaining queue must be re-deduped against the swap TARGET's movement.
describe('dedupQueueAfterSwap — remaining queue re-deduped against the swap target', () => {
  const mk = (name: string) => movementKey(name, getExerciseMetadata(name));
  const plan = (engineName: string, id: string): PlannedExercise => ({
    id, name: engineName, engineName, sets: 3, targetReps: 12, targetKg: 10, restSec: 90,
  });

  it('Cable Lateral Raise queued after swapping in DB Lateral Raise → it is substituted to a non-lateral', () => {
    // idx0 = the just-swapped-in target; idx1 = the colliding pending lateral; idx2
    // = an unrelated movement that must pass through untouched.
    const list = [
      plan('DB Lateral Raise', 'a0'),
      plan('Cable Lateral Raise', 'a1'),
      plan('Lat Pulldown', 'a2'),
    ];
    const out = dedupQueueAfterSwap(list, 0, 'DB Lateral Raise');
    // The colliding slot is no longer a lateral-raise movement.
    const sub = out[1]!;
    expect(mk(sub.engineName as string)).not.toBe(mk('DB Lateral Raise'));
    // It is a real same-muscle (umeri) alternative, named, not blank/the target.
    expect((sub.engineName as string).length).toBeGreaterThan(0);
    expect(sub.engineName).not.toBe('DB Lateral Raise');
    expect(sub.engineName).not.toBe('Cable Lateral Raise');
    // The unrelated downstream slot is untouched (same reference).
    expect(out[2]).toBe(list[2]);
  });

  it('no collision in the queue → returns the SAME array reference (no-op)', () => {
    const list = [
      plan('DB Lateral Raise', 'a0'),
      plan('Lat Pulldown', 'a1'),
      plan('Cable Row', 'a2'),
    ];
    expect(dedupQueueAfterSwap(list, 0, 'DB Lateral Raise')).toBe(list);
  });

  it('only re-checks AFTER the swap index — an earlier same-movement slot is left alone', () => {
    // A lateral BEFORE the swap index (already performed/locked) is never touched.
    const list = [
      plan('Cable Lateral Raise', 'a0'),
      plan('DB Lateral Raise', 'a1'),
      plan('Lat Pulldown', 'a2'),
    ];
    const out = dedupQueueAfterSwap(list, 1, 'DB Lateral Raise');
    expect(out[0]).toBe(list[0]); // earlier lateral untouched
  });

  it('the later slot keeps the 2 sets it had, not 3', () => {
    const list = [plan('Neutral-Grip Lat Pulldown', 'a0'), { ...plan('Lat Pulldown', 'a1'), sets: 2 }];
    expect(dedupQueueAfterSwap(list, 0, 'Neutral-Grip Lat Pulldown')[1]).toMatchObject({ engineName: 'Cable Row', sets: 2 });
  });
});

describe('resolveRefusalSwap — preference path (ignores equipment)', () => {
  it('Incline DB Press refused → ranked same-muscle alternative, named', () => {
    const res = resolveRefusalSwap('Incline DB Press', 0);
    expect(res.swapped).toBe(true);
    expect(res.alternativeName.length).toBeGreaterThan(0);
    expect(res.alternativeName).not.toBe(res.originalName);
    expect(res.exercise?.swapReason).toBeTruthy();
  });

  it('unknown / no-alternative exercise → honest noAlt (anti-paternalism skip)', () => {
    const res = resolveRefusalSwap('Totally Made Up Movement XYZ', 0);
    expect(res.swapped).toBe(false);
    expect(res.noAlt).toBe(true);
    expect(res.exercise).toBeNull();
  });

  // Daniel smoke 2026-05-28 (#3.2) — tier-1 high-force lifts (Cheat Curl Barbell)
  // whose 2 curated equipment_alternatives include lower force_demand entries
  // used to dead-end at shouldSkip:true via the tier-1 strict rule. The broad
  // refusal pool bypasses the strict rule (refusal != equipment failure) so the
  // user always sees a named same-muscle candidate.
  it('Cheat Curl Barbell (tier-1) refused → surfaces a named biceps alternative (no noAlt)', () => {
    const res = resolveRefusalSwap('Cheat Curl Barbell', 0);
    expect(res.swapped).toBe(true);
    expect(res.noAlt).toBeFalsy();
    expect(res.alternativeName.length).toBeGreaterThan(0);
    expect(res.alternativeName).not.toBe(res.originalName);
  });

  // Daniel smoke 2026-05-28 (#2 + #6) — exhaustive cycle. The triedNames
  // parameter excludes already-offered candidates so each tap gives a NEW one.
  it('triedNames skip — consecutive refusals never repeat the same candidate', () => {
    const seen = new Set<string>();
    let tried: string[] = ['Incline DB Press']; // original is implicit-tried
    for (let i = 0; i < 6; i++) {
      const res = resolveRefusalSwap('Incline DB Press', 0, tried);
      if (!res.swapped) break;
      const name = res.alternativeEngineName!;
      expect(name).toBeDefined();
      expect(seen.has(name)).toBe(false); // never repeat
      seen.add(name);
      tried = [...tried, name];
    }
    // Sanity — broad pool yields well over 2 candidates for chest muscle.
    expect(seen.size).toBeGreaterThan(2);
  });

  // Daniel smoke 2026-05-28 (#6) — pool-exhausted surface. When every same-
  // muscle alternative has been tried, returns poolExhausted:true + muscleGroup.
  it('exhausted pool returns poolExhausted:true with the RO muscle group label', () => {
    // Saturate by walking until empty
    let tried: string[] = [];
    for (let i = 0; i < 100; i++) {
      const r = resolveRefusalSwap('Incline DB Press', 0, tried);
      if (!r.swapped) break;
      tried = [...tried, r.alternativeEngineName!];
    }
    const res = resolveRefusalSwap('Incline DB Press', 0, tried);
    expect(res.swapped).toBe(false);
    expect(res.poolExhausted).toBe(true);
    expect(res.muscleGroup).toBeDefined();
    expect(res.muscleGroup!.length).toBeGreaterThan(0);
  });
});

describe('resolveMissingSwap — permanent missing equipment mid-session', () => {
  it('barbell missing (persisted) → barbell exercise resolves to a named alternative', () => {
    localStorage.setItem('wv2-missing-equipment', JSON.stringify(['bara-halterelor']));
    const res = resolveMissingSwap('Incline Barbell Bench', 0);
    expect(res.swapped).toBe(true);
    expect(res.alternativeName.length).toBeGreaterThan(0);
  });
});

describe('recomposeWithBusyTypes — list recompose never drops a row', () => {
  const list: PlannedExercise[] = [
    {
      id: 'a-0',
      name: 'inclinat cu bara',
      engineName: 'Incline Barbell Bench',
      sets: 3,
      targetReps: 8,
      targetKg: 60,
      restSec: 90,
    },
    {
      id: 'b-1',
      name: 'Impins inclinat',
      engineName: 'Incline DB Press',
      sets: 3,
      targetReps: 10,
      targetKg: 22,
      restSec: 90,
    },
  ];

  it('barbell busy → barbell row swapped (named), other rows untouched, length preserved', () => {
    const out = recomposeWithBusyTypes(list, ['barbell']);
    expect(out).toHaveLength(list.length); // NO drop
    // The barbell row was replaced with a named alternative + swap marker.
    expect(out[0]!.name).not.toBe(list[0]!.name);
    expect(out[0]!.swapReason).toContain('ocupat');
    // The dumbbell row (performable) passes through unchanged.
    expect(out[1]!.name).toBe(list[1]!.name);
  });

  it('no busy types → list passes through identical', () => {
    const out = recomposeWithBusyTypes(list, []);
    expect(out[0]!.name).toBe(list[0]!.name);
    expect(out[1]!.name).toBe(list[1]!.name);
  });

  it('exercise without engineName is left untouched (defensive)', () => {
    const noEngine: PlannedExercise[] = [
      { id: 'x-0', name: 'Misterios', sets: 3, targetReps: 10, targetKg: 10, restSec: 90 },
    ];
    const out = recomposeWithBusyTypes(noEngine, ['barbell', 'dumbbell', 'machine', 'cable']);
    expect(out[0]!.name).toBe('Misterios');
  });
});

// ══ resolveSwapPickList — founder manual pick-list shaping ═══════════════════
// Shapes the engine buildSwapPickList ranking into renderable PlannedExercise
// rows (real DP prescription). Pins the UI contract: short ranked list, distinct
// pre-pick row 0, exactly one bodyweight when the muscle has one, RO names.
describe('resolveSwapPickList — manual pick-list rows', () => {
  it('returns SHORT (4-5) ranked rows with row 0 = pre-pick + a RO display name + real prescription', () => {
    const { rows, originalName, muscleGroup } = resolveSwapPickList('Flat Barbell Bench', 0);
    expect(rows.length).toBeGreaterThanOrEqual(4);
    expect(rows.length).toBeLessThanOrEqual(5);
    expect(rows[0]!.prePick).toBe(true);
    expect(rows.filter((r) => r.prePick).length).toBe(1);
    // Each row is a ready-to-render alternative: RO display name + engine key +
    // a real swapped PlannedExercise (carries swapReason + engineName).
    for (const r of rows) {
      expect(r.displayName.length).toBeGreaterThan(0);
      expect(r.engineName.length).toBeGreaterThan(0);
      expect(r.exercise.swapReason).toBeTruthy();
      expect(r.exercise.engineName).toBeTruthy();
    }
    expect(originalName.length).toBeGreaterThan(0);
    expect(muscleGroup.length).toBeGreaterThan(0);
  });

  it('pre-pick is NOT a near-duplicate twin (Pec Deck / Cable Fly never pre-picks Cable Fly)', () => {
    const { rows } = resolveSwapPickList('Pec Deck / Cable Fly', 0, ['Flat DB Press']);
    expect(rows[0]!.engineName).not.toBe('Cable Fly');
    expect(rows[0]!.engineName).not.toBe('Pec Deck / Cable Fly');
  });

  it('guarantees EXACTLY one bodyweight row when the muscle has one (chest)', () => {
    const { rows } = resolveSwapPickList('Flat Barbell Bench', 0);
    expect(rows.filter((r) => r.isBodyweight).length).toBe(1);
  });

  it('OMITS bodyweight (no fabrication) when the muscle has none (biceps)', () => {
    const { rows } = resolveSwapPickList('Cable Curl', 0);
    expect(rows.filter((r) => r.isBodyweight).length).toBe(0);
    expect(rows.length).toBeGreaterThanOrEqual(4);
  });

  it('excludes the session + the per-slot tried-set (no duplicate/no re-offer)', () => {
    const inSession = ['Cable Fly', 'Flat DB Press'];
    const tried = ['Incline DB Press'];
    const { rows } = resolveSwapPickList('Flat Barbell Bench', 0, inSession, tried);
    const names = rows.map((r) => r.engineName);
    for (const n of [...inSession, ...tried]) expect(names).not.toContain(n);
  });

  it('names the muscle group in the app language', () => {
    setLocale('en');
    expect(resolveSwapPickList('Pendulum Squat', 0).muscleGroup).toBe('quads');
    setLocale('ro');
    expect(resolveSwapPickList('Pendulum Squat', 0).muscleGroup).toBe('cvadriceps');
    setLocale('en');
  });

  it('honest empty rows when the exercise has no metadata (UI falls to skip)', () => {
    const { rows, muscleGroup } = resolveSwapPickList('Totally Fake Exercise', 0);
    expect(rows).toEqual([]);
    expect(muscleGroup).toBe('');
  });

  // §C6 audit fix — the swap pick-list must not re-offer an exercise the user
  // marked "Aparat lipsa" (the composition pipeline hard-excludes it under
  // dp_equipment_memory_v1). Last-option guarded: only excluded when it is NOT
  // the sole same-muscle option.
  it('excludes an equipment-missing exercise from the pick-list', () => {
    // Take an actual non-pre-pick candidate the engine returns, mark its
    // equipment as missing, and assert it disappears from the rebuilt list.
    const before = resolveSwapPickList('Flat Barbell Bench', 0);
    const victim = before.rows.find((r) => !r.prePick)?.engineName;
    expect(victim).toBeTruthy();
    setMissingEquipmentExercises([victim!]);
    const after = resolveSwapPickList('Flat Barbell Bench', 0);
    const names = after.rows.map((r) => r.engineName);
    expect(names).not.toContain(victim!);
    // Still a usable list (chest has many same-muscle options).
    expect(after.rows.length).toBeGreaterThanOrEqual(3);
  });

  it('every candidate excluded → none comes back, the next ones are offered (dp_exclusion_firm_v1)', () => {
    const allNames = resolveSwapPickList('Flat Barbell Bench', 0).rows.map((r) => r.engineName);
    expect(allNames.length).toBeGreaterThan(0);
    setMissingEquipmentExercises(allNames);
    const after = resolveSwapPickList('Flat Barbell Bench', 0).rows.map((r) => r.engineName);
    expect(after.length).toBeGreaterThan(0);
    expect(after.filter((n) => allNames.includes(n))).toEqual([]);
  });
});

// ══ dp_swap_keeps_prescribed_sets_v1 (founder live 2026-08-28) ═══════════════
// "daca dadeam replace cu altceva imi recomanda 3 seturi in loc de 2, chiar daca
// era aceeasi miscarea... adauga un set din burta". buildSwappedExercise
// hardcoded sets:3, so a swap re-decided the slot's volume: +1 on a 2-set slot
// and a SILENT -1 on a 4-set slot, discarding the readiness scale, the deficit
// volume cut, the MRV ceiling and the time-budget trim for that exercise.
describe('a swap keeps the slot prescribed set count', () => {
  it('his exact case: a 2-set slot stays 2 sets after the pick (not 3)', () => {
    const { rows } = resolveSwapPickList('Cable Fly', 0, [], [], 2);
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) expect(r.exercise.sets).toBe(2);
  });

  it('a 4-set slot stays 4 — the constant also SILENTLY removed volume', () => {
    const { rows } = resolveSwapPickList('Incline DB Press', 0, [], [], 4);
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) expect(r.exercise.sets).toBe(4);
  });

  it('the refusal path honors it too', () => {
    const res = resolveRefusalSwap('Incline DB Press', 0, [], 2);
    expect(res.swapped).toBe(true);
    expect(res.exercise?.sets).toBe(2);
  });

  it('the busy path honors it too', () => {
    const res = resolveBusySwap('Incline Barbell Bench', 0, [], 5);
    expect(res.swapped).toBe(true);
    expect(res.exercise?.sets).toBe(5);
  });

  it('no slot quoted → the honest 3 fallback (legacy shape preserved)', () => {
    const { rows } = resolveSwapPickList('Cable Fly', 0);
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) expect(r.exercise.sets).toBe(3);
  });

  it('the busy-recompose keeps EACH row own count (reads ex.sets per slot)', () => {
    const plan = [
      { id: 'a-0', name: 'Incline Barbell Bench', engineName: 'Incline Barbell Bench', sets: 2, targetReps: 10, targetKg: 40, restSec: 90 },
      { id: 'b-1', name: 'Flat Barbell Bench', engineName: 'Flat Barbell Bench', sets: 5, targetReps: 8, targetKg: 60, restSec: 120 },
    ] as unknown as PlannedExercise[];
    const out = recomposeWithBusyTypes(plan, ['barbell']);
    expect(out[0]!.sets).toBe(2);
    expect(out[1]!.sets).toBe(5);
  });
});

// Founder 2026-10-23: his friend refuses squat / deadlift / hip thrust for his back.
// The planner already hard-excludes refused patterns; the swap list did not.
describe('resolveSwapPickList — refused patterns are never offered', () => {
  const REFUSED = ['squat', 'deadlift', 'hip-thrust'];
  const tok = (n: string) => movementKey(n, getExerciseMetadata(n)).split('::')[1] ?? '';
  const excl = buildExclusionTokens([], REFUSED);

  it('Leg Press / Leg Curl swaps carry no squat, deadlift or hip thrust', () => {
    useOnboardingStore.setState({ data: { ...useOnboardingStore.getState().data, refusedPatterns: REFUSED } });
    for (const ex of ['Leg Press', 'Leg Curl', 'Leg Extension']) {
      const { rows } = resolveSwapPickList(ex, 0);
      expect(rows.length).toBeGreaterThan(0);
      for (const r of rows) expect(isExcludedMovement(r.engineName, tok(r.engineName), excl)).toBe(false);
    }
    useOnboardingStore.setState({ data: { ...useOnboardingStore.getState().data, refusedPatterns: [] } });
  });

  it('no refusals → the squats stay in the list', () => {
    const { rows } = resolveSwapPickList('Leg Press', 0);
    expect(rows.some((r) => isExcludedMovement(r.engineName, tok(r.engineName), excl))).toBe(true);
  });
});

describe('resolveSwapPickList — only what his home has', () => {
  afterEach(() => useOnboardingStore.setState((s) => ({ data: { ...s.data, equipmentProfile: [] } })));
  const DAY = ['Flat Barbell Bench', 'OHP', 'Hip Thrust', 'Inverted Row Bar', 'Barbell Back Squat (High Bar)', 'Romanian Deadlift', 'EZ-bar Preacher Curl', 'Lying Triceps Extension EZ-bar'];
  const types = (rows: readonly { engineName: string }[]) => new Set(rows.map((r) => getExerciseMetadata(r.engineName)?.equipment_type));

  it('a home with only a bar: bar and bodyweight rows', () => {
    const lists = (name: string, i: number) => resolveSwapPickList(name, i, DAY, [], 3, DAY).rows;
    expect(types(DAY.flatMap(lists)).has('machine')).toBe(true);
    useOnboardingStore.setState((s) => ({ data: { ...s.data, equipmentProfile: ['barbell', 'bodyweight'] } }));
    expect([...types(DAY.flatMap(lists))].sort()).toEqual(['barbell', 'bodyweight']);
    expect(resolveSwapPickList('Flat Barbell Bench', 0, DAY, [], 3, DAY).rows[0]!.prePick).toBe(true);
  });

  it('a sore back leaves no other shoulder lift: the version against the wall, not an empty list', () => {
    useOnboardingStore.setState((s) => ({ data: { ...s.data, equipmentProfile: ['barbell', 'bodyweight'] } }));
    DB.set('pain-cdl', [{ type: 'pain', region: 'lombar', intensity: 2, ts: Date.now() }]);
    expect(resolveSwapPickList('Pike Push-up', 0, ['Pike Push-up'], [], 3, ['Pike Push-up']).rows.map((r) => r.engineName)).toEqual(['Wall Pike Push-up']);
  });

  it('a lift he may only pick himself, on a cable, is not listed at a home with a bar and dumbbells', () => {
    const own = () => manualSwapRows('DB Lateral Raise', 0, ['DB Lateral Raise'], 3).map((r) => r.engineName);
    expect(own()).toContain('Egyptian Lateral Raise');
    useOnboardingStore.setState((s) => ({ data: { ...s.data, equipmentProfile: ['barbell', 'dumbbell', 'bodyweight'] } }));
    expect(own()).not.toContain('Egyptian Lateral Raise');
  });
});

// dp_session_back_load_v1 — a replacement that would make the day unsafe is his own pick only.
describe('resolveSwapPickList — next to the other lifts of the day', () => {
  const SQUAT = 'Barbell Back Squat (High Bar)';
  const rows = (day: string[], at: number) => resolveSwapPickList(day[at]!, at, day, [], 3, day).rows;
  // He does the bar lifts regularly, so without the check they lead the list.
  beforeEach(() => {
    useOnboardingStore.getState().setField('experience', 'avansat');
    const at = (days: number): number => Date.now() - days * 86400000;
    localStorage.setItem('logs', JSON.stringify([9, 12, 16].flatMap((d) => ['Barbell Row', 'Flat Barbell Bench'].map((ex) => (
      { ex, w: 60, reps: 8, ts: at(d), session: at(d), date: new Date(at(d)).toISOString().slice(0, 10) })))));
  });

  it.each([
    ['the third heavy lift', ['Flat Barbell Bench', 'Chest-Supported Row', SQUAT, 'Romanian Deadlift'], 1, 'Barbell Row'],
    ['the bar bench after the shoulders', ['OHP', 'Converging Chest Press', 'Lat Pulldown'], 1, 'Flat Barbell Bench'],
  ])('%s goes last and is never pre-picked', (_n, day, at, unsafe) => {
    const alone = resolveSwapPickList(day[at]!, at, day, [], 3).rows;
    expect((alone.find((r) => r.prePick) ?? alone[0])?.engineName).toBe(unsafe);
    const list = rows(day, at);
    expect(list.find((r) => r.prePick)?.unsafe).toBeUndefined();
    const from = list.findIndex((r) => r.unsafe);
    if (from >= 0) expect(list.slice(from).every((r) => r.unsafe && !r.prePick)).toBe(true);
    expect(list[0]!.engineName).not.toBe(unsafe);
  });

  it('a hinge does not replace the curl of a week that has had its hinge', () => {
    useOnboardingStore.getState().setField('equipmentProfile', ['barbell']);
    const day = [SQUAT, 'Slider Hamstring Curl'];
    const hinge = () => rows(day, 1).find((r) => r.engineName === 'Romanian Deadlift');
    expect(hinge()).toBeTruthy();
    expect(hinge()?.unsafe).toBeUndefined();
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 8, 9, 10) });
    const monday = new Date(2026, 8, 7, 10).getTime();
    localStorage.setItem('logs', JSON.stringify([{ ex: 'Romanian Deadlift', w: 80, reps: 8, ts: monday, session: monday }]));
    expect(rows(day, 1)[0]!.unsafe).toBeUndefined();
    expect(hinge()?.unsafe).toBe(true);
    vi.useRealTimers();
    useOnboardingStore.getState().setField('equipmentProfile', []);
  });

  it.each([
    [[SQUAT, 'Barbell Row', 'Glute-Ham Raise']],
    [[SQUAT, 'Pendlay Row', 'Leg Curl']],
  ])('the machines are busy: %o does not get a deadlift too', (day) => {
    const list = day.map((name, i) => ({ id: `d-${i}`, name, engineName: name, sets: 3, targetReps: 8, targetKg: 60, restSec: 90 }));
    expect(recomposeWithBusyTypes(list, ['machine']).some((e) => isHeavyHinge(e.engineName!))).toBe(false);
    localStorage.setItem('_devFlags', JSON.stringify({ dp_session_back_load_v1: false }));
    expect(recomposeWithBusyTypes(list, ['machine']).some((e) => isHeavyHinge(e.engineName!))).toBe(true);
  });

  it('the flag off: the list as before', () => {
    localStorage.setItem('_devFlags', JSON.stringify({ dp_session_back_load_v1: false }));
    const day = ['Flat Barbell Bench', 'Chest-Supported Row', SQUAT, 'Romanian Deadlift'];
    expect(rows(day, 1)).toEqual(resolveSwapPickList(day[1]!, 1, day, [], 3).rows);
  });
});
