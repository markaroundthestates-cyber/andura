// dp_hard_load_follow_v1 (founder 2026-12-22) — asked 80 kg, he managed 72.5 hard, and the next
// session asked for 80 again: the best of his last three sessions lifted the load back up.
import { describe, it, expect, beforeEach } from 'vitest';
import { workedAfterHard, holdWorkedLoad } from '../dp/failedLoad.js';
import { DEV_FLAGS_KEY } from '../../util/featureFlags.js';
import { DP } from '../dp.js';
import { DB } from '../../db.js';
import { upsertGym, setActiveGym } from '../dp/gymProfile.js';

const DAY = 86400000;
const NOW = Date.parse('2026-12-20T18:00:00Z');
const EX = 'Flat Chest Press Machine';
/** One session `d` days ago; sets are [kg, reps, rpe, asked kg], newest-first rows. */
const day = (/** @type {number} */ d, /** @type {number[][]} */ sets, extra = {}) => sets.map(([w, reps, rpe, rk], k) => ({
  ex: EX, w, kg: w, reps: String(reps), rpe, ...(rk ? { rk } : {}), set: k + 1, ts: NOW - d * DAY + k * 180000, session: NOW - d * DAY, g: 'home', ...extra,
})).reverse();
const good = [...day(6, [[80, 9, 7.5, 80], [80, 8, 7.5, 80], [80, 8, 7.5, 80]]), ...day(10, [[80, 8, 7.5, 80], [80, 8, 7.5, 80]])];
const short = [[72.5, 8, 8.5, 80], [72.5, 8, 8.5, 72.5]];

describe('workedAfterHard', () => {
  const load = (/** @type {any[]} */ rows) => workedAfterHard(rows, 8);
  it('hard and lighter than asked: the load he worked with', () => {
    expect(load([...day(2, short), ...good])).toBe(72.5);
  });
  it('the asked load failed first: the one he could do after it', () => {
    expect(load([...day(2, [[80, 4, 8.5, 80], [72.5, 8, 8.5, 72.5]]), ...good])).toBe(72.5);
  });
  it('the heaviest hard set counts, not the lighter ones after it', () => {
    expect(load([...day(2, [[60, 5, 8.5], [50, 6, 7.5], [40, 10, 7.5]]), ...good])).toBe(60);
  });
  it('still the limit after the lighter load was asked and was hard again', () => {
    expect(load([...day(2, [[72.5, 9, 8.5, 72.5], [72.5, 8, 8.5, 72.5]]), ...day(4, short), ...good])).toBe(72.5);
  });
  it.each([
    ['a heavier try of his own that failed', [[80, 9, 7.5, 80], [100, 3, 8.5, 80], [80, 8, 7.5, 80]]],
    ['a warm-up set alone', [[40, 12, 8.5, 80]]],
    ['a hard back-off after the asked load', [[80, 8, 7.5, 80], [65, 12, 8.5, 80]]],
    ['a lighter load rated easy, the last set hard', [[72.5, 10, 6.5, 80], [72.5, 9, 8.5, 80]]],
    ['a lighter load rated just right', [[72.5, 10, 7.5, 80], [72.5, 9, 7.5, 80]]],
    ['the asked load done hard for the reps', [[80, 9, 8.5, 80], [80, 8, 8.5, 80]]],
  ])('no limit: %s', (_n, sets) => {
    expect(load([...day(2, sets), ...good])).toBe(0);
  });
  it('one mistyped set does not move it down', () => {
    expect(load([...day(2, [[80, 8, 8.5, 80], [8, 8, 8.5, 80]]), ...good])).toBe(0);
  });
  it('a hard session at the other gym says nothing about this machine', () => {
    upsertGym({ id: 'home', name: 'home', stacks: {} });
    upsertGym({ id: 'hotel', name: 'hotel', stacks: {} });
    setActiveGym('home');
    expect(load([...day(2, short, { g: 'hotel' }), ...good])).toBe(0);
  });
});

describe('dp_hard_load_follow_v1 in the recommendation', () => {
  const rec = () => DP.getSmartRecommendation(EX, 85, null, NOW, null, [], { sex: 'm' });
  const off = () => localStorage.setItem(DEV_FLAGS_KEY, JSON.stringify({ dp_hard_load_follow_v1: false }));
  beforeEach(() => {
    localStorage.clear();
    upsertGym({ id: 'home', name: 'home', stacks: { machine_plates: [50, 57.5, 65, 72.5, 80, 87.5] } });
    setActiveGym('home');
    DB.set('logs', [...day(2, short), ...good]);
  });
  it('comes down to what he lifted, never under it', () => {
    expect(rec()).toMatchObject({ kg: 72.5, repsTarget: 8, status: 'CONSOLIDATE', progressionNote: 'Ultima sesiune a fost grea · ramanem la 72.5 kg si tintim 8 reps.' });
  });
  it('flag off: back over the load he just missed', () => {
    off();
    expect(rec().kg).toBeGreaterThanOrEqual(80);
  });
  it('a load between two pins goes to the pin above it, not under what he lifted', () => {
    const pins = [50, 65, 75, 80];
    const result = { kg: 80, repsTarget: 8, status: 'CONSOLIDATE' };
    const prev = (/** @type {number} */ k) => pins.filter((p) => p < k).pop() ?? k;
    holdWorkedLoad(result, [...day(2, [[70, 8, 8.5, 80], [70, 7, 8.5, 80]]), ...good], { rMin: 8, rMax: 12, prev });
    expect(result.kg).toBe(75);
  });
  it('the strength goal band does not lift it back', () => {
    const r = DP.getSmartRecommendation(EX, 85, null, NOW, null, [], { sex: 'm', repRangeModifier: [3, 6], intensityCorridor: { floor: 0.8, ceiling: 0.9 } });
    expect(r.kg).toBe(72.5);
  });
  it('once it is no longer hard he climbs back', () => {
    DB.set('logs', [...day(1, [[72.5, 10, 7.5, 72.5], [72.5, 10, 7.5, 72.5]]), ...day(3, short), ...good]);
    expect(rec().kg).toBeGreaterThan(72.5);
  });
  it('the range filled at that load earns the next pin', () => {
    DB.set('logs', [...day(2, [[72.5, 12, 8.5, 80], [72.5, 12, 8.5, 80], [72.5, 12, 8.5, 80]]), ...good]);
    expect(rec().kg).toBe(80);
  });
});
