import type { WeightEntry } from '../stores/progresStore';
import type { NutritionDailyEntry } from '../stores/nutritionStore';

// The bridge owns only its inbox. Existing manual values and explicit clears win.
// An import is stamped at its day's midnight: anything typed during that day or later is
// newer, also when this device imported before it had read the cloud. `grow` (the direct
// Health Connect read): a day imported here rises to the source's current total when a
// meal was logged late, stamped from noon up so the new total wins everywhere.
// `sealedThrough`: the kcal a sealed metabolic forecast read (up to that day) stay as they
// were; a day that had none can still be filled.
const GROWN_SPAN_MS = 1000;
export function mergeHealthDays(
  raw: unknown, weights: WeightEntry[], meals: NutritionDailyEntry[], now = new Date(), opts: { grow?: boolean; sealedThrough?: string | null } = {},
) {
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
      const dayStart = Date.parse(date + 'T00:00:00');
      const { kg, kcal } = row;
      // Same limits as the weight form.
      if (Number.isFinite(kg) && kg >= 30 && kg <= 250) {
        const w = weightLog.findIndex(e => e.date === date);
        const prev = weightLog[w];
        // A day this bridge imported follows the source (audit 12-21): a weigh-in synced
        // after the first import used to be ignored, so the day's value hung on sync timing.
        const importedKg = prev != null && prev.editedAt != null && prev.editedAt >= dayStart && prev.editedAt < dayStart + GROWN_SPAN_MS;
        if (!prev) {
          weightLog.push({ date, kg, ts, editedAt: dayStart });
          addedWeight = true;
        } else if (opts.grow === true && importedKg && prev.kg !== kg) {
          weightLog[w] = { ...prev, kg, editedAt: Math.min(prev.editedAt! + 1, dayStart + GROWN_SPAN_MS - 1) };
          addedWeight = true;
        }
      }
      if (!Number.isInteger(kcal) || kcal <= 0 || kcal > 30000) continue;
      const i = dailyLog.findIndex(e => e.dateISO === date);
      const old = dailyLog[i];
      const oldTs = old?.kcalTs ?? -1;
      const imported = oldTs === dayStart || (oldTs >= ts && oldTs < ts + GROWN_SPAN_MS);
      const sealed = opts.sealedThrough != null && date <= opts.sealedThrough;
      const grows = opts.grow === true && !sealed && imported && old?.kcal != null && kcal > old.kcal;
      if (old && !grows && (old.kcal != null || old.kcalTs !== 0)) continue;
      const base = old ?? { dateISO: date, protein: null, proteinTs: 0, ts };
      const entry = { ...base, kcal, kcalTs: grows ? Math.max(ts, oldTs) + 1 : dayStart };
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
