// ══ PROGRES NUMBERS — audit 12-21 on the founder's dump ═════════════════════════
// Values from the real account (progaudit1221 probe): Leg Press Calf Raise sets with a
// 180 x 12 calibration probe, Cable Triceps Pushdown Rope rows with 27/32 kg probes and
// 18 x 10 seven weeks ago.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../../lib/engineWrappers.nutrition', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  resolveEnergyMagnitude: vi.fn(() => null),
}));

import { resolveEnergyMagnitude } from '../../lib/engineWrappers.nutrition';
import { readStrengthForecasts } from '../../lib/goalForecast';
import { getCutStrengthDecline, getPatternsBanner } from '../../lib/engineWrappers';
import { DB } from '../../../db.js';
import { useWorkoutStore } from '../../stores/workoutStore';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { useProgresStore } from '../../stores/progresStore';

const NOW = new Date(2026, 11, 21, 12).getTime();
const DAY = 86_400_000;

type Row = { ex: string; w: number; reps: number; ts: number; calibration?: boolean };

/** One history session per day of rows, plus the durable log rows (where the flag lives). */
function seed(rows: Row[]): void {
  const byDay = new Map<number, Row[]>();
  for (const r of rows) {
    const k = Math.floor(r.ts / DAY);
    byDay.set(k, [...(byDay.get(k) ?? []), r]);
  }
  const sessions = [...byDay.values()].map((rs) => ({
    ts: Math.min(...rs.map((r) => r.ts)),
    title: 's',
    meta: '',
    exercises: [{ exerciseName: rs[0]!.ex, engineName: rs[0]!.ex, sets: rs.map((r) => ({ kg: r.w, reps: r.reps, timestamp: r.ts })) }],
  }));
  useWorkoutStore.setState({ sessionsHistory: sessions } as never);
  DB.set('logs', rows.map((r) => ({ ex: r.ex, w: r.w, reps: String(r.reps), ts: r.ts, ...(r.calibration ? { calibration: true } : {}) })));
}

const CALF = 'Leg Press Calf Raise';
const calfRows: Row[] = [
  { ex: CALF, w: 150, reps: 12, ts: 1791525180000 },
  { ex: CALF, w: 150, reps: 12, ts: 1791525300000 },
  { ex: CALF, w: 150, reps: 12, ts: 1792735200000 },
  { ex: CALF, w: 150, reps: 11, ts: 1794127571953 },
  { ex: CALF, w: 150, reps: 8, ts: 1794127712271 },
  { ex: CALF, w: 150, reps: 11, ts: 1794646029708, calibration: true },
  { ex: CALF, w: 180, reps: 12, ts: 1794646347923, calibration: true },
  { ex: CALF, w: 180, reps: 8, ts: 1794986287656 },
  { ex: CALF, w: 180, reps: 8, ts: 1794986299591 },
  { ex: CALF, w: 175, reps: 10, ts: 1795590751510 },
  { ex: CALF, w: 175, reps: 11, ts: 1795590859583 },
  { ex: CALF, w: 170, reps: 10, ts: 1796370071757 },
  { ex: CALF, w: 170, reps: 10, ts: 1796370262904 },
];

function setWeight(kg: number): void {
  useProgresStore.setState({ weightLog: [{ kg, date: '2026-12-18', ts: NOW - 3 * DAY }] } as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  useOnboardingStore.getState().reset();
  useProgresStore.getState().reset();
  useWorkoutStore.setState({ sessionsHistory: [] } as never);
  DB.set('logs', []);
  vi.mocked(resolveEnergyMagnitude).mockReturnValue(null);
});
afterEach(() => {
  vi.useRealTimers();
});

describe('Home line "strength has not gone up" (audit R5-171..175)', () => {
  /** One set of 10 a week for each load, the last one `ago` days before NOW. */
  const weekly = (ex: string, loads: number[], ago = 2, gap = 7): Row[] =>
    loads.map((w, i) => ({ ex, w, reps: 10, ts: NOW - (ago + gap * (loads.length - 1 - i)) * DAY }));
  const line = (rows: Row[], on = true): string | undefined => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
    seed(rows);
    DB.set('_devFlags', { patterns_stagnation_recent_v1: on });
    return getPatternsBanner()[0]?.text;
  };
  const press = weekly('Leg Press', [180, 185, 190, 195], 4); // `seed` keeps one lift per day

  it('an accessory dropped six months ago, flat for its last weeks, says nothing today', () => {
    const rows = [...weekly('Cable Lateral Raise', [14, 14, 14, 14], 180), ...press];
    expect(line(rows, false)).toBeTruthy();
    expect(line(rows)).toBeUndefined();
  });

  it('three appearances a month apart are not weeks in a row', () => {
    const rows = [...weekly('Cable Row', [50, 50, 50], 2, 30), ...press];
    expect(line(rows, false)).toBeTruthy();
    expect(line(rows)).toBeUndefined();
  });

  it('two lighter weeks after a break (-15% each) are no plateau', () => {
    const rows = weekly('Cable Row', [68, 58, 49]);
    expect(line(rows, false)).toBeTruthy();
    expect(line(rows)).toBeUndefined();
  });

  it('+0.9% a week adds up: 111 to 117 kg in six weeks is progress', () => {
    const rows = weekly('Leg Press', [111, 112, 113, 114, 115, 116, 117]);
    expect(line(rows, false)).toBeTruthy();
    expect(line(rows)).toBeUndefined();
  });

  it('a lift he trains now, flat for three weeks, is still named', () => {
    expect(line([...weekly('Cable Row', [50, 50, 50, 50]), ...press])).toMatch(/3/);
  });
});

