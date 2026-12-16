// dp_station_ladder_v1 + dp_disproved_set_v1 (founder 2026-12-11: "verifica pragurile de
// greutati la toate exercitiile mele... si la Dan... undeva sirul e rupt la el"). Every
// load below is from the two real accounts.
import { describe, it, expect, beforeEach } from 'vitest';
import { buildStationLadder, ladderNext, ladderPrev, ladderSnap } from '../stationLadder.js';
import { recentLoadsFromRows } from '../loggedRungs.js';
import { recentSessionRows } from '../baseLookback.js';
import { getNextWeight, getPrevWeight, getNextWeightGym, getPrevWeightGym, roundToEquipmentWeight } from '../../../config/weights.js';

const DAY = 86_400_000;
const T0 = 1_796_971_360_941; // 2026-12-11
/** One session per inner array, the first one `ago` days back, 3 days apart. */
const sessions = (ex, list, ago = 1) => list.flatMap((ws, i) => ws.map((w, j) => {
  const day = T0 - (ago + i * 3) * DAY;
  return { ex, w, reps: 10, rpe: 7.5, ts: day + j * 180_000, session: day };
}));
const MATRIX = [4.5, 9, 14, 18, 23, 27, 32, 36, 41, 45, 50, 54, 59, 64, 68, 73, 77, 82, 86, 91];
const BAILIB = [4.5, 11, 18, 25, 32, 39, 45, 52, 59, 66, 73, 79, 86];
const RACK = [8, 9, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 30];
const flags = (o) => localStorage.setItem('_devFlags', JSON.stringify(o));
const logs = (...r) => localStorage.setItem('logs', JSON.stringify(r.flat()));
const gym = () => localStorage.setItem('dp-gyms', JSON.stringify({
  activeId: 'g', gyms: { g: { id: 'g', name: 'MyGym Domnesti', stacks: { matrix_cable: MATRIX, bailib_stack: BAILIB, dumbbell: RACK } } },
}));
const ladder = (o) => localStorage.setItem('dp-equipment-ladder', JSON.stringify(o));
/** Every distinct load the app can show between `lo` and `hi`. */
const shown = (ex, lo, hi) => {
  const out = new Set();
  for (let w = lo; w <= hi; w += 0.5) out.add(roundToEquipmentWeight(w, ex));
  return [...out].sort((a, b) => a - b);
};

beforeEach(() => { localStorage.clear(); gym(); });

