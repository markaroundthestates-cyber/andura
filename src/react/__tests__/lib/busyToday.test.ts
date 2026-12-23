// "Ocupat" holds for the rest of the workout: the machine leaves the replacement list, the
// lifts on the same cable station go last, and nothing is hidden when nothing else is left.
import { beforeEach, describe, expect, it } from 'vitest';
import { freeFirst } from '../../lib/busyToday';
import { resolveSwapPickList, type SwapPickList } from '../../lib/substitution';
import { useWorkoutStore } from '../../stores/workoutStore';
import { noteBusy, stationOf, withdrawBusy } from '../../../engine/crowdedStations.js';

const START = Date.now() - 30 * 60_000;
const listFor = (lift: string) => freeFirst((without) => resolveSwapPickList(lift, 0, without, [], 3));
const names = (l: SwapPickList) => l.rows.map((r) => r.engineName);

beforeEach(() => {
  localStorage.clear();
  useWorkoutStore.setState({ ...useWorkoutStore.getInitialState(), sessionStart: START });
});

describe('replacement list after "Ocupat"', () => {
  it('nothing marked: the list is the usual one', () => {
    expect(listFor('Machine Chest Press')).toEqual(resolveSwapPickList('Machine Chest Press', 0, [], [], 3));
  });

  it('a machine marked busy today is not offered; the next best one takes its place', () => {
    const usual = names(listFor('Incline DB Press'));
    const busy = usual[0]!;
    noteBusy(busy);
    const now = names(listFor('Incline DB Press'));
    expect(now).not.toContain(busy);
    expect(now.length).toBeGreaterThanOrEqual(usual.length - 1);
    withdrawBusy(busy);
    expect(names(listFor('Incline DB Press'))).toEqual(usual);
  });

  it('a mark from before this workout does not count', () => {
    const usual = names(listFor('Incline DB Press'));
    noteBusy(usual[0]!, START - 60_000);
    expect(names(listFor('Incline DB Press'))).toEqual(usual);
  });

  it('the pulley is busy: free lifts first, the other pulley lifts last, one suggestion at the top', () => {
    const usual = names(listFor('Cable Triceps Pushdown Rope'));
    expect(usual.some((n) => stationOf(n) === 'pulley')).toBe(true);
    noteBusy('Cable Triceps Pushdown Rope');
    const list = listFor('Cable Triceps Pushdown Rope');
    const onPulley = names(list).map((n) => stationOf(n) === 'pulley');
    expect(onPulley[0]).toBe(false);
    expect(onPulley).toEqual([...onPulley].sort((a, b) => Number(a) - Number(b)));
    expect(onPulley).toContain(true);
    expect(list.rows.map((r) => r.prePick)).toEqual(list.rows.map((_, i) => i === 0));
  });

  it('nothing else left: the busy ones are still there to pick', () => {
    const only = resolveSwapPickList('Cable Triceps Pushdown Rope', 0, [], [], 3);
    const busy = only.rows[0]!;
    noteBusy(busy.engineName);
    const list = freeFirst((without) => ({ ...only, rows: without.includes(busy.engineName) ? [] : [busy] }));
    expect(names(list)).toEqual([busy.engineName]);
  });
});
