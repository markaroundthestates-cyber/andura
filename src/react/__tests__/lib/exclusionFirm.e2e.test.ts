// dp_exclusion_firm_v1 (2026-12-22) — a lift he excluded or pinned as painful never comes back
// by itself: the real compose over exclusion sets x equipment x goals x days, then each path.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { composePlannedWorkoutToday, buildSwappedExercise } from '../../lib/scheduleAdapterAggregate';
import { invalidatePlanCache } from '../../lib/planCache';
import { resolveSwapPickList, dedupQueueAfterSwap } from '../../lib/substitution';
import { composeLivePlan } from '../../lib/livePlan';
import { sessionListUnderLimits } from '../../lib/sessionLimits';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { useWorkoutStore } from '../../stores/workoutStore';
import { EXERCISE_METADATA } from '../../../engine/exerciseLibrary.js';
import { canonicalLoggedName } from '../../../engine/dp/logIdentity.js';
import { PAIN_MEMORY_KEY } from '../../../engine/dp/painMemory.js';
import { onGymStations } from '../../../engine/dp/gymProfile.js';
import { onUsedVariants } from '../../../engine/dp/usedVariant.js';
import { setMissingEquipmentExercises } from '../../../engine/schedule/scheduleAdapter.js';

const DAY = 86_400_000;
const MONDAY = new Date(2026, 11, 7, 18).getTime();
const HOME = ['dumbbell', 'bodyweight'];
const LIB = EXERCISE_METADATA as Record<string, { muscle_target_primary?: string; status?: string }>;
const groupOf = (n: string) => LIB[n]?.muscle_target_primary;
function ofGroup(...g: string[]): string[] {
  const out = Object.keys(LIB).filter((n) => g.includes(groupOf(n) ?? ''));
  expect(out.length).toBeGreaterThan(0); // a misspelt group would exclude nothing
  return out;
}

function user(over: Record<string, unknown> = {}) {
  useOnboardingStore.setState({
    data: {
      age: 32, sex: 'm', goal: 'masa', frequency: '4', experience: 'intermediar', weight: 80, height: 180,
      focusPreset: 'balanced', focusPresetPickedAt: null, ...over,
    } as never,
    completed: true,
    completedAt: MONDAY,
  });
}
async function plan(day: number, opts?: Parameters<typeof composePlannedWorkoutToday>[1]): Promise<string[]> {
  vi.setSystemTime(MONDAY + day * DAY);
  invalidatePlanCache();
  return ((await composePlannedWorkoutToday(new Date(), opts))?.exercises ?? []).map((e) => String(e.engineName ?? e.name));
}
function pin(...names: string[]) {
  localStorage.setItem(PAIN_MEMORY_KEY, JSON.stringify(Object.fromEntries(
    names.map((n) => [n, { region: 'umar', intensity: 2, pinnedTs: MONDAY - DAY, substitute: null }]),
  )));
}
const off = (more = {}) => localStorage.setItem('_devFlags', JSON.stringify({ dp_exclusion_firm_v1: false, ...more }));
/** Every excluded name, under any name of the same lift. */
const back = (names: string[], excluded: string[]) => {
  const out = new Set(excluded.map(canonicalLoggedName));
  return names.filter((n) => out.has(canonicalLoggedName(n)));
};

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'], now: MONDAY });
  useWorkoutStore.setState({ history: {}, sessionsHistory: [], lastSession: null });
  user();
});
afterEach(() => { vi.useRealTimers(); });

