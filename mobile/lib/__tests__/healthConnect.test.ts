// Health Connect import on synthetic records: which day a record belongs to, every page
// read, mirrored records counted once, late-logged meals, and whose account it fills.
const mockRead = jest.fn();
jest.mock('react-native-health-connect', () => ({
  SdkAvailabilityStatus: { SDK_AVAILABLE: 3 },
  getSdkStatus: jest.fn(async () => 3),
  initialize: jest.fn(async () => true),
  getGrantedPermissions: jest.fn(async () => [
    { accessType: 'read', recordType: 'Weight' },
    { accessType: 'read', recordType: 'Nutrition' },
  ]),
  requestPermission: jest.fn(async () => [
    { accessType: 'read', recordType: 'Weight' },
    { accessType: 'read', recordType: 'Nutrition' },
  ]),
  readRecords: (...a: unknown[]) => mockRead(...a),
}));

import { Platform } from 'react-native';
import { getGrantedPermissions } from 'react-native-health-connect';
import { syncHealthConnect } from '../healthConnect';
import { useProgresStore } from '../../../src/react/stores/progresStore';
import { useNutritionStore } from '../../../src/react/stores/nutritionStore';
import { useMetabolicStore } from '../../../src/react/stores/metabolicStore';
import { AUTH_STORAGE_KEYS } from '../../../src/auth.js';

type Rec = Record<string, unknown>;
let weight: Rec[] = [];
let food: Rec[] = [];

function signInAs(uid: string | null): void {
  if (uid === null) {
    localStorage.removeItem(AUTH_STORAGE_KEYS.uid);
    localStorage.removeItem(AUTH_STORAGE_KEYS.idToken);
    return;
  }
  localStorage.setItem(AUTH_STORAGE_KEYS.uid, uid);
  localStorage.setItem(AUTH_STORAGE_KEYS.idToken, 'synthetic');
  localStorage.setItem(AUTH_STORAGE_KEYS.expiry, String(Date.now() + 3_600_000));
}

const pad = (n: number): string => String(n).padStart(2, '0');
/** Local midnight `n` days ago, plus hours. */
function at(daysAgo: number, h = 0, min = 0): Date {
  const n = new Date();
  return new Date(n.getFullYear(), n.getMonth(), n.getDate() - daysAgo, h, min);
}
const iso = (d: Date): string => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const meal = (start: Date, kcal: number, dataOrigin = 'com.food.one', extra: Rec = {}): Rec => ({
  startTime: start.toISOString(),
  endTime: new Date(start.getTime() + 60_000).toISOString(),
  energy: { inKilocalories: kcal },
  metadata: { dataOrigin },
  ...extra,
});
const scale = (when: Date, kg: number, extra: Rec = {}): Rec => ({ time: when.toISOString(), weight: { inKilograms: kg }, ...extra });
const kcalOf = (day: string): number | null | undefined => useNutritionStore.getState().getDaily(day)?.kcal;

let os: { restore: () => void };
beforeEach(() => {
  os = jest.replaceProperty(Platform, 'OS', 'android') as unknown as { restore: () => void };
  localStorage.clear();
  useProgresStore.getState().reset();
  useNutritionStore.getState().reset();
  useMetabolicStore.getState().reset();
  weight = [];
  food = [];
  mockRead.mockReset();
  mockRead.mockImplementation(async (type: string) => ({ records: type === 'Weight' ? weight : food }));
  signInAs('uid-A');
  // A turned the import on with the Health button (it claims the phone's data).
  localStorage.setItem('health-connect-owner', 'uid-A');
});
afterEach(() => os.restore());

it('the same import repeated, also in parallel, changes nothing', async () => {
  weight = [scale(at(1, 7), 77.4)];
  food = [meal(at(1, 13), 700), meal(at(1, 19), 600)];
  await Promise.all([syncHealthConnect(), syncHealthConnect(), syncHealthConnect()]);
  const w = useProgresStore.getState().weightLog;
  const m = useNutritionStore.getState().dailyLog;
  expect(w).toHaveLength(1);
  expect(m).toHaveLength(1);
  expect(m[0]?.kcal).toBe(1300);
  await syncHealthConnect();
  expect(useProgresStore.getState().weightLog).toBe(w);
  expect(useNutritionStore.getState().dailyLog).toBe(m);
});