describe('rungs of another gym stay there (dp_gym_scoped_rungs_v1, Codex audit 12-15)', () => {
  const twoGyms = () => localStorage.setItem('dp-gyms', JSON.stringify({
    activeId: 'b',
    gyms: {
      a: { id: 'a', name: 'A', stacks: { bailib_stack: [35, 45, 55, 65] } },
      b: { id: 'b', name: 'B', stacks: { bailib_stack: [30, 40, 50, 60, 70] } },
    },
  }));

  it('45 done again and again at gym A is not a rung at gym B', () => {
    twoGyms();
    logs(sessions('Lat Pulldown', [[45, 45, 45], [45, 45, 45], [45, 45, 45]]).map((r) => ({ ...r, g: 'a' })));
    expect(getNextWeightGym(40, 'Lat Pulldown')).toBe(50);
    expect(getPrevWeightGym(50, 'Lat Pulldown')).toBe(40);
    expect(roundToEquipmentWeight(44, 'Lat Pulldown')).toBe(40);
    flags({ dp_gym_scoped_rungs_v1: false });
    expect(getNextWeightGym(40, 'Lat Pulldown')).toBe(45);
  });

  it('the loads logged at gym B stay its rungs', () => {
    twoGyms();
    logs(sessions('Lat Pulldown', [[45, 45, 45], [45, 45, 45], [45, 45, 45]]).map((r) => ({ ...r, g: 'b' })));
    expect(getNextWeightGym(40, 'Lat Pulldown')).toBe(45);
  });

  // Codex fix-review 12-16 ww #7 — gym A deleted, B is the only one left.
  const onlyB = () => localStorage.setItem('dp-gyms', JSON.stringify({
    activeId: 'b', gyms: { b: { id: 'b', name: 'B', stacks: { bailib_stack: [30, 40, 50, 60, 70] } } },
  }));

  it('gym A deleted: its 45 does not come back as a rung at B (dp_gym_deleted_rows_v1)', () => {
    onlyB();
    logs(sessions('Lat Pulldown', [[45, 45, 45], [45, 45, 45], [45, 45, 45]]).map((r) => ({ ...r, g: 'a' })));
    expect(getNextWeightGym(40, 'Lat Pulldown')).toBe(50);
    expect(roundToEquipmentWeight(44, 'Lat Pulldown')).toBe(40);
    flags({ dp_gym_deleted_rows_v1: false });
    expect(getNextWeightGym(40, 'Lat Pulldown')).toBe(45);
  });

  it('gym A deleted: rows logged before the gym tag stay B rungs', () => {
    onlyB();
    logs(sessions('Lat Pulldown', [[45, 45, 45], [45, 45, 45], [45, 45, 45]]));
    expect(getNextWeightGym(40, 'Lat Pulldown')).toBe(45);
  });

  it('gym A deleted: the fallback snap does not keep its 45 sacred', () => {
    onlyB();
    logs(sessions('Lat Pulldown', [[45, 45, 45], [45, 45, 45], [45, 45, 45]]).map((r) => ({ ...r, g: 'a' })));
    flags({ dp_station_ladder_v1: false }); // the station ladder steps aside → the fallback snap
    expect(roundToEquipmentWeight(45, 'Lat Pulldown')).not.toBe(45);
    flags({ dp_station_ladder_v1: false, dp_gym_deleted_rows_v1: false });
    expect(roundToEquipmentWeight(45, 'Lat Pulldown')).toBe(45);
  });
});

