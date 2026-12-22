// dp_opener_set_v1 (founder 2026-11-17: his partner's Andura "ii recomanda mereu maxim").
// Real Lat Pulldown sessions from the partner's account: he opens at 52 and climbs.
import { describe, it, expect } from 'vitest';
import { openerFrom, setShapeFrom } from '../opener.js';

const DAY = 86_400_000;
const T = 1_794_897_848_097; // 2026-11-17
/** @param {number[][]} sessions oldest → newest, each [w, reps] in set order */
const rows = (sessions) => sessions.flatMap((sets, s) => sets.map(([w, reps], i) => ({
  ex: 'Lat Pulldown', w, reps: String(reps), rpe: 7.5,
  session: T - (sessions.length - s) * 3 * DAY, ts: T - (sessions.length - s) * 3 * DAY + i * 180_000,
})));
const BAILIB = [45, 52, 59, 66, 73, 79];
const snap = (kg) => BAILIB.reduce((b, r) => (Math.abs(r - kg) < Math.abs(b - kg) ? r : b), BAILIB[0]);

describe('openerFrom', () => {
  it('his partner climbs 52 → 66 / 52 → 73 → set 1 at 52 x 9 before 66', () => {
    const lat = rows([
      [[52, 9], [59, 9], [66, 7]],
      [[52, 9], [73, 5]],
      [[52, 11], [59, 7], [59, 6], [66, 7]],
    ]);
    expect(openerFrom(lat, 66, snap)).toEqual({ kg: 52, reps: 9 });
  });

  it('straight sets (the founder at 52 x 4) → no opener', () => {
    const lat = rows([[[45, 8], [45, 9]], [[52, 8], [52, 9]], [[52, 8], [52, 8], [52, 8], [52, 7]]]);
    expect(openerFrom(lat, 52, snap)).toBeNull();
  });

  it('opening heaviest then backing off → no opener', () => {
    const lat = rows([[[66, 8], [59, 9]], [[66, 8], [59, 8], [59, 8]], [[66, 7], [59, 9]]]);
    expect(openerFrom(lat, 66, snap)).toBeNull();
  });

  it('one climbing session out of three is not a habit', () => {
    const lat = rows([[[52, 9], [66, 7]], [[66, 8], [66, 8]], [[66, 8], [66, 7]]]);
    expect(openerFrom(lat, 66, snap)).toBeNull();
  });

  it('a single session is not enough', () => {
    expect(openerFrom(rows([[[52, 9], [66, 7]]]), 66, snap)).toBeNull();
  });

  it('an opener that snaps onto the target is dropped', () => {
    const lat = rows([[[62, 9], [66, 7]], [[62, 9], [66, 7]]]);
    expect(openerFrom(lat, 66, snap)).toBeNull();
  });
});

// dp_set_shape_v1 — the whole shape, real sessions from the partner's account.

describe('setShapeFrom', () => {
  it('Lat Pulldown climbs to the last set: 52 → 59 → 66', () => {
    const lat = rows([
      [[52, 9], [59, 9], [66, 7]],
      [[52, 9], [73, 5]],
      [[52, 11], [59, 7], [59, 6], [66, 7]],
    ]);
    expect(setShapeFrom(lat, 66, 6, 3, snap).map((s) => s.kg)).toEqual([52, 59, 66]);
  });

  it('Chest-Supported Row: a top set then a back-off (70 → 80 → 70)', () => {
    const R = [50, 60, 70, 80, 90];
    const s = (kg) => R.reduce((b, r) => (Math.abs(r - kg) < Math.abs(b - kg) ? r : b), R[0]);
    const row = rows([[[70, 7], [70, 9]], [[70, 11], [90, 7], [80, 8]], [[60, 13], [70, 9], [70, 9], [60, 13]]]);
    expect(setShapeFrom(row, 80, 8, 3, s)).toEqual([{ kg: 70, reps: 11 }, { kg: 80, reps: 8 }, { kg: 70, reps: 9 }]);
  });

  // dp_shape_keeps_top_v1 (audit R5-041/044)
  describe('one set is always the target', () => {
    const R = [50, 55, 60, 65, 70, 75, 80, 85, 90];
    const s = (kg) => R.reduce((b, r) => (Math.abs(r - kg) < Math.abs(b - kg) ? r : b), R[0]);
    const kgs = (hist, n, keepTop) => setShapeFrom(rows(hist), 80, 8, n, s, { keepTop }).map((x) => x.kg);

    it('60/80/65 on two sets: 60 then 80 (was 60 then 65)', () => {
      const hist = [[[60, 12], [80, 8], [65, 10]], [[60, 12], [80, 8], [65, 10]]];
      expect(kgs(hist, 2, false)).toEqual([60, 65]);
      expect(kgs(hist, 2, true)).toEqual([60, 80]);
      expect(kgs(hist, 3, true)).toEqual([60, 80, 65]);
    });

    it('50/80/70/70 on two or three sets keeps the opener and the top', () => {
      const hist = [[[50, 12], [80, 8], [70, 9], [70, 8]], [[50, 12], [80, 8], [70, 9], [70, 8]]];
      expect(kgs(hist, 3, false)).toEqual([50, 70, 70]);
      expect(kgs(hist, 3, true)).toEqual([50, 80, 70]);
      expect(kgs(hist, 2, true)).toEqual([50, 80]);
    });

    it('the top first, second and last in three sessions: still one set of it', () => {
      const hist = [[[80, 8], [70, 9], [70, 8]], [[70, 9], [80, 8], [70, 8]], [[70, 9], [70, 8], [80, 8]]];
      expect(kgs(hist, 3, false)).toEqual([70, 70, 70]);
      expect(kgs(hist, 3, true)).toEqual([70, 80, 70]);
    });
  });

  it('the reps are the ones he did at that load (dp_shape_reps_at_load_v1, audit R5-043)', () => {
    const s = (kg) => Math.round(kg / 10) * 10;
    const lat = rows([[[50, 15], [80, 8], [80, 8]], [[70, 6], [80, 8], [80, 8]]]);
    const first = (repsAtLoad) => setShapeFrom(lat, 80, 8, 3, s, { repsAtLoad })[0];
    expect(first(false)).toEqual({ kg: 70, reps: 15 });
    expect(first(true)).toEqual({ kg: 70, reps: 6 });
    // Real Chest-Supported Row sessions: the load he did twice keeps its own reps.
    const row = rows([[[70, 7], [70, 9]], [[70, 11], [90, 7], [80, 8]], [[60, 13], [70, 9], [70, 9], [60, 13]]]);
    expect(setShapeFrom(row, 80, 8, 3, s, { repsAtLoad: true })).toEqual([{ kg: 70, reps: 11 }, { kg: 80, reps: 8 }, { kg: 70, reps: 9 }]);
  });

  it('straight sets → null (the founder\'s 52 x 4)', () => {
    const lat = rows([[[45, 8], [45, 9]], [[52, 8], [52, 9]], [[52, 8], [52, 8], [52, 8], [52, 7]]]);
    expect(setShapeFrom(lat, 52, 9, 4, snap)).toBeNull();
  });

  it('one odd session out of two does not shape the week (upper middle)', () => {
    const lat = rows([[[52, 9], [66, 7]], [[66, 8], [66, 8]]]);
    expect(setShapeFrom(lat, 66, 6, 2, snap)).toBeNull();
  });
});
