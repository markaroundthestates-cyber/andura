// ══ METABOLIC STORE — the forecast ledger (metabolic_forecast_ledger_v1) ═══
// Two append-only lists, synced to users/{uid}/wv2/metabolic. Private: never in the
// public feed. Own node on purpose: an older client re-sends only the `nutrition` fields
// it knows and would drop the ledger from there.

import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import type { MetabolicForecast, MetabolicScore } from '../../engine/metabolic/ledger';

export interface MetabolicLedgerState {
  forecasts: MetabolicForecast[];
  scores: MetabolicScore[];
}

export const useMetabolicStore = create<MetabolicLedgerState & { reset: () => void }>()(
  persist(
    (set) => ({
      forecasts: [],
      scores: [],
      reset: () => set({ forecasts: [], scores: [] }),
    }),
    {
      name: 'wv2-metabolic-store',
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({ forecasts: s.forecasts, scores: s.scores }) as MetabolicLedgerState & { reset: () => void },
    },
  ),
);