describe('no excluded lift in any plan', () => {
  const GROUPS = {
    hamstrings: ofGroup('picioare-hamstrings'),
    legs: ofGroup('picioare-quads', 'picioare-hamstrings', 'fese'),
    push: ofGroup('piept', 'umeri', 'triceps'),
    'pull, one name each': [...new Set(ofGroup('spate', 'biceps').map(canonicalLoggedName))],
    'a third of the library': Object.keys(LIB).filter((_, i) => i % 3 === 0),
    'two thirds of the library': Object.keys(LIB).filter((_, i) => i % 3 !== 0),
  };
  const EQUIPMENT: Array<[string, string[] | undefined]> = [['gym', undefined], ['dumbbell home', HOME], ['barbell', ['barbell', 'bodyweight']]];

  for (const [kit, equipmentProfile] of EQUIPMENT) {
    it(`${kit}: exclusion sets x goals x days`, { timeout: 240_000 }, async () => {
      for (const goal of ['masa', 'forta', 'slabire']) {
        for (const [name, set] of Object.entries(GROUPS)) {
          user({ goal, equipmentProfile });
          setMissingEquipmentExercises(set);
          for (const day of [0, 1, 3]) {
            expect(back(await plan(day), set), `${kit} / ${goal} / ${name} / day ${day}`).toEqual([]);
          }
        }
      }
    });

    it(`${kit}: everything the day gives, taken out again and again`, { timeout: 240_000 }, async () => {
      for (const day of [0, 1]) {
        user({ equipmentProfile });
        setMissingEquipmentExercises([]);
        let excluded: string[] = [];
        for (let round = 0; round < 8; round++) {
          const names = await plan(day);
          expect(back(names, excluded), `${kit} / day ${day} / round ${round}`).toEqual([]);
          excluded = [...excluded, ...names];
          setMissingEquipmentExercises(excluded);
        }
      }
    });
  }

  it('the picked second workout obeys too', async () => {
    const pick = { differentMuscle: true, differentMuscleCluster: 'legs' } as never;
    const first = await plan(0, pick);
    expect(first.length).toBeGreaterThan(0);
    setMissingEquipmentExercises(first);
    expect(back(await plan(0, pick), first)).toEqual([]);
  });
});

describe('a day emptied by his exclusions says so', () => {
  const today = async (day: number) => {
    vi.setSystemTime(MONDAY + day * DAY);
    invalidatePlanCache();
    return composePlannedWorkoutToday(new Date());
  };

  it('every lift of the day excluded: empty, and his exclusions are named as the cause', { timeout: 120_000 }, async () => {
    user({ equipmentProfile: HOME });
    setMissingEquipmentExercises(ofGroup('piept', 'spate', 'umeri', 'biceps', 'triceps', 'picioare-quads', 'picioare-hamstrings', 'fese', 'gambe', 'core', 'antebrate'));
    const empty = await today(0);
    expect(empty?.exercises).toEqual([]);
    expect(empty?.emptiedByExclusions).toBe(true);
  });

  it('a few exclusions, or none: not said', async () => {
    user();
    expect(await today(0)).not.toHaveProperty('emptiedByExclusions');
    setMissingEquipmentExercises(await plan(0));
    const other = await today(0);
    expect(other?.exercises.length).toBeGreaterThan(0);
    expect(other).not.toHaveProperty('emptiedByExclusions');
  });
});

describe('dumbbell home gym, both hinges excluded', () => {
  const HINGES = ['DB Romanian Deadlift', 'Hyperextension Bodyweight'];

  it('the leg day keeps other lifts and neither comes back', async () => {
    // With his hyperextension bench: without it a dumbbell home has one hinge.
    const bench = { dp_no_bar_no_bar_lifts_v1: false };
    localStorage.setItem('_devFlags', JSON.stringify(bench));
    user({ equipmentProfile: HOME });
    expect(await plan(1)).toEqual(expect.arrayContaining(HINGES));
    setMissingEquipmentExercises(HINGES);
    const names = await plan(1);
    expect(back(names, HINGES)).toEqual([]);
    expect(names.length).toBeGreaterThanOrEqual(4);
    off(bench);
    expect(back(await plan(1), HINGES)).toEqual(HINGES);
  });
});

describe('no exclusions, no pins', () => {
  it('the plan is the same with the flag on and off', { timeout: 120_000 }, async () => {
    for (const equipmentProfile of [undefined, HOME]) {
      for (const day of [0, 1]) {
        user({ equipmentProfile });
        localStorage.removeItem('_devFlags');
        const on = await plan(day);
        off();
        expect(await plan(day)).toEqual(on);
      }
    }
  });
});

describe('a painful lift', () => {
  it('leaves the plan when it has no usable substitute and others remain', async () => {
    const [first] = (await plan(0)).filter((n) => groupOf(n) === 'spate');
    pin(first!);
    const names = await plan(0);
    expect(back(names, [first!])).toEqual([]);
    expect(names.some((n) => groupOf(n) === 'spate')).toBe(true);
    off();
    expect(await plan(0)).toContain(first);
  });

  it('the variant he trains does not bring it back', () => {
    const day = (i: number) => MONDAY - (i + 1) * 7 * DAY;
    localStorage.setItem('logs', JSON.stringify([0, 1, 2].map((i) => ({ ex: 'Romanian Deadlift', w: 100, reps: 8, ts: day(i), date: new Date(day(i)).toISOString().slice(0, 10) }))));
    const swap = () => onUsedVariants([{ name: 'DB Romanian Deadlift' }], () => false)[0]!.name;
    expect(swap()).toBe('Romanian Deadlift');
    pin('Romanian Deadlift');
    expect(swap()).toBe('DB Romanian Deadlift');
  });
});

