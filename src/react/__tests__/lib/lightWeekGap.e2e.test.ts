// dp_deload_no_chain_v1 (founder 2026-12-22) — one light week at a time: a reactive deload
// cancels the scheduled one beside it, and none starts in the week after a light one.
// Real plan path; block weeks count from Monday 2026-11-23 (4th week: Dec 14-20).

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { composePlannedWorkoutToday } from '../../lib/scheduleAdapterAggregate';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { useWorkoutStore } from '../../stores/workoutStore';
import { __resetClockForTest, __setClockForTest } from '../../../engine/clock.js';
import { lightWeekGap } from '../../../engine/deload/lightWeekGap.js';

type Day = { d: string; light?: boolean; red?: boolean };
const at = (d: string) => new Date(`${d}T10:00:00`);
const normal = (...days: string[]): Day[] => days.map((d) => ({ d }));
const light = (...days: string[]): Day[] => days.map((d) => ({ d, light: true, red: true }));
const red = (...days: string[]): Day[] => days.map((d) => ({ d, red: true }));
const WEEKS_1_2 = normal('2026-11-23', '2026-11-25', '2026-11-27', '2026-11-30', '2026-12-02', '2026-12-04');

async function plan(on: boolean, history: Day[], today: string) {
  localStorage.clear();
  __setClockForTest(at(today).getTime());
  localStorage.setItem('_devFlags', JSON.stringify({ dp_deload_no_chain_v1: on }));
  const sessionsHistory = history.map(({ d, light: l, red: r }) => ({
    title: 'Sesiune', meta: '', ts: at(d).getTime(), sets: 15, durationMin: 55, volumeKg: 5000, exercises: [],
    energyEmoji: r ? 'red' : 'green', energy: r ? 'red' : 'green', energyUserReported: true, ...(l ? { deload: true } : {}),
  })).sort((a, b) => a.ts - b.ts);
  useWorkoutStore.setState({ history: {}, sessionsHistory: sessionsHistory as never, lastSession: null });
  useOnboardingStore.setState({
    data: { age: 30, sex: 'm', goal: 'masa', frequency: '3', experience: 'intermediar', weight: 80, height: 180,
      trainingType: 'gym', focusPreset: 'balanced', focusPresetPickedAt: null } as never,
    completed: true, completedAt: at('2026-11-22').getTime(),
  });
  return (await composePlannedWorkoutToday(at(today)))!;
}
const kind = async (on: boolean, h: Day[], today: string) => (await plan(on, h, today)).deloadKind ?? null;

describe('dp_deload_no_chain_v1', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => __resetClockForTest());

  it('fatigue deload from Wednesday of week 3: its week ends, the scheduled one does not follow', async () => {
    const h = [...WEEKS_1_2, ...normal('2026-12-07'), ...light('2026-12-09', '2026-12-11')];
    expect(await kind(true, h, '2026-12-14')).not.toBeNull();
    const later = [...h, ...light('2026-12-14')];
    expect(await kind(false, later, '2026-12-16')).not.toBeNull();
    expect(await kind(true, later, '2026-12-16')).toBeNull();
    expect(await kind(true, [...later, ...red('2026-12-16')], '2026-12-18')).toBeNull();
  });

  it('the scheduled week is not followed by a fatigue deload read from its own sessions', async () => {
    const h = [...WEEKS_1_2, ...normal('2026-12-07', '2026-12-09', '2026-12-11'), ...light('2026-12-14', '2026-12-16', '2026-12-18')];
    expect(await kind(false, h, '2026-12-21')).toBe('reactive');
    expect(await kind(true, h, '2026-12-21')).toBeNull();
  });

  it('three tired sessions two weeks after a light week still deload', async () => {
    const h = [...WEEKS_1_2, ...normal('2026-12-07', '2026-12-09', '2026-12-11'), ...light('2026-12-14', '2026-12-16', '2026-12-18'),
      ...normal('2026-12-21'), ...red('2026-12-23', '2026-12-25', '2026-12-28')];
    expect(await kind(true, h, '2026-12-30')).toBe('reactive');
  });

  it('no deload behind → identical, the scheduled week included', async () => {
    const h = [...WEEKS_1_2, ...normal('2026-12-07', '2026-12-09', '2026-12-11')];
    expect(await kind(true, h, '2026-12-14')).toBe('scheduled');
    expect(await plan(true, h, '2026-12-14')).toEqual(await plan(false, h, '2026-12-14'));
    expect(await plan(true, WEEKS_1_2, '2026-12-07')).toEqual(await plan(false, WEEKS_1_2, '2026-12-07'));
  });
});

describe('dp_deload_after_week_off_v1', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => __resetClockForTest());

  it('the third week with no session at all: the scheduled light week after it is skipped', async () => {
    expect(await kind(true, WEEKS_1_2, '2026-12-14')).toBeNull();
  });
  it('one session in that week, or a missed day: the light week comes as planned', async () => {
    expect(await kind(true, [...WEEKS_1_2, ...normal('2026-12-07')], '2026-12-14')).toBe('scheduled');
    expect(await kind(true, [...WEEKS_1_2, ...normal('2026-12-07', '2026-12-11')], '2026-12-14')).toBe('scheduled');
  });
  it('and it stays skipped for the rest of that week', async () => {
    expect(await kind(true, [...WEEKS_1_2, ...normal('2026-12-14', '2026-12-16')], '2026-12-18')).toBeNull();
  });
});

describe('lightWeekGap', () => {
  const s = (d: string, deload?: boolean) => ({ ts: at(d).getTime(), ...(deload ? { deload } : {}) });
  const gap = (rows: ReturnType<typeof s>[], today: string, into: number) => lightWeekGap(rows, at(today).getTime(), into);

  it('one tired day, a normal session after it: the scheduled week next door is still cancelled', () => {
    expect(gap([s('2026-12-08', true), s('2026-12-10')], '2026-12-14', 0).skipScheduled).toBe(true);
  });
  it('a heavier day chosen inside the scheduled week does not cancel the rest of it', () => {
    expect(gap([s('2026-12-14', true), s('2026-12-16')], '2026-12-18', 4)).toEqual({ skipScheduled: false, holdReactive: false });
  });
  it('a light week a month ago changes nothing', () => {
    expect(gap([s('2026-11-16', true), s('2026-11-18', true), s('2026-12-07')], '2026-12-14', 0)).toEqual({ skipScheduled: false, holdReactive: false });
  });
});
