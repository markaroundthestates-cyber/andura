// dp_zero_reps_v1 — 0 reps confirmed: a clearly lighter pin now, the load out of the next
// sessions until he earns it, and nothing that counts reps ever sees the try.
import { describe, it, expect, beforeEach } from 'vitest';
import { DP } from '../dp.js';
import { DB } from '../../db.js';
import { getPrevWeightGym } from '../../config/weights.js';
import { dropZeroTries, lighterAfterZero, recordZeroTry, startBelowZero, zeroAtLightest, zeroTries, ZERO_TRIES_KEY } from '../dp/zeroTry.js';
import { SYNC_KEYS, NAME_KEYED_SYNC_KEYS, LWW_SYNC_KEYS, encodeNameKeyed, decodeNameKeyed } from '../../firebase.js';
import { USER_DATA_KEYS } from '../../util/dataRegistry.js';
import { purgeDeletedSessionLogs } from '../../react/stores/workoutStore.logic';

const DAY = 86400000;
const now = Date.now();
const LIFT = 'Lat Pulldown';
const flags = (over = {}) => localStorage.setItem('_devFlags', JSON.stringify(over));
const row = (daysAgo, set, w, reps, rpe = 7.5, ex = LIFT) => {
  const ts = now - daysAgo * DAY + set * 180000;
  return { ex, w, kg: w, set: `S${set}`, sets: 1, reps: String(reps), rpe, ts, session: now - daysAgo * DAY, date: new Date(ts).toISOString().slice(0, 10) };
};
const rec = (ex = LIFT) => DP.getSmartRecommendation(ex, 80, null, now, null, [], {});
const prev = (ex) => (kg) => getPrevWeightGym(kg, ex);

beforeEach(() => { localStorage.clear(); flags(); });

describe('right after the zero', () => {
  it.each([['Lat Pulldown', 60, 10], ['DB Lateral Raise', 12, 12], ['Barbell Curl', 40, 8], ['Leg Press', 180, 10]])(
    '%s %i kg x0 (asked %i): a real pin, 15-45%% lighter', (ex, kg, reps) => {
      const next = lighterAfterZero(kg, reps, prev(ex));
      expect(next).toBeLessThanOrEqual(kg * 0.85);
      expect(next).toBeGreaterThanOrEqual(kg * 0.55);
      expect(getPrevWeightGym(next + 0.01, ex)).toBe(next); // on the ladder
    });

  it('the lightest pin stays', () => expect(lighterAfterZero(5, 10, () => 5)).toBe(5));
});

describe('the next session', () => {
  const before = [row(9, 0, 60, 8), row(9, 1, 60, 8), row(5, 0, 60, 9), row(5, 1, 60, 9)];

  it('60 kg failed, then 41 kg x 10 twice: 60 does not come back yet', () => {
    const plain = [...before, row(2, 1, 41, 10), row(2, 2, 41, 10)];
    DB.set('logs', plain);
    recordZeroTry(LIFT, 60, now - 2 * DAY);
    const hold = rec();
    expect(hold.kg).toBeLessThan(60);
    expect(hold.kg).toBeGreaterThanOrEqual(41);
    expect(hold.repsTarget).toBeGreaterThanOrEqual(6);
    flags({ dp_zero_reps_v1: false });
    expect(rec().kg).toBeGreaterThanOrEqual(60 - 0.25); // the evidence, nothing else, holds it
  });

  it('he walked away after the zero: the load it dropped to, not the failed one', () => {
    DB.set('logs', before);
    recordZeroTry(LIFT, 60, now - 2 * DAY);
    const r = rec();
    expect(r.kg).toBe(lighterAfterZero(60, r.repsTarget, prev(LIFT)));
    expect(r.progressionNote).toContain('60 kg a fost prea greu');
  });

  it('60 x 8 done again since, or the same day before a tired zero: back to normal', () => {
    DB.set('logs', [...before, row(1, 0, 60, 8), row(1, 1, 60, 8)]);
    const free = rec();
    recordZeroTry(LIFT, 60, now - 2 * DAY);
    expect(rec()).toEqual(free);
    localStorage.removeItem(ZERO_TRIES_KEY);
    recordZeroTry(LIFT, 60, now - DAY + 600000);
    expect(rec()).toEqual(free);
  });

  it('46 days later, or once his lighter sets say he can: the load is free again', () => {
    DB.set('logs', before);
    const free = rec();
    recordZeroTry(LIFT, 60, now - 46 * DAY);
    expect(rec()).toEqual(free);
    localStorage.removeItem(ZERO_TRIES_KEY);
    recordZeroTry(LIFT, 60, now - 20 * DAY); // 60 x 9 came later
    expect(rec()).toEqual(free);
  });

  it('a first load never lifted once is not offered again', () => {
    recordZeroTry('Barbell Curl', 30, now - 3 * DAY);
    expect(startBelowZero('Barbell Curl', 30, 10, prev('Barbell Curl'))).toBeLessThanOrEqual(25);
    expect(startBelowZero('Barbell Curl', 20, 10, prev('Barbell Curl'))).toBe(20);
  });
});

