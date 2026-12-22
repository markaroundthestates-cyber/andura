// ══ NUTRITION STORE — LOCK 11 Daily Kcal + Protein (task_20) ═════════════
// Mockup wv2 verbatim pattern (andura-clasic.html#L1800-1834 Nutritie · azi):
// Auto target din engine + manual log optional per chip (kcal + protein).
// State persists localStorage cross-session pentru daily entry.
//
// Phase 4 MVP scope (LOCK 11 pre-Beta sensitive):
//   - Single daily kcal value + single daily protein value
//   - manualKcal / manualProtein flags pentru override din engine auto
//   - NU meal-types breakfast/lunch/dinner/snack (mockup absent — spec §B
//     LogMeal screen flagged §6 WORDING BACKLOG Daniel CEO review pre-Beta)
//   - NU food database / macro auto-calc / photo recognition (Phase 5+)
//
// Cross-refs: DECISIONS.md LOCK 11 UI nutrition logging port + §D-LEGACY-017
// Bayesian Nutrition Inference (engine auto target compute).

import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { dailyFieldTs, listOf, stampAfter } from '../lib/storeMerge';
import type { MetabolicEventKind } from '../../engine/metabolic/events';

export interface StoredMetabolicEvent {
  id: string;
  /** Calendar date YYYY-MM-DD when the physiological event started. */
  date: string;
  kind: MetabolicEventKind;
  ts: number;
  /** Soft-delete tombstone so cross-device sync never resurrects a deleted event. */
  deletedAt?: number;
}

/** Kinds the app no longer keeps (2026-12-22): a fitness app has no business holding them. */
const RETIRED_EVENT_KINDS: readonly string[] = ['medication_change', 'illness'];

/** The events we keep. An older phone may still send a retired kind, live or deleted. */
export const keptMetabolicEvents = (events: readonly StoredMetabolicEvent[] | undefined | null): StoredMetabolicEvent[] =>
  listOf(events).filter((e) => !RETIRED_EVENT_KINDS.includes(e.kind));

export interface NutritionDailyEntry {
  dateISO: string; // YYYY-MM-DD
  kcal: number | null; // null = NU logged manual (auto target din engine)
  protein: number | null; // grams; null = NU logged manual
  ts: number; // last edit timestamp
  editedAt?: number; // when an import wrote it (ts is the day, for ordering); sync newest-wins reads it first
  // When each value was last written (0 = never). The sync merges the day field by
  // field, so a protein-only edit elsewhere never overwrites a newer kcal here
  // (Codex fix-review 12-16 sync #4). Absent on entries written before 12-16.
  kcalTs?: number;
  proteinTs?: number;
}

export interface NutritionState {
  dailyLog: NutritionDailyEntry[];
  /** Private metabolic transition events (synced to users/{uid}/wv2/nutrition, NEVER public feed). */
  metabolicEvents: StoredMetabolicEvent[];
}

export interface NutritionActions {
  setDailyKcal: (dateISO: string, kcal: number) => void;
  setDailyProtein: (dateISO: string, protein: number) => void;
  getDaily: (dateISO: string) => NutritionDailyEntry | undefined;
  addMetabolicEvent: (date: string, kind: MetabolicEventKind) => void;
  removeMetabolicEvent: (id: string) => void;
  reset: () => void;
}

function upsertEntry(
  log: NutritionDailyEntry[],
  dateISO: string,
  patch: Partial<NutritionDailyEntry>
): NutritionDailyEntry[] {
  const idx = log.findIndex((e) => e.dateISO === dateISO);
  const baseTs = Date.now();
  if (idx === -1) {
    return [
      ...log,
      {
        dateISO, kcal: null, protein: null, ts: baseTs, ...patch,
        kcalTs: 'kcal' in patch ? baseTs : 0,
        proteinTs: 'protein' in patch ? baseTs : 0,
      },
    ];
  }
  const next = [...log];
  const existing = next[idx];
  if (existing) {
    // An import's stamp must not outrank this later edit (ts is now the newest).
    const { editedAt: _imported, ...kept } = existing;
    next[idx] = {
      ...kept, ...patch, ts: stampAfter(existing.ts),
      // The untouched value keeps its own time — the bumped ts must not make it look fresh.
      kcalTs: 'kcal' in patch ? stampAfter(dailyFieldTs(existing, 'kcalTs')) : dailyFieldTs(existing, 'kcalTs'),
      proteinTs: 'protein' in patch ? stampAfter(dailyFieldTs(existing, 'proteinTs')) : dailyFieldTs(existing, 'proteinTs'),
    };
  }
  return next;
}

export const useNutritionStore = create<NutritionState & NutritionActions>()(
  persist(
    (set, get) => ({
      dailyLog: [],
      metabolicEvents: [],
      setDailyKcal: (dateISO, kcal) =>
        set((s) => ({ dailyLog: upsertEntry(s.dailyLog, dateISO, { kcal }) })),
      setDailyProtein: (dateISO, protein) =>
        set((s) => ({ dailyLog: upsertEntry(s.dailyLog, dateISO, { protein }) })),
      getDaily: (dateISO) => get().dailyLog.find((e) => e.dateISO === dateISO),
      addMetabolicEvent: (date, kind) =>
        set((s) => {
          const ts = Date.now();
          const id = `${date}-${kind}-${ts.toString(36)}`;
          const prev = Array.isArray(s.metabolicEvents) ? s.metabolicEvents : [];
          return { metabolicEvents: [...prev, { id, date, kind, ts }] };
        }),
      removeMetabolicEvent: (id) =>
        set((s) => {
          const prev = Array.isArray(s.metabolicEvents) ? s.metabolicEvents : [];
          return {
            metabolicEvents: prev.map((e) => (e.id === id ? { ...e, deletedAt: stampAfter(e.ts) } : e)),
          };
        }),
      reset: () => set({ dailyLog: [], metabolicEvents: [] }),
    }),
    {
      name: 'wv2-nutrition-store',
      storage: createJSONStorage(() => localStorage),
      // SUB-CHAT5-004 blueprint consistency — explicit partialize doar data
      // fields (NU actions). Match appStore + scheduleStore + workoutStore
      // existing pattern. dailyLog + metabolicEvents data slices only.
      partialize: (state) => ({
        dailyLog: state.dailyLog,
        metabolicEvents: state.metabolicEvents,
      }) as Partial<NutritionState & NutritionActions>,
    }
  )
);

// Retired kinds leave the phone on load; the cleaned list is written back at once.
const dropRetiredEvents = (): void => {
  const { metabolicEvents } = useNutritionStore.getState();
  const kept = keptMetabolicEvents(metabolicEvents);
  if (kept.length !== listOf(metabolicEvents).length) useNutritionStore.setState({ metabolicEvents: kept });
};
dropRetiredEvents();
useNutritionStore.persist.onFinishHydration(dropRetiredEvents);