describe('strength forecast — the active phase decides the cut', () => {
  it('goal auto on a CUT (target below current) → cut hold, no gain promised', () => {
    useOnboardingStore.getState().setField('goal', 'auto');
    setWeight(78);
    useProgresStore.setState({ targetObiectiv: { weightKg: 75, month: null } } as never);
    seed(calfRows);
    const f = readStrengthForecasts(NOW).find((x) => x.name === CALF)!;
    expect(f.framing).toBe('cut-hold');
    expect(f.projectedOneRm).toBe(f.currentOneRm);
  });

  it('goal slabire with a MAINTENANCE override → not a cut, no cut framing', () => {
    useOnboardingStore.getState().setField('goal', 'slabire');
    localStorage.setItem('phase-override', JSON.stringify('MAINTENANCE'));
    setWeight(78);
    seed(calfRows);
    const f = readStrengthForecasts(NOW).find((x) => x.name === CALF)!;
    expect(f.framing).toBeUndefined();
  });
});

describe('strength forecast — a calibration probe is no working set', () => {
  it('Leg Press Calf Raise: 1RM from 175 x 11 (239.2), not the 180 x 12 probe (252)', () => {
    useOnboardingStore.getState().setField('goal', 'masa');
    seed(calfRows);
    const f = readStrengthForecasts(NOW).find((x) => x.name === CALF)!;
    expect(f.currentOneRm).toBe(239.2);
  });
});

describe('cut decline line — recent, calendar weeks, no probes', () => {
  const PUSH = 'Cable Triceps Pushdown Rope';
  beforeEach(() => {
    vi.mocked(resolveEnergyMagnitude).mockReturnValue({ phase: 'CUT', severity: 0.51 } as never);
  });

  it('a lift last trained 7 weeks ago says nothing (was "-33% in 2 wks")', () => {
    seed([
      { ex: PUSH, w: 32, reps: 6, ts: 1790004677167, calibration: true },
      { ex: PUSH, w: 27, reps: 9, ts: 1790004773143, calibration: true },
      { ex: PUSH, w: 32, reps: 7, ts: 1791267687403 },
      { ex: PUSH, w: 27, reps: 8, ts: 1791267806513 },
      { ex: PUSH, w: 18, reps: 10, ts: 1793603310000 },
      { ex: PUSH, w: 18, reps: 10, ts: 1793603430000 },
    ]);
    expect(getCutStrengthDecline(NOW)).toBeNull();
  });

  it('weeks are calendar weeks between the weeks compared (W46 → W50 = 4)', () => {
    const at = (iso: string, i: number) => new Date(`${iso}T18:00:00`).getTime() + i * 60_000;
    seed([
      { ex: PUSH, w: 32, reps: 6, ts: at('2026-11-10', 0) },
      { ex: PUSH, w: 27, reps: 9, ts: at('2026-11-10', 1) },
      { ex: PUSH, w: 32, reps: 7, ts: at('2026-11-17', 0) },
      { ex: PUSH, w: 27, reps: 8, ts: at('2026-11-17', 1) },
      { ex: PUSH, w: 18, reps: 10, ts: at('2026-12-08', 0) },
      { ex: PUSH, w: 18, reps: 10, ts: at('2026-12-08', 1) },
    ]);
    expect(getCutStrengthDecline(NOW)).toEqual({ lift: expect.any(String), pct: 33, weeks: 4 });
  });

  it('a calibration week is not the start of a decline', () => {
    const at = (iso: string, i: number) => new Date(`${iso}T18:00:00`).getTime() + i * 60_000;
    seed([
      { ex: PUSH, w: 32, reps: 6, ts: at('2026-12-01', 0), calibration: true },
      { ex: PUSH, w: 27, reps: 9, ts: at('2026-12-01', 1), calibration: true },
      { ex: PUSH, w: 32, reps: 7, ts: at('2026-12-08', 0) },
      { ex: PUSH, w: 27, reps: 8, ts: at('2026-12-08', 1) },
      { ex: PUSH, w: 18, reps: 10, ts: at('2026-12-15', 0) },
      { ex: PUSH, w: 18, reps: 10, ts: at('2026-12-15', 1) },
    ]);
    expect(getCutStrengthDecline(NOW)).toBeNull();
  });
});
