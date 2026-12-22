// ══ SCALE ENERGY BALANCE — the deficit read off the scale ═══════════════════
// Founder 2026-12-14: "daca eu loghez in andura greutatea... si vede ca azi am 78 si
// in o saptamana 77... andura nu stie sa isi dea seama in ce deficit sunt mereu?"
// The energy balance needs no food log: what the scale loses per day × ~7700 kcal/kg
// IS the deficit. The planned deficit (goal + target + deadline) only says what the
// user meant to eat; this says what actually happened.
//
// The scale is noisy, so the trend is only trusted when it is real:
//   - a 6-week window, and none of the first 14 days after a phase change (a kcal
//     change moves 1-2 kg of water/glycogen that is not fat);
//   - at least 5 weigh-ins spanning 3+ weeks, the last one at most 14 days old (an
//     abandoned scale must not freeze an old trend);
//   - a weigh-in more than 10% off the window median is a logging slip (7.7 for 77);
//   - Theil-Sen slope (median of pairwise slopes), so one salty day moves nothing;
//   - a loss/gain faster than 1.5% of bodyweight per week is not physiology.
// Anything short of that → null, and the caller keeps the planned deficit. PURE.

export const KCAL_PER_KG = 7700;
export const SCALE_WINDOW_DAYS = 42;
export const SCALE_SETTLE_DAYS = 14;
export const SCALE_MIN_WEIGH_INS = 5;
export const SCALE_MIN_SPAN_DAYS = 21;
export const SCALE_MAX_AGE_DAYS = 14;
export const SCALE_OUTLIER_FRACTION = 0.1;
export const SCALE_MAX_WEEKLY_FRACTION = 0.015;

/** dp_scale_week_pairs_v1: two weigh-ins closer than this show water, not the trend. */
export const SCALE_MIN_PAIR_DAYS = 7;

const DAY_MS = 86400000;

function median(xs) {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * @param {ReadonlyArray<{ date: string, kg: number }>|null|undefined} weightLog
 * @param {{ nowMs: number, phaseChangeDate?: string|null, weekPairs?: boolean }} opts weekPairs = dp_scale_week_pairs_v1
 * @returns {{ kcalPerDay: number, weeks: number, weighIns: number } | null}
 *   kcalPerDay > 0 = deficit, < 0 = surplus; null = the scale cannot be trusted yet.
 */
export function scaleEnergyBalance(weightLog, { nowMs, phaseChangeDate = null, weekPairs = false }) {
  if (!Array.isArray(weightLog) || !Number.isFinite(nowMs)) return null;
  let start = nowMs - SCALE_WINDOW_DAYS * DAY_MS;
  const change = typeof phaseChangeDate === 'string' ? Date.parse(phaseChangeDate) : NaN;
  if (Number.isFinite(change)) start = Math.max(start, change + SCALE_SETTLE_DAYS * DAY_MS);
  const byDate = new Map();
  for (const e of weightLog) {
    const t = e && typeof e.date === 'string' ? Date.parse(e.date) : NaN;
    const kg = Number(e?.kg);
    if (Number.isFinite(t) && t >= start && t <= nowMs && kg > 0) byDate.set(t, kg);
  }
  if (byDate.size === 0) return null;
  const mid = median([...byDate.values()]);
  const pts = [...byDate.entries()]
    .filter(([, kg]) => Math.abs(kg - mid) <= SCALE_OUTLIER_FRACTION * mid)
    .sort((a, b) => a[0] - b[0]);
  if (pts.length < SCALE_MIN_WEIGH_INS) return null;
  const first = pts[0][0];
  const last = pts[pts.length - 1][0];
  if (nowMs - last > SCALE_MAX_AGE_DAYS * DAY_MS) return null;
  const spanDays = (last - first) / DAY_MS;
  if (spanDays < SCALE_MIN_SPAN_DAYS) return null;
  const slopes = [];
  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 1; j < pts.length; j++) {
      const days = (pts[j][0] - pts[i][0]) / DAY_MS;
      if (weekPairs && days < SCALE_MIN_PAIR_DAYS) continue;
      slopes.push((pts[j][1] - pts[i][1]) / days);
    }
  }
  const kgPerDay = median(slopes);
  if (Math.abs(kgPerDay * 7) > SCALE_MAX_WEEKLY_FRACTION * mid) return null;
  return {
    kcalPerDay: Math.round(-kgPerDay * KCAL_PER_KG),
    weeks: Math.round(spanDays / 7),
    weighIns: pts.length,
  };
}