describe('one ladder per lift (dp_station_ladder_v1)', () => {
  it('Flat Chest Press on two machines (47/54/61 pins, 60/70/80 plates): no 1 kg line', () => {
    ladder({ 'Flat Chest Press Machine': { step: 1, n: 6 } });
    logs(sessions('Flat Chest Press Machine', [[47, 54, 61], [47, 54, 54], [60, 60, 60], [80, 80, 70]]));
    expect(shown('Flat Chest Press Machine', 47, 80)).toEqual([47, 54, 60, 70, 80]);
    flags({ dp_station_ladder_v1: false });
    expect(shown('Flat Chest Press Machine', 47, 80).length).toBeGreaterThan(15);
  });

  it('Leg Curl in lb pins: past 118 comes 127, not the generic 120', () => {
    logs(sessions('Leg Curl', [[82, 91, 82], [82, 91, 91], [100, 109], [109, 118, 118]]));
    expect(getNextWeight(118, 'Leg Curl')).toBe(127);
    expect(roundToEquipmentWeight(121, 'Leg Curl')).toBe(118);
    expect(getPrevWeight(82, 'Leg Curl')).toBe(73);
  });

  it('Machine Shoulder Press: an old-gym ladder (36 + 5k) puts no 46 / 56 / 66 between his loads', () => {
    ladder({ 'Machine Shoulder Press': { max: 100, min: 36, modalGaps: 2, n: 9, nDistinct: 9, step: 5 } });
    logs(sessions('Machine Shoulder Press', [[60, 60, 80, 60], [50, 50, 50], [60, 70, 60], [40, 40, 50]]));
    expect(shown('Machine Shoulder Press', 40, 80).filter((w) => w % 5 !== 0)).toEqual([]);
    expect(getNextWeight(80, 'Machine Shoulder Press')).toBe(90);
    flags({ dp_station_ladder_v1: false });
    expect(shown('Machine Shoulder Press', 40, 80)).toContain(46);
  });

  it('Cable Triceps Kickback Rope hangs on the pulley: 27 eases to 23, 32 climbs to 36', () => {
    logs(sessions('Cable Triceps Kickback Rope', [[27, 27], [23, 23], [32, 27]]));
    expect(getPrevWeightGym(27, 'Cable Triceps Kickback Rope')).toBe(23);
    expect(getNextWeightGym(32, 'Cable Triceps Kickback Rope')).toBe(36);
    flags({ dp_station_ladder_v1: false });
    expect(getPrevWeightGym(27, 'Cable Triceps Kickback Rope')).not.toBe(23);
  });

  it('Incline Barbell Bench 45 / 50 is a bar, not the cable tower: 50 climbs to 52.5', () => {
    logs(sessions('Incline Barbell Bench', [[50, 50, 50], [45, 45, 45]]));
    expect(getNextWeightGym(50, 'Incline Barbell Bench')).toBe(52.5);
    flags({ dp_station_ladder_v1: false });
    expect(getNextWeightGym(50, 'Incline Barbell Bench')).toBe(54);
  });

  it('Smith Incline 40 / 42: plates of 5 kg, not a 2 kg dumbbell line', () => {
    ladder({ 'Smith Incline Bench': { max: 42, min: 20, modalGaps: 2, n: 4, nDistinct: 4, step: 2 } });
    logs(sessions('Smith Incline Bench', [[40, 40, 40], [42, 42, 42]]));
    expect(shown('Smith Incline Bench', 30, 55)).toEqual([30, 35, 40, 42, 45, 50, 55]);
  });

  it('Behind-the-Back Cable Lateral 6 / 8 / 10: his own 2 kg steps, not the tower pins', () => {
    logs(sessions('Behind-the-Back Cable Lateral', [[6, 6, 6], [8, 8, 8], [10, 8, 6]]));
    expect(getNextWeightGym(6, 'Behind-the-Back Cable Lateral')).toBe(8);
    expect(getNextWeightGym(10, 'Behind-the-Back Cable Lateral')).toBe(12);
  });

  it('a load set once, half a rung from one he uses, is not a rung (61 next to 60)', () => {
    logs(sessions('Flat Chest Press Machine', [[60, 60], [70, 70], [61], [80, 80]]));
    expect(roundToEquipmentWeight(61, 'Flat Chest Press Machine')).toBe(60);
    // Half a kilo off a load he keeps using is that load (Y Raise: 6 x2, 5 once).
    logs(sessions('Y Raise', [[6, 6], [5]]));
    expect(roundToEquipmentWeight(5.5, 'Y Raise')).toBe(6);
  });

  it('the snap and the in-session steps land on the same rungs', () => {
    logs(
      sessions('Leg Extension', [[84, 84], [93, 93, 84], [111, 93], [111, 93]]),
      sessions('Seated Calf Raise Machine', [[45, 45], [100, 50], [100, 75, 95], [90, 70], [120, 90]]),
      sessions('Pec Deck / Cable Fly', [[46, 46], [50, 42], [50, 50], [57, 50], [70, 50]]),
      sessions('Lat Pulldown', [[45, 52], [52, 52, 45], [59, 52]]),
    );
    for (const ex of ['Leg Extension', 'Seated Calf Raise Machine', 'Pec Deck / Cable Fly', 'Lat Pulldown']) {
      for (const w of [45, 52, 70, 93]) {
        for (const r of [getNextWeightGym(w, ex), getPrevWeightGym(w, ex), getNextWeight(w, ex), getPrevWeight(w, ex)]) {
          expect(roundToEquipmentWeight(r, ex)).toBe(r);
        }
      }
    }
  });

  it('a load left behind stops being a rung (imported 26 kg rope sets, two months old)', () => {
    const ex = 'Cable Overhead Triceps Extension Rope';
    logs(sessions(ex, [[23, 23], [27, 27], [27, 32], [27, 27]]), sessions(ex, [[26, 26, 26], [22, 22]], 55));
    expect(roundToEquipmentWeight(26, ex)).toBe(27);
    flags({ dp_station_ladder_v1: false });
    expect(roundToEquipmentWeight(26, ex)).toBe(26);
  });

  it('a rarely done lift still reads the full window', () => {
    const rows = sessions('Triceps Press Machine', [[70, 80], [70, 80]], 60);
    expect(recentLoadsFromRows([...rows, ...sessions('Lat Pulldown', [[52]])], 'Triceps Press Machine').own).toEqual([70, 80]);
  });

  it('a back-off after one hard single does not erase the rung between (80 → 90, not 100)', () => {
    logs([
      ...sessions('Machine Shoulder Press', [[60, 60, 80], [50, 60, 70]]),
      { ex: 'Machine Shoulder Press', w: 100, reps: 1, rpe: 8.5, ts: T0 - 30 * DAY, session: T0 - 30 * DAY },
      { ex: 'Machine Shoulder Press', w: 60, reps: 8, rpe: 7.5, ts: T0 - 30 * DAY + 200_000, session: T0 - 30 * DAY },
    ]);
    expect(getNextWeightGym(80, 'Machine Shoulder Press')).toBe(90);
  });

  it('no logs and no gym → the older chain decides (byte-identical)', () => {
    localStorage.clear();
    const on = [17, 41.3, 88].map((w) => roundToEquipmentWeight(w, 'Leg Press'));
    flags({ dp_station_ladder_v1: false });
    expect([17, 41.3, 88].map((w) => roundToEquipmentWeight(w, 'Leg Press'))).toEqual(on);
  });

  it('a measured stack of a mapped station wins even over old-gym loads', () => {
    const l = buildStationLadder({ own: [20, 30], used: [], stack: BAILIB, stackIsGuess: false, grid: [] });
    expect(l?.rungs).toEqual(BAILIB);
    expect(ladderNext(/** @type {any} */ (l), 86)).toBe(86); // the machine has no higher pin
    expect(ladderPrev(/** @type {any} */ (l), 4.5)).toBe(4.5);
    expect(ladderSnap(/** @type {any} */ (l), 55.5)).toBe(52); // a tie → the lighter
  });
});

