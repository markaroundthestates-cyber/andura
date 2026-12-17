import type { WeightEntry } from '../stores/progresStore';
import type { NutritionDailyEntry } from '../stores/nutritionStore';

// The bridge owns only its inbox. Existing manual values and explicit clears win.
export function mergeHealthDays(raw: unknown, weights: WeightEntry[], meals: NutritionDailyEntry[], now = new Date()) {
  const weightLog = [...weights];
  const dailyLog = [...meals];
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  let addedWeight = false;
  let addedKcal = false;
  if (raw && typeof raw === 'object') {
    for (const [date, row] of Object.entries(raw)) {
      if (!/^20\d\d-\d\d-\d\d$/.test(date) || !row || typeof row !== 'object') continue;
      const ts = Date.parse(date + 'T12:00:00');
      if (!Number.isFinite(ts) || ts >= midnight || new Date(ts).getDate() !== Number(date.slice(-2))) continue;
      const { kg, kcal } = row;
      if (Number.isFinite(kg) && kg > 0 && kg <= 700 && !weightLog.some(e => e.date === date)) {
        weightLog.push({ date, kg, ts });
        addedWeight = true;
      }
      if (!Number.isInteger(kcal) || kcal <= 0 || kcal > 30000) continue;
      const i = dailyLog.findIndex(e => e.dateISO === date);
      const old = dailyLog[i];
      if (old && (old.kcal != null || old.kcalTs !== 0)) continue;
      const base = old ?? { dateISO: date, protein: null, proteinTs: 0, ts };
      const entry = { ...base, kcal, kcalTs: ts };
      if (old) dailyLog[i] = entry;
      else dailyLog.push(entry);
      addedKcal = true;
    }
  }
  return {
    weightLog: addedWeight ? weightLog.sort((a, b) => a.ts - b.ts) : weights,
    dailyLog: addedKcal ? dailyLog.sort((a, b) => a.dateISO.localeCompare(b.dateISO)) : meals,
  };
}