describe('the station of his gym', () => {
  const gym = (equivalents: Record<string, string>) => localStorage.setItem('dp-gyms', JSON.stringify({
    activeId: 'g', gyms: { g: { id: 'g', name: 'G', stacks: {}, equivalents } },
  }));

  it('is no target when he excluded it, or when it hurts', async () => {
    const row = (await plan(0)).find((n) => groupOf(n) === 'spate')!;
    const STATION = 'Chest-Supported Row';
    gym({ [row]: STATION });
    expect(await plan(0)).toContain(STATION);
    setMissingEquipmentExercises([STATION]);
    expect(await plan(0)).not.toContain(STATION);
    setMissingEquipmentExercises([]);
    pin(STATION);
    expect(await plan(0)).not.toContain(STATION);
    off();
    expect(await plan(0)).toContain(STATION);
  });

  it('is no target when he refuses the movement', async () => {
    const SQUAT = 'Barbell Back Squat (High Bar)';
    user({ refusedPatterns: ['squat'] });
    const press = (await plan(1)).find((n) => groupOf(n) === 'picioare-quads')!;
    gym({ [press]: SQUAT });
    expect(await plan(1)).toContain(press);
    off();
    expect(await plan(1)).toContain(SQUAT);
  });

  it('a target that is not allowed leaves the name as it was', () => {
    gym({ 'T-Bar Row Machine': 'Chest-Supported Row' });
    expect(onGymStations([{ name: 'T-Bar Row Machine' }], () => false)[0]!.name).toBe('T-Bar Row Machine');
    expect(onGymStations([{ name: 'T-Bar Row Machine' }])[0]!.name).toBe('Chest-Supported Row');
  });
});

describe('swaps and running sessions', () => {
  const FROM = 'Seated Leg Curl';
  const others = () => ofGroup(groupOf(FROM)!).filter((n) => n !== FROM);
  const rows = () => resolveSwapPickList(FROM, 0).rows.map((r) => r.engineName);

  it('everything else excluded: an empty sheet that names the group', () => {
    setMissingEquipmentExercises(others());
    const list = resolveSwapPickList(FROM, 0);
    expect(list.rows).toEqual([]);
    expect(list.muscleGroup).not.toBe('');
  });

  it('the first rows excluded: the next good ones take their place', () => {
    const first = rows();
    setMissingEquipmentExercises(first);
    const next = rows();
    expect(back(next, first)).toEqual([]);
    expect(next.length).toBeGreaterThan(0);
  });

  it('a painful lift is not offered', () => {
    const [first] = rows();
    pin(first!);
    expect(rows()).not.toContain(first);
  });

  it('the repeat left by a swap stays rather than bring one back', () => {
    setMissingEquipmentExercises(others());
    const list = [buildSwappedExercise(FROM, 0, ''), buildSwappedExercise(FROM, 1, '')];
    expect(back(dedupQueueAfterSwap(list, 0, FROM).map((e) => e.engineName ?? e.name), others())).toEqual([]);
  });

  it('a shared session drops the slot instead', () => {
    const live = { host: 'h', hostName: 'Ana', title: 'W', startedAt: 1, exercises: [FROM, 'Leg Press'].map((engineName) => ({ engineName, sets: 3 })) };
    const names = () => composeLivePlan(live).exercises.map((e) => e.engineName);
    expect(names()).toEqual([FROM, 'Leg Press']);
    setMissingEquipmentExercises([FROM, ...others()]);
    expect(names()).toEqual(['Leg Press']);
    setMissingEquipmentExercises([]);
    pin(FROM);
    expect(names()).not.toContain(FROM);
  });

  it('a running session ends the excluded lift at the sets he logged', () => {
    setMissingEquipmentExercises([FROM, ...others()]);
    const list = [buildSwappedExercise(FROM, 0, '', 3), buildSwappedExercise('Leg Press', 1, '', 3)];
    expect(sessionListUnderLimits(list, {}).map((e) => e.sets)).toEqual([0, 3]);
    expect(sessionListUnderLimits(list, { 0: [{}] }).map((e) => e.sets)).toEqual([1, 3]);
  });
});
