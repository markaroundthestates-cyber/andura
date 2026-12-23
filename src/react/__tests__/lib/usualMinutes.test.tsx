// dp_time_per_day_v1 (founder 2026-12-23, idea 154): the usual minutes of a weekday - who wins, which days
// count, what the settings and the time screen show, and how the setting travels between devices.
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AUTH_STORAGE_KEYS } from '../../../auth.js';
import { setLocale } from '../../../i18n/index.js';
import { dropOldPick, needsBesideWeek, pickedMinutes, pickToday, withUsualMinutes } from '../../lib/pickedTime';
import { planFingerprint } from '../../lib/planCache';
import { resetInMemoryStores } from '../../lib/resetStores';
import { __resetStoreSyncForTest, hydrateStoresFromCloud } from '../../lib/storeSync';
import { SettingsProfile } from '../../routes/screens/cont/SettingsProfile';
import { TimeBudget } from '../../routes/screens/antrenor/TimeBudget';
import { useOnboardingStore, type UsualMinutes } from '../../stores/onboardingStore';
import { useScheduleStore, weekStartIso, type WeekDays } from '../../stores/scheduleStore';
import { useWorkoutStore } from '../../stores/workoutStore';

const at = (day: number, h = 18): Date => new Date(2026, 8, 7 + day, h); // Monday 7 Sep 2026
const week = (...training: number[]): WeekDays =>
  Array.from({ length: 7 }, (_, i) => (training.includes(i) ? 'training' : 'rest')) as unknown as WeekDays;
const usual = (m: UsualMinutes | null): void => useOnboardingStore.getState().setField('usualMinutes', m);
const stored = (): number | null => useWorkoutStore.getState().sessionTimeBudgetMin;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(at(1)); // Tuesday
  resetInMemoryStores();
  localStorage.clear();
  setLocale('ro');
  useOnboardingStore.setState((s) => ({
    data: { ...s.data, age: 36, sex: 'm', goal: 'masa', frequency: '4', experience: 'intermediar', weight: 82, height: 179 },
    completed: true, completedAt: at(0).getTime(),
  }));
  useScheduleStore.setState({ weekStartISO: weekStartIso(), days: week(1, 3, 5) });
  usual({ tue: 45, sat: 90 });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('which minutes a day is built for', () => {
  it('its own; a day without a setting has no limit', () => {
    expect([1, 3, 5].map((d) => pickedMinutes(at(d)))).toEqual([45, null, 90]);
  });

  it('what is picked today wins, "no limit" too, and only today', () => {
    pickToday(60);
    expect([pickedMinutes(), pickedMinutes(at(5)), pickedMinutes(at(8))]).toEqual([60, 90, 45]);
    pickToday(null);
    expect([pickedMinutes(), pickedMinutes(at(5)), pickedMinutes(at(8))]).toEqual([null, 90, 45]);
    vi.setSystemTime(at(8));
    expect(pickedMinutes()).toBe(45);
    dropOldPick();
    expect(stored()).toBeNull();
  });

  it('the minutes stay with the weekday when the training day moves, and wait there', () => {
    useScheduleStore.setState({ days: week(2, 3, 5) }); // Tuesday -> Wednesday
    expect([1, 2, 5].map((d) => pickedMinutes(at(d)))).toEqual([null, null, 90]);
    useScheduleStore.setState({ days: week(1, 3, 5) });
    expect(pickedMinutes(at(1))).toBe(45);
  });

  it('a session that runs past midnight keeps the minutes of the day it started on', () => {
    useWorkoutStore.setState({ sessionStart: at(1, 23).getTime() });
    vi.setSystemTime(at(2, 0));
    expect(pickedMinutes()).toBe(45);
  });

  it('flag off: only the pick counts', () => {
    localStorage.setItem('_devFlags', JSON.stringify({ dp_time_per_day_v1: false }));
    expect(pickedMinutes()).toBeNull();
  });

  it('nothing set: "no limit" is stored as before', () => {
    usual(null);
    pickToday(null);
    expect(stored()).toBeNull();
  });

  it('the plans are made again when the setting changes', () => {
    const before = planFingerprint();
    usual({ tue: 45, sat: 60 });
    expect(planFingerprint()).not.toBe(before);
  });
});

describe('what a day takes over from the others', () => {
  const minimums = { piept: 10, biceps: 8, gambe: 8 };
  const planned = { 1: [{ name: 'Flat Chest Press Machine', sets: 3 }], 5: [{ name: 'Flat Chest Press Machine', sets: 4 }, { name: 'Cable Curl', sets: 3 }] };
  it('the minimum less what is logged, or planned where nothing is logged', () => {
    expect(needsBesideWeek({ minimums, planned, logged: {}, today: 3 })).toEqual({ piept: 3, biceps: 5, gambe: 8 });
    expect(needsBesideWeek({ minimums, planned, logged: { 1: { gambe: 8 } }, today: 3 })).toEqual({ piept: 6, biceps: 5 });
  });
});