it('a record keeps the day it was made on after the phone changes time zone', async () => {
  // 23:30 local on the day, written 10 h west of here: the phone's own clock says next day.
  const local = -new Date().getTimezoneOffset() * 60;
  const there = local - 10 * 3600;
  const zone = { id: 'x', totalSeconds: there };
  const inst = new Date(at(3, 23, 30).getTime() + 10 * 3_600_000);
  weight = [scale(inst, 78, { zoneOffset: zone })];
  food = [meal(inst, 500, 'com.food.one', { startZoneOffset: zone, endZoneOffset: zone })];
  await syncHealthConnect();
  expect(useProgresStore.getState().weightLog.map((e) => e.date)).toEqual([iso(at(3))]);
  expect(kcalOf(iso(at(3)))).toBe(500);
});

it('a whole-day record ending at the next midnight belongs to its own day', async () => {
  food = [meal(at(2), 2100, 'com.food.one', { endTime: at(1).toISOString() })];
  await syncHealthConnect();
  expect(kcalOf(iso(at(2)))).toBe(2100);
  expect(kcalOf(iso(at(1)))).toBeUndefined();
});

it('reads every page', async () => {
  mockRead.mockImplementation(async (type: string, o: { pageToken?: string }) => {
    if (type === 'Weight') return { records: [] };
    return o.pageToken === 'p2'
      ? { records: [meal(at(1, 20), 900)] }
      : { records: [meal(at(1, 12), 800)], pageToken: 'p2' };
  });
  await syncHealthConnect();
  expect(kcalOf(iso(at(1)))).toBe(1700);
});

it('the same meal mirrored by a second app counts once; two equal meals in one app count twice', async () => {
  food = [
    meal(at(1, 12), 650, 'com.food.one'), meal(at(1, 12), 650, 'com.mirror.two'),
    meal(at(2, 12), 100, 'com.food.one'), meal(at(2, 12), 100, 'com.food.one'),
  ];
  await syncHealthConnect();
  expect(kcalOf(iso(at(1)))).toBe(650);
  expect(kcalOf(iso(at(2)))).toBe(200);
});

it('two food apps on one day: the one with more kcal gives the whole day, never the sum', async () => {
  food = [
    meal(at(1, 8), 420, 'com.food.one'), meal(at(1, 13), 780, 'com.food.one'), meal(at(1, 20), 690, 'com.food.one'),
    meal(at(1, 13, 5), 780, 'com.food.two'), meal(at(1, 19), 540, 'com.food.two'),
    // The other way round the day before, one lunch mirrored to the minute.
    meal(at(2, 13), 650, 'com.food.one'),
    meal(at(2, 13), 650, 'com.food.two'), meal(at(2, 20), 1100, 'com.food.two'),
  ];
  await syncHealthConnect();
  expect(kcalOf(iso(at(1)))).toBe(1890);
  expect(kcalOf(iso(at(2)))).toBe(1750);
  // The second app catches up later: the day moves to it whole.
  food.push(meal(at(1, 21), 900, 'com.food.two'));
  await syncHealthConnect();
  expect(kcalOf(iso(at(1)))).toBe(2220);
});

it('an absurd total from one app does not hide the other one', async () => {
  food = [meal(at(1, 13), 1950, 'com.food.one'), meal(at(1, 13), 195_000, 'com.food.two')];
  await syncHealthConnect();
  expect(kcalOf(iso(at(1)))).toBe(1950);
});

it('the kcal a sealed metabolic forecast read stay as they were; a missing day is still filled', async () => {
  food = [meal(at(1, 13), 1800), meal(at(3, 13), 1700)];
  await syncHealthConnect();
  const origin = iso(at(2));
  const forecast = { id: `${origin}|p1`, createdAt: 1, origin, protocol: 1, model: 'v2.1', regime: 'STABLE' as const };
  useMetabolicStore.setState({ forecasts: [forecast] });
  food.push(meal(at(1, 19), 2300, 'com.food.two'), meal(at(3, 19), 2300, 'com.food.two'), meal(at(4, 19), 2100, 'com.food.two'));
  await syncHealthConnect();
  expect(kcalOf(iso(at(3)))).toBe(1700);
  expect(kcalOf(iso(at(4)))).toBe(2100);
  expect(kcalOf(iso(at(1)))).toBe(2300);
  // A window no forecast could be made for used no food.
  useMetabolicStore.setState({ forecasts: [{ ...forecast, skipped: 'short' }] });
  await syncHealthConnect();
  expect(kcalOf(iso(at(3)))).toBe(2300);
});