describe('0 on the lightest load', () => {
  const tryAt = (kg) => [{ ts: now - 3 * DAY, kg }];
  it('OHP: 20 kg is the bottom, 25 kg is not; four reps there later answer it, two do not', () => {
    expect(zeroAtLightest([], tryAt(20), now, prev('OHP'))).toBe(20);
    expect(zeroAtLightest([], tryAt(25), now, prev('OHP'))).toBe(0);
    expect(zeroAtLightest([row(1, 0, 20, 2, 10, 'OHP')], tryAt(20), now, prev('OHP'))).toBe(20);
    expect(zeroAtLightest([row(1, 0, 20, 5, 10, 'OHP')], tryAt(20), now, prev('OHP'))).toBe(0);
    expect(zeroAtLightest([], tryAt(20), now + 60 * DAY, prev('OHP'))).toBe(0);
  });
});

describe('it is not a set', () => {
  it('leaves the log, the last-set state and the strength estimate as they were', () => {
    DB.set('logs', [row(3, 0, 60, 8), row(3, 1, 60, 8)]);
    const seen = () => JSON.stringify([DB.get('logs'), DP.getState(LIFT), DP.getLogs(LIFT, 60), DP._bestE1RM(LIFT, 8)]);
    const was = seen();
    recordZeroTry(LIFT, 60, now);
    expect(seen()).toBe(was);
  });

  it('flag off: tries on the device are ignored', () => {
    recordZeroTry(LIFT, 60, now);
    flags({ dp_zero_reps_v1: false });
    expect(zeroTries(LIFT)).toEqual([]);
  });
});

describe('storage', () => {
  it('syncs by name, last write wins, and leaves with a full reset', () => {
    for (const list of [SYNC_KEYS, NAME_KEYED_SYNC_KEYS, LWW_SYNC_KEYS, USER_DATA_KEYS]) expect(list).toContain(ZERO_TRIES_KEY);
    recordZeroTry('Pec Deck / Cable Fly', 40, now);
    const map = DB.get(ZERO_TRIES_KEY);
    const cloud = encodeNameKeyed(map);
    expect(JSON.stringify(Object.keys(cloud[0]))).not.toContain('/');
    expect(decodeNameKeyed(JSON.parse(JSON.stringify(cloud)))).toEqual(map);
  });

  it('the undo takes only its own try; a deleted session takes the tries made in it', () => {
    recordZeroTry(LIFT, 60, now - DAY);
    recordZeroTry(LIFT, 55, now);
    dropZeroTries((z, ex) => ex === LIFT && z.ts === now);
    expect(zeroTries(LIFT).map((z) => z.kg)).toEqual([60]);
    recordZeroTry(LIFT, 50, now - 9 * DAY);
    const set = { kg: 41, reps: 10, rating: 'potrivit', timestamp: now - DAY + 120000 };
    purgeDeletedSessionLogs({ ts: now - DAY + 3600000, exercises: [{ exerciseId: 'a', exerciseName: LIFT, sets: [set] }] }, now - DAY + 3600000);
    expect(zeroTries(LIFT).map((z) => z.kg)).toEqual([50]);
  });
});
