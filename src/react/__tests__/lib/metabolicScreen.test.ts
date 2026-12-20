// Metabolic screen: which of the five messages, from the real stores. Synthetic values.
import { beforeEach, describe, expect, it } from 'vitest';
import { isMetabolicScreenOn, readMetabolicView } from '../../lib/metabolicScreen';
import { buildMetabolicBlock } from '../../lib/desktopFeedMetabolic';
import { useProgresStore } from '../../stores/progresStore';
import { useNutritionStore } from '../../stores/nutritionStore';
import { localKey } from '../../lib/useSessionsByDate';

const NOW = new Date(2026, 11, 20, 14, 5).getTime();
const day = (back: number) => localKey(new Date(2026, 11, 20 - back, 9).getTime());
const ALL = ['metabolic_screen_v1', 'metabolic_clean_input_v1', 'metabolic_honest_status_v1'];
const flags = (...on: string[]) => localStorage.setItem('_devFlags', JSON.stringify(Object.fromEntries(ALL.map((f) => [f, on.includes(f)]))));

/** Logs from `from` days ago to `to` days ago, a weigh-in every `every` days. */
function seed(from: number, to = 0, every = 2): void {
  const weightLog = [];
  const dailyLog = [];
  for (let b = from; b >= to; b--) {
    const ts = NOW - b * 86_400_000;
    if (b % every === 0) weightLog.push({ date: day(b), kg: Math.round((78.3 + b * 0.04 + 0.3 * Math.sin(b * 1.9)) * 10) / 10, ts });
    dailyLog.push({ dateISO: day(b), kcal: 1870 + ((b * 41) % 190), protein: 165, ts });
  }
  useProgresStore.setState({ weightLog } as never);
  useNutritionStore.setState({ dailyLog } as never);
}

beforeEach(() => {
  localStorage.clear();
  useProgresStore.getState().reset();
  useNutritionStore.getState().reset();
  flags(...ALL);
});

describe('metabolic screen', () => {
  it('on by default (D188); any one flag off hides it', () => {
    expect(isMetabolicScreenOn()).toBe(true);
    for (const missing of ALL) {
      flags(...ALL.filter((f) => f !== missing));
      expect(isMetabolicScreenOn()).toBe(false);
    }
    localStorage.clear();
    expect(isMetabolicScreenOn()).toBe(true);
  });

  it('new account, then part way: says exactly what is left', () => {
    expect(readMetabolicView(NOW)).toEqual({ kind: 'need', foodDays: 14, weighIns: 6, heldDate: null });
    seed(9);
    // 9 closed days (today is still open), weigh-ins on days 8, 6, 4, 2, 0.
    expect(readMetabolicView(NOW)).toEqual({ kind: 'need', foodDays: 5, weighIns: 1, heldDate: null });
  });

  it('enough data: the feed number rounded to 10, inside its range', () => {
    seed(60);
    const v = readMetabolicView(NOW);
    if (v.kind !== 'estimate') throw new Error(v.kind);
    expect(v.kcal).toBe(Math.round(buildMetabolicBlock(NOW).today!.maintenance! / 10) * 10);
    expect(v.range!.lo).toBeLessThan(v.kcal);
    expect(v.range!.hi).toBeGreaterThan(v.kcal);
    expect([v.weighIns, v.foodDays]).toEqual([14, 28]);
  });

  it('food log stopped → paused; a month with too few weigh-ins → thin', () => {
    seed(80, 20);
    expect(readMetabolicView(NOW).kind).toBe('paused');
    seed(80);
    useProgresStore.setState((st) => ({ weightLog: st.weightLog.filter((w) => w.date < day(27) || w.date === day(4)) }));
    expect(readMetabolicView(NOW).kind).toBe('thin');
  });

  it('a declared change → adjusting with the last stable number; a slip is named', () => {
    seed(60);
    useProgresStore.setState((st) => ({ weightLog: st.weightLog.map((w) => (w.date === day(6) ? { ...w, kg: 87.1 } : w)) }));
    expect(readMetabolicView(NOW).heldDate).toBe(day(6));
    useNutritionStore.getState().addMetabolicEvent(day(2), 'reverse_start');
    const v = readMetabolicView(NOW);
    if (v.kind !== 'adjusting') throw new Error(v.kind);
    expect(v.last?.date).toBe(day(3));
    expect(v.last!.kcal % 10).toBe(0);
  });
});