it('a meal logged late for a finished day still reaches Andura; a manual value never moves', async () => {
  food = [meal(at(1, 13), 700), meal(at(2, 13), 700)];
  await syncHealthConnect();
  useNutritionStore.getState().setDailyKcal(iso(at(2)), 1800);
  food.push(meal(at(1, 20), 800), meal(at(2, 20), 800));
  await syncHealthConnect();
  expect(kcalOf(iso(at(1)))).toBe(1500);
  expect(kcalOf(iso(at(2)))).toBe(1800);
  // The source losing records (permission, reinstall) never shrinks a day.
  food = [meal(at(1, 13), 700)];
  await syncHealthConnect();
  expect(kcalOf(iso(at(1)))).toBe(1500);
});

it('a weight the app itself would refuse is not imported', async () => {
  weight = [scale(at(1, 7), 3.2), scale(at(2, 7), 400), scale(at(3, 7), 77)];
  await syncHealthConnect();
  expect(useProgresStore.getState().weightLog.map((e) => e.kg)).toEqual([77]);
});

it('only one of the two permissions: the automatic import brings that one; none = denied', async () => {
  weight = [scale(at(1, 7), 77)];
  food = [meal(at(1, 13), 700)];
  (getGrantedPermissions as jest.Mock).mockResolvedValueOnce([]);
  expect(await syncHealthConnect()).toEqual({ ok: false, reason: 'denied' });
  (getGrantedPermissions as jest.Mock).mockResolvedValueOnce([{ accessType: 'read', recordType: 'Nutrition' }]);
  expect(await syncHealthConnect()).toMatchObject({ ok: true, addedKcal: 1, addedWeight: 0 });
  expect(useProgresStore.getState().weightLog).toEqual([]);
});

describe('one phone, two accounts', () => {
  beforeEach(() => { weight = [scale(at(1, 7), 77.4)]; food = [meal(at(1, 13), 700)]; });

  it('the phone owner\'s health data never fills the next account on its own', async () => {
    await syncHealthConnect();
    expect(useProgresStore.getState().weightLog).toHaveLength(1);
    signInAs(null);
    useProgresStore.getState().reset();
    useNutritionStore.getState().reset();
    await syncHealthConnect(); // signed out: nobody's account
    expect(useProgresStore.getState().weightLog).toEqual([]);
    signInAs('uid-B');
    await syncHealthConnect();
    expect(useProgresStore.getState().weightLog).toEqual([]);
    expect(useNutritionStore.getState().dailyLog).toEqual([]);
    // B taps the Health button: his choice.
    await syncHealthConnect({ requestIfMissing: true });
    expect(useProgresStore.getState().weightLog).toHaveLength(1);
    await syncHealthConnect();
    expect(useProgresStore.getState().weightLog).toHaveLength(1);
  });

  it('a phone updated from an APK without the owner key: only the Health button claims its data', async () => {
    localStorage.removeItem('health-connect-owner');
    await syncHealthConnect();
    expect(useProgresStore.getState().weightLog).toEqual([]);
    await syncHealthConnect({ requestIfMissing: true });
    expect(useProgresStore.getState().weightLog).toHaveLength(1);
    expect(localStorage.getItem('health-connect-owner')).toBe('uid-A');
  });

  it('A\'s read still in flight while B signs in is dropped', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    mockRead.mockImplementation(async (type: string) => { await gate; return { records: type === 'Weight' ? weight : food }; });
    const run = syncHealthConnect();
    await new Promise((r) => setTimeout(r, 0));
    signInAs('uid-B');
    release();
    await run;
    expect(useProgresStore.getState().weightLog).toEqual([]);
    expect(useNutritionStore.getState().dailyLog).toEqual([]);
  });
});

it('a day keeps its first weigh-in, whatever order the scale syncs in (audit 12-21)', async () => {
  weight = [scale(at(1, 21), 81.3)];
  await syncHealthConnect();
  weight.push(scale(at(1, 7), 80));
  await syncHealthConnect();
  expect(useProgresStore.getState().weightLog.find((e) => e.date === iso(at(1)))?.kg).toBe(80);
});