describe('the setting', () => {
  const profile = (): void => { render(<MemoryRouter><SettingsProfile /></MemoryRouter>); };

  it('one line, then one row for each training day, saved with the profile', () => {
    profile();
    expect(screen.getByTestId('profile-usual-time')).toHaveTextContent('Cat timp ai de obicei');
    expect(screen.getByTestId('profile-usual-time-summary')).toHaveTextContent('Mar 45 · Sam 90');
    expect(screen.queryByTestId('profile-usual-time-days')).toBeNull();
    fireEvent.click(screen.getByTestId('profile-usual-time'));
    expect(screen.getAllByRole('combobox', { name: /^(Luni|Marti|Miercuri|Joi|Vineri|Sambata|Duminica)$/ })).toHaveLength(3);
    fireEvent.change(screen.getByLabelText('Joi'), { target: { value: '60' } });
    fireEvent.change(screen.getByLabelText('Sambata'), { target: { value: '' } });
    fireEvent.click(screen.getByTestId('settings-profile-save'));
    expect(useOnboardingStore.getState().data.usualMinutes).toEqual({ tue: 45, thu: 60 });
  });

  it('nothing set says "no limit"; classes only has no such row', () => {
    usual(null);
    profile();
    expect(screen.getByTestId('profile-usual-time-summary')).toHaveTextContent('Fara limita');
    fireEvent.change(screen.getByTestId('profile-training-type-select'), { target: { value: 'aerobic' } });
    expect(screen.queryByTestId('profile-usual-time')).toBeNull();
  });

  it('the last limit taken off leaves nothing', () => {
    expect(withUsualMinutes({ tue: 45 }, 1, null)).toBeNull();
    expect(withUsualMinutes(null, 5, 90)).toEqual({ sat: 90 });
  });

  it('the time screen opens on it, and "no limit" there is for today', () => {
    render(<MemoryRouter><TimeBudget /></MemoryRouter>);
    expect(screen.getByTestId('time-chip-45')).toHaveAttribute('data-selected', 'true');
    fireEvent.click(screen.getByTestId('time-chip-nolimit'));
    expect(screen.getByTestId('time-chip-nolimit')).toHaveAttribute('data-selected', 'true');
    expect(pickedMinutes()).toBeNull();
    expect(useOnboardingStore.getState().data.usualMinutes).toEqual({ tue: 45, sat: 90 });
  });
});

describe('kept, synced, cleared', () => {
  const cloud = (data: Record<string, unknown>, stamp: number, completedAt = stamp): void => {
    localStorage.setItem(AUTH_STORAGE_KEYS.uid, 'usual-1');
    localStorage.setItem(AUTH_STORAGE_KEYS.idToken, 'fake');
    localStorage.setItem(AUTH_STORAGE_KEYS.expiry, String(Date.now() + 3600000));
    __resetStoreSyncForTest();
    vi.stubGlobal('fetch', vi.fn(async (url: string) => ({
      ok: true,
      json: async () => (url.includes('/wv2/onboarding') ? { data: { data, completed: true, completedAt, fieldTs: { usualMinutes: stamp } }, updatedAt: stamp } : null),
    })));
  };
  const rest = { age: 36, sex: 'm', goal: 'masa', frequency: '4', experience: 'intermediar', weight: 82, height: 179 };

  it('is in the saved profile, and a restart reads it back', async () => {
    const saved = localStorage.getItem('wv2-onboarding-store')!;
    useOnboardingStore.getState().reset();
    localStorage.setItem('wv2-onboarding-store', saved);
    await useOnboardingStore.persist.rehydrate();
    expect(pickedMinutes()).toBe(45);
  });

  it('comes back after signing in again, and the newer change wins', async () => {
    useOnboardingStore.getState().reset();
    cloud({ ...rest, usualMinutes: { tue: 30 } }, at(1).getTime());
    await hydrateStoresFromCloud();
    expect(pickedMinutes()).toBe(30);
    vi.setSystemTime(at(1, 19));
    usual({ tue: 60 });
    await hydrateStoresFromCloud();
    expect(pickedMinutes()).toBe(60);
  });

  it('taken off on the other device (the cloud drops the empty value): gone here too', async () => {
    cloud(rest, at(1, 20).getTime());
    await hydrateStoresFromCloud();
    expect(pickedMinutes()).toBeNull();
  });

  it('a profile changed later by an app that does not know it: the setting stays', async () => {
    cloud({ ...rest, goal: 'forta' }, 0, at(1, 20).getTime());
    await hydrateStoresFromCloud();
    expect(useOnboardingStore.getState().data.goal).toBe('forta');
    expect(pickedMinutes()).toBe(45);
  });

  it('another account starts without it', () => {
    resetInMemoryStores();
    expect(useOnboardingStore.getState().data.usualMinutes).toBeUndefined();
  });
});