describe('a lone set he never came near again is not capacity (dp_disproved_set_v1)', () => {
  // Dan, DB Hammer Curl Standing, newest first: the 27 x 13 of 12-02 is a cable pin.
  const s = (day, w, reps, n = 0) => ({ ex: 'DB Hammer Curl Standing', w, reps, rpe: 7.5, ts: Date.UTC(2026, 11, day, 7) + n });
  const real = [s(8, 20, 5, 1), s(8, 20, 4), s(5, 18, 7, 1), s(5, 20, 4), s(2, 16, 13, 2), s(2, 18, 11, 1), s(2, 27, 13)];

  it('the 27 x 13 stops counting once he trains the lift again', () => {
    expect(recentSessionRows(real).map((r) => r.w)).not.toContain(27);
    flags({ dp_disproved_set_v1: false });
    expect(recentSessionRows(real).map((r) => r.w)).toContain(27);
  });

  it('a real top set (a few percent up) stays', () => {
    const rows = [s(8, 18, 9), s(8, 18, 8, 1), s(5, 18, 9), s(5, 20, 9, 1), s(2, 18, 9)];
    expect(recentSessionRows(rows).map((r) => r.w)).toContain(20);
  });

  it('two sets at the new load are a jump, not a slip', () => {
    const rows = [s(8, 20, 8), s(5, 27, 13), s(5, 27, 12, 1), s(2, 18, 9), s(2, 18, 9, 1), s(2, 18, 8, 2)];
    expect(recentSessionRows(rows).filter((r) => r.w === 27)).toHaveLength(2);
  });

  // 12-15 (dp_lone_set_unconfirmed_v1, founder: 'pana nu are dovezi clare') the newest lone
  // set is held too, until repeated — dp/__tests__/baseLookback.test.js. Without it:
  it('flag OFF: the newest session is never disproved', () => {
    localStorage.setItem('_devFlags', JSON.stringify({ dp_lone_set_unconfirmed_v1: false }));
    try {
      const rows = [s(8, 27, 13), s(5, 18, 9), s(5, 18, 9, 1), s(2, 18, 8), s(2, 18, 8, 1)];
      expect(recentSessionRows(rows).map((r) => r.w)).toContain(27);
    } finally {
      localStorage.removeItem('_devFlags');
    }
  });
});
