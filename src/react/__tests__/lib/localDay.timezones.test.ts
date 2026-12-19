// Audit 12-20 (point 3): the user's day and Monday, never the UTC ones. Runs in several
// time zones over the DST changes, New Year and 29 February.
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { tod, todTs } from '../../../db.js';
import { isoWeek } from '../../../util/isoWeek.js';
import { getWeekStartIso } from '../../../engine/schedule/scheduleAdapter/dateHelpers.js';
import { weekStartIso } from '../../stores/scheduleStore';
import { aerobicTodayIso, aerobicMinDateIso, countClassesThisWeek } from '../../stores/aerobicStore';
import { daysUntilTarget } from '../../lib/targetSafety';
import { mergeHealthDays } from '../../lib/healthInbox';
import { buildUserStateForPipeline } from '../../lib/scheduleAdapterAggregate.builder';
import { useWorkoutStore, nextStreak } from '../../stores/workoutStore';

const ZONES = ['Europe/Bucharest', 'America/New_York', 'Asia/Tokyo', 'Pacific/Auckland'];
const HOME_TZ = process.env.TZ;
const pad = (n: number) => String(n).padStart(2, '0');
/** Calendar day y-m-(d+n), by UTC arithmetic on the calendar numbers only. */
const day = (y: number, m: number, d: number, n = 0) => {
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
};
const DAYS: Array<[number, number, number]> = [
  [2026, 3, 28], [2026, 3, 29], [2026, 3, 30], [2026, 10, 24], [2026, 10, 25], [2026, 10, 26],
  [2026, 3, 8], [2026, 11, 1], [2026, 12, 31], [2027, 1, 1], [2027, 1, 3], [2027, 1, 4],
  [2028, 2, 28], [2028, 2, 29], [2028, 3, 1], [2024, 12, 30],
];

afterAll(() => {
  vi.useRealTimers();
  if (HOME_TZ === undefined) delete process.env.TZ; else process.env.TZ = HOME_TZ;
});

for (const zone of ZONES) {
  describe(zone, () => {
    beforeEach(() => { process.env.TZ = zone; vi.useRealTimers(); localStorage.clear(); });

    it('is really in that zone', () => {
      expect(new Intl.DateTimeFormat('en', { timeZoneName: 'long' }).resolvedOptions().timeZone).toBe(zone);
    });

    it('day keys and Mondays hold at every hour of the hard days', () => {
      for (const [y, m, d] of DAYS) {
        for (const [h, min] of [[0, 5], [1, 59], [4, 30], [12, 0], [23, 55]] as const) {
          const at = new Date(y, m - 1, d, h, min);
          const today = day(y, m, d);
          const monday = day(y, m, d, -((new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7));
          vi.useFakeTimers({ now: at, toFake: ['Date'] });
          const ctx = `${today} ${h}:${min}`;
          expect([tod(), todTs(at.getTime()), aerobicTodayIso()], ctx).toEqual([today, today, today]);
          expect([getWeekStartIso(at), weekStartIso(at)], ctx).toEqual([monday, monday]);
          expect(isoWeek(at.getTime()), ctx).toBe(isoWeek(new Date(`${monday}T12:00:00`)));
          expect(aerobicMinDateIso(at) < today, ctx).toBe(true);
          expect(countClassesThisWeek([monday, day(y, m, d, 7), day(y, m, d, -7)].map((date, i) => ({ date, ts: i, type: 'zumba' as const, minutes: 30, kcal: 1 })), at), ctx).toBe(1);
          expect(daysUntilTarget(day(y, m, d, 10), at), ctx).toBe(10);
          // Yesterday is a closed day, today is not.
          const inbox = mergeHealthDays({ [today]: { kg: 80 }, [day(y, m, d, -1)]: { kg: 81 } }, [], [], at);
          expect(inbox.weightLog.map((e) => e.date), ctx).toEqual([day(y, m, d, -1)]);
          vi.useRealTimers();
        }
      }
    });

    it('the week volume starts on the user\'s Monday at 00:00', () => {
      for (const now of [new Date(2026, 11, 7, 0, 30), new Date(2026, 11, 13, 20, 0), new Date(2026, 9, 25, 12, 0)]) {
        vi.useFakeTimers({ now, toFake: ['Date'] });
        const ws = (buildUserStateForPipeline() as unknown as { weekContext: { weekStartMs: number } }).weekContext.weekStartMs;
        const d = new Date(ws);
        expect([d.getDay(), d.getHours(), d.getMinutes()]).toEqual([1, 0, 0]);
        expect(ws).toBeLessThanOrEqual(now.getTime());
        vi.useRealTimers();
      }
    });
  });
}

describe('a session over midnight and a flight west keep the streak', () => {
  const MON_WED_FRI = [true, false, true, false, true, false, false];
  it('one calendar day back neither resets nor counts twice', () => {
    expect(nextStreak(6, '2026-12-08', '2026-12-07', MON_WED_FRI)).toBe(6);
    expect(nextStreak(6, '2026-12-08', '2026-12-06', MON_WED_FRI)).toBe(1);
  });
  it('incrementStreak keeps the later day', () => {
    process.env.TZ = 'Europe/Bucharest';
    useWorkoutStore.setState({ streak: 6, lastStreakDate: '2026-12-08' });
    useWorkoutStore.getState().incrementStreak(new Date(2026, 11, 7, 23, 0).getTime());
    expect(useWorkoutStore.getState()).toMatchObject({ streak: 6, lastStreakDate: '2026-12-08' });
  });
});
