// ══ SCHEDULE STORE — Weekly Calendar V1 (Phase 4 task_19) ════════════════
// Weekly training/rest day schedule. State auto-resets next Monday (ephemeral
// per Calendar V1 spec memory). Silent save dispatches Engine #2 wire
// (Phase 4 stub — Phase 5+ wires real Adherence/Schedule engine).
//
// Persisted via zustand persist middleware pentru cross-session memory în
// current week.

import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { useOnboardingStore } from './onboardingStore';
import { isEnabled } from '../../util/featureFlags.js';
import { stampAfter } from '../lib/storeMerge';

export type DayKind = 'training' | 'rest';

// L Ma Mi J V S D
export type WeekDays = readonly [
  DayKind, DayKind, DayKind, DayKind, DayKind, DayKind, DayKind,
];

/** Returns Monday-anchored ISO date (YYYY-MM-DD) for given Date. */
export function weekStartIso(d: Date = new Date()): string {
  const date = new Date(d);
  const day = date.getDay(); // 0=Sun, 1=Mon, ..., 6=Sat
  const diff = day === 0 ? -6 : 1 - day; // shift la Monday
  date.setDate(date.getDate() + diff);
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${dd}`;
}

// Phase 4 default schedule: 4 training + 3 rest (L=training, Ma=rest, Mi=training,
// J=rest, V=training, S=training, D=rest) — common pattern (3-4 sessions/week).
// `satisfies WeekDays` validates 7-tuple shape while preserving literal types
// (TS 4.9+ idiom — supersedes redundant `: WeekDays` + `as const` pairing).
const DEFAULT_WEEK = [
  'training', 'rest', 'training', 'rest', 'training', 'training', 'rest',
] as const satisfies WeekDays;

// Default-ul saptamanal derivat din raspunsul onboarding `frequency`: exact N
// zile de training, spatiate pe saptamana (Mon..Sun). Fix bug: inainte
// DEFAULT_WEEK era 4 zile hardcodat indiferent de frequency, deci user cu 2/3/5
// vedea tot 4 zile. null/necunoscut (onboarding incomplet) → fallback DEFAULT_WEEK.
export function defaultWeekForFrequency(freq: string | null): WeekDays {
  switch (freq) {
    case '2': // L, J
      return ['training', 'rest', 'rest', 'training', 'rest', 'rest', 'rest'] satisfies WeekDays;
    case '3': // L, Mi, V
      return ['training', 'rest', 'training', 'rest', 'training', 'rest', 'rest'] satisfies WeekDays;
    case '4': // L, Ma, J, V
      return ['training', 'training', 'rest', 'training', 'training', 'rest', 'rest'] satisfies WeekDays;
    case '5': // L, Ma, Mi, V, S
      return ['training', 'training', 'training', 'rest', 'training', 'training', 'rest'] satisfies WeekDays;
    default:
      return DEFAULT_WEEK;
  }
}

export interface ScheduleState {
  weekStartISO: string;
  days: WeekDays;
  editMode: boolean;
  /** When the user last toggled a day on THIS device (a pull keeps the edit unless the cloud's is newer). */
  editedAt?: number;
}

export interface ScheduleActions {
  setEditMode: (mode: boolean) => void;
  toggleDay: (idx: number) => void;
  saveWeekly: () => void; // Phase 4 stub silent dispatch
  /** `asEdit`: a reset the user asked for (frequency change) — stamped, so the other device adopts it. */
  resetWeekly: (newWeekStartISO?: string, asEdit?: boolean) => void;
}

export const useScheduleStore = create<ScheduleState & ScheduleActions>()(
  persist(
    (set, get) => ({
      weekStartISO: weekStartIso(),
      // Default derivat din frequency onboarding. Pentru un user care revine,
      // `persist` rehydrateaza DUPA acest initializer si suprascrie `days` cu
      // programul salvat/editat — deci schedule-ul editat ramane castigator.
      days: defaultWeekForFrequency(useOnboardingStore.getState().data.frequency),
      editMode: false,
      setEditMode: (mode) => set({ editMode: mode }),
      toggleDay: (idx) =>
        set((s) => {
          if (idx < 0 || idx > 6) return s;
          if (!s.editMode) return s; // locked default
          // Tuple-preserving map: indexed kind flip pe idx match, restul pass-through.
          // Returns proper 7-tuple via spread into WeekDays shape — ZERO double cast
          // escape hatch. TS infers readonly tuple via spread of WeekDays source.
          const flip = (k: DayKind): DayKind => (k === 'training' ? 'rest' : 'training');
          const [d0, d1, d2, d3, d4, d5, d6] = s.days;
          const nextDays: WeekDays = [
            idx === 0 ? flip(d0) : d0,
            idx === 1 ? flip(d1) : d1,
            idx === 2 ? flip(d2) : d2,
            idx === 3 ? flip(d3) : d3,
            idx === 4 ? flip(d4) : d4,
            idx === 5 ? flip(d5) : d5,
            idx === 6 ? flip(d6) : d6,
          ];
          return { days: nextDays, editedAt: stampAfter(s.editedAt) };
        }),
      saveWeekly: () => {
        // Phase 5 task_08: dispatch Engine #2 Goal Adaptation via real
        // scheduleAdapter.commitCalendarEdit pentru localStorage persist
        // (Tier 1 storage) — engine pick up override on next pipeline run.
        // ZERO src/engine/* mutation per orchestrator §7; uses existing
        // scheduleAdapter.commitCalendarEdit export.
        //
        // §B024 audit fix (REVIEW-A036-A038 M-§A036-04) — replace triple
        // silent fail with Sentry breadcrumb capture pe fiecare nivel. UX
        // sticks with optimistic editMode:false (NU regress to error UI
        // Phase 4 stub paradigm) DAR forensic visibility surfaces in prod.
        //
        // SUBSTRATE-ZETA fix chat 5 (2026-05-23): shape bridge la boundary
        // resolves Phase 6 task_02 semantic mismatch. scheduleStore native
        // shape = DayKind[] strings ('training'|'rest'), scheduleAdapter
        // expects {day, active}[] objects per scheduleAdapter.d.ts §11-13.
        // Pre-fix passing DayKind[] caused `dayConfig.active` evaluation
        // pe string 'training' = undefined, never === false → rest day
        // calendar overrides silently no-op via React UI path (Calendar7Day
        // toggle → saveWeekly → engine misread). Transform shape here NU
        // bend adapter inward (Bugatti audit recommendation).
        const state = get();
        const captureSafely = (err: unknown, op: string): void => {
          try {
            void import('../../util/sentry.js').then((mod) => {
              const fn = (mod as { captureException?: (e: unknown, ctx?: unknown) => void }).captureException;
              if (typeof fn === 'function') {
                fn(err instanceof Error ? err : new Error(String(err)), {
                  tags: { component: 'scheduleStore', op },
                  extra: { dayCount: state.days.length },
                });
              }
            }).catch(() => { /* sentry import fail = swallow (defense-in-depth limit) */ });
          } catch { /* sync swallow */ }
        };
        // Day key canon match scheduleAdapter.js:37 DAY_LABELS + .d.ts:11
        // CalendarOverrideDay['day'] union — NU UI display labels (L/Ma/Mi/J)
        // diverge intentional: storage canon stable cross-store/engine.
        const DAY_KEYS = ['L', 'M', 'M2', 'J', 'V', 'S', 'D'] as const;
        const dayConfigs = state.days.map((kind, idx) => ({
          day: DAY_KEYS[idx] ?? 'L', // idx bounded 0..6 (WeekDays tuple len 7), fallback defensive only
          active: kind === 'training',
        }));
        try {
          // Dynamic import sync via require pattern to avoid circular
          // dep risk + keep adapter module-level lazy.
          import('../../engine/schedule/scheduleAdapter.js').then((mod) => {
            const commitFn = (mod as unknown as {
              commitCalendarEdit?: (
                days: ReadonlyArray<{ day: string; active: boolean }>,
              ) => unknown;
            }).commitCalendarEdit;
            if (typeof commitFn === 'function') {
              try {
                commitFn(dayConfigs);
              } catch (err) {
                captureSafely(err, 'commitCalendarEdit_throw');
              }
            } else {
              captureSafely(new Error('commitCalendarEdit missing on scheduleAdapter module'), 'commit_fn_missing');
            }
          }).catch((err) => { captureSafely(err, 'dynamic_import_fail'); });
        } catch (err) {
          captureSafely(err, 'sync_wrapper_throw');
        }
        set({ editMode: false });
      },
      resetWeekly: (newWeekStartISO, asEdit) =>
        // Reset saptamanal foloseste acelasi default derivat din frequency
        // (NU 4 hardcodat), deci frecventa aleasa persista de la o saptamana la alta.
        // A frequency change is an edit with its own time (sync_schedule_reseed_edit_v1,
        // 2026-12-21): at 0 the other device's older toggle this week beat it and pushed
        // the old calendar back. The Monday rollover and the wipes stay 0, under any real edit.
        set({
          weekStartISO: newWeekStartISO ?? weekStartIso(),
          days: defaultWeekForFrequency(useOnboardingStore.getState().data.frequency),
          editMode: false,
          editedAt: asEdit && isEnabled('sync_schedule_reseed_edit_v1') ? stampAfter(get().editedAt) : 0,
        }),
    }),
    {
      name: 'wv2-schedule-store',
      storage: createJSONStorage(() => localStorage),
      // editMode is session-scope only — never persist so user returns out of
      // edit mode after navigating away mid-edit (avoid stale-edit-state ghost
      // on next visit). Days + weekStart still persist for offline coach use.
      partialize: (state) => ({
        weekStartISO: state.weekStartISO,
        days: state.days,
        editedAt: state.editedAt,
      }),
    }
  )
);

// Founder 2026-11-08 ("Can't build the full plan right now" on a day the Home card
// offered): the engine reads the week from its own committed copy
// (scheduleAdapter wv2-calendar-override), written only by saveWeekly on THIS
// device, while Home reads these days — which also arrive from the other device
// through the store sync and change on every toggle. The two drifted (Sunday
// "training" on Home, "rest" for the engine) and Start led to an empty plan. The
// engine copy now follows the days whenever they change, for the current week.
function syncEngineCalendar(state: ScheduleState): void {
  if (state.weekStartISO !== weekStartIso()) return;
  const DAY_KEYS = ['L', 'M', 'M2', 'J', 'V', 'S', 'D'] as const;
  const dayConfigs = state.days.map((kind, idx) => ({ day: DAY_KEYS[idx] ?? 'L', active: kind === 'training' }));
  void import('../../engine/schedule/scheduleAdapter.js')
    .then((mod) => {
      const m = mod as {
        commitCalendarEdit?: (d: typeof dayConfigs) => unknown;
        getCalendarOverride?: () => { selectedDays?: unknown } | null;
      };
      // Same days for this week = nothing to write. The commit carries a timestamp, so
      // rewriting it on every launch moved the plan fingerprint (planCache): the saved
      // Coach snapshot never matched and the plan was composed again.
      if (JSON.stringify(m.getCalendarOverride?.()?.selectedDays) === JSON.stringify(dayConfigs)) return;
      m.commitCalendarEdit?.(dayConfigs);
    })
    .catch(() => { /* the next change retries */ });
}
syncEngineCalendar(useScheduleStore.getState());
useScheduleStore.subscribe((s, prev) => {
  if (s.days !== prev.days || s.weekStartISO !== prev.weekStartISO) syncEngineCalendar(s);
});
