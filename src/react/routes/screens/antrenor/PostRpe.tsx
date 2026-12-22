// POST-RPE - Phase 3 task_09 §A Rewrite Stub -> Real
// Post-session RPE rating (la finalul ultimului exercitiu, before summary).
// 3-button RO: Usoara / Normala / Grea (workoutStore.lastRating taxonomy -
// distinct de per-set rating 'usor/potrivit/greu' which lives in
// ExerciseHistoryEntry).
//
// Mockup parity (andura-clasic.html L1593-1626 traffic-light per rating):
// usor -> green (U+1F7E2), potrivit -> yellow (U+1F7E1), greu -> red
// (U+1F534). Mockup 'usor/potrivit/greu' labels; React component uses
// 'usoara/normala/grea' SessionRating taxonomy - semantic 1:1 map. Emoji
// is aria-hidden decorative - preserves accessible name for tests.
//
// Submit pipeline:
//   1. workoutStore.setLastRating(rating)
//   2. Compute session summary (sets / volume / duration min)
//   3. workoutStore.finishSession(summary) clears history + sets lastSession
//   4. workoutStore.incrementStreak() (NU in PostSummary, avoid double-inc)
//   5. navigate('/app/antrenor/post-summary')
//
// Cross-refs:
//   - DECISIONS.md §D-LEGACY-027 Energy Adjustment (calibrare per rating)
//   - DECISIONS.md §D-LEGACY-029 Specialization Engine (rating feeds learning)
//   - DECISIONS.md §D-LEGACY-052 Andura Suflet (rating descriptor copy)
//   - DECISIONS.md §D-LEGACY-064 Romanian no-diacritics rule
//   - mockup andura-clasic.html submitPostRpeV2()

import type { JSX } from 'react';
import { useRef, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Check } from 'lucide-react';
import { useWorkoutStore, energyLightForIntensityMod } from '../../../stores/workoutStore';
import type {
  SessionExerciseBreakdown,
  LogEntry,
} from '../../../stores/workoutStore';
import { getTodayWorkout } from '../../../lib/engineWrappers';
import { currentSessionPlanOptions } from '../../../lib/sessionPlan';
import { ENGINE_WORKOUT_TITLE_FALLBACK } from '../../../lib/scheduleAdapterAggregate';
import { gotoPath } from '../../../lib/navigation';
import {
  enrichExercisesWithPR,
  refreshPRRecordsFromLogs,
} from '../../../lib/prRecordsWriteback';
import { publishDesktopFeed } from '../../../lib/desktopFeed';
import { DB, todTs } from '../../../../db.js';
import { isEnabled } from '../../../../util/featureFlags.js';
import { toast } from '../../../lib/toast';
import { Kicker } from '../../../components/pulse/Kicker';
import { endLive, liveWith } from '../../../lib/liveSession';
import { t } from '../../../../i18n/index.js';
import { loadOf } from '../../../../engine/dp/assistedLift.js';

export type SessionRating = 'usoara' | 'normala' | 'grea';

// Labels + descriptions resolved at render time via t() so the locale flip
// surfaces EN copy under default + RO copy when the user opts in via
// Cont > Setari > Limba (Daniel 2026-05-28 mandate).
interface RatingMeta {
  rating: SessionRating;
  labelKey: string;
  descriptionKey: string;
  // Pulse accent token per feel (mockup interfata-noua/screens-workout.jsx:463-465):
  // easy=volt (had more), right=aqua (balanced), hard=ember (to the limit).
  accent: string;
}

const RATING_META: readonly RatingMeta[] = [
  { rating: 'usoara', labelKey: 'postRpe.ratings.easyLabel',  descriptionKey: 'postRpe.ratings.easyDescription', accent: 'var(--volt)' },
  { rating: 'normala', labelKey: 'postRpe.ratings.rightLabel', descriptionKey: 'postRpe.ratings.rightDescription', accent: 'var(--aqua)' },
  { rating: 'grea', labelKey: 'postRpe.ratings.hardLabel',  descriptionKey: 'postRpe.ratings.hardDescription', accent: 'var(--ember)' },
];

function formatKg(kg: number): string {
  return kg.toLocaleString('ro-RO').replace(/\./g, ' ').replace(/,/g, '.');
}

export function PostRpe(): JSX.Element {
  const navigate = useNavigate();
  const location = useLocation();
  // Finish-early intent — FinishEarlyConfirm navigates here with
  // state.finishEarly after the user EXPLICITLY confirmed cutting the session
  // short. In that case the second-workout-per-day "log another?" re-confirm is
  // redundant friction that silently dropped the partial session when a session
  // was already logged today (Daniel audit 2026-06-05). When finish-early, save
  // the partial in one tap — finishSession + incrementStreak, parity with Done.
  const finishEarly = (location.state as { finishEarly?: boolean } | null)?.finishEarly === true;
  const history = useWorkoutStore((s) => s.history);
  const sessionStart = useWorkoutStore((s) => s.sessionStart);
  const sessionContext = useWorkoutStore((s) => s.sessionContext);
  // dp_deload_self_feed_fix_v1 — the genuine user EnergyCheck self-report (null
  // when the user entered Antrenor directly OR the session ran on the engine's
  // deload band only). Its presence is what marks a persisted red as USER-reported.
  const sessionEnergy = useWorkoutStore((s) => s.sessionEnergy);
  const sessionsHistory = useWorkoutStore((s) => s.sessionsHistory);
  const setLastRating = useWorkoutStore((s) => s.setLastRating);
  const finishSession = useWorkoutStore((s) => s.finishSession);
  const incrementStreak = useWorkoutStore((s) => s.incrementStreak);

  // Double-workout-per-day guard (Daniel's wife mislogged). When a workout is
  // already logged today, Save shows an explicit "log another?" confirm before
  // finishing (not a hard block — a genuine second workout is one more tap).
  const [confirmAnother, setConfirmAnother] = useState(false);
  const loggedToday = sessionsHistory.some(
    (s) => Number.isFinite(s.ts) && todTs(s.ts) === todTs(Date.now()),
  );

  // Select-then-Save (mockup interfata-noua/screens-workout.jsx:461-483) — the
  // user picks a feel, then confirms with Save. Two taps on a finalize screen
  // guards against an accidental tap silently ending the session. The Save
  // button calls handleSubmit(pick) — the full finalize pipeline is unchanged.
  const [pick, setPick] = useState<SessionRating | null>(null);

  // [15.022] In-flight submit latch. handleSubmit is async (awaits
  // getTodayWorkout) so a fast double-tap could re-enter before navigate and
  // call finishSession + incrementStreak twice → duplicate sessionsHistory
  // entry + double streak. A useRef (not state) latches synchronously on the
  // first tap, before any await, so the second tap is dropped. Reset only on
  // the early-return path (user can retry); the success path unmounts on
  // navigate so no reset is needed.
  const submittingRef = useRef(false);

  async function handleSubmit(rating: SessionRating): Promise<void> {
    if (submittingRef.current) return;
    submittingRef.current = true;
    setLastRating(rating);

    const entries = Object.values(history).flat();
    const setsDone = entries.length;
    const volume = entries.reduce((acc, h) => acc + loadOf(h.engineName ?? h.exerciseName, h.kg) * h.reps, 0);
    // Duration = elapsed from session start to now. The mount-gate fix
    // (Workout.tsx §44-C1) sets sessionStart for every new session, but a
    // returning user whose start was lost on an older lifecycle path used to
    // land durationMin:0 for a real 12-set session (Daniel audit — "0 min" in
    // History with thousands of kg logged). When sessionStart is null, recover
    // the real elapsed from the earliest logged set timestamp (logSet stamps
    // each set Date.now()) so a completed session never records a bogus 0.
    const earliestSetTs = entries.reduce<number | null>((min, h) => {
      const ts = h.timestamp;
      if (typeof ts !== 'number' || !Number.isFinite(ts)) return min;
      return min === null || ts < min ? ts : min;
    }, null);
    const startTs = sessionStart ?? earliestSetTs;
    const dur =
      startTs !== null
        ? Math.max(1, Math.floor((Date.now() - startTs) / 60000))
        : 0;

    // H2 audit fix (midnight data loss) — re-deriving the plan here was the bug:
    // getTodayWorkout() returns null when the day has rolled over into a rest day
    // (or pipeline halt), so the COMPLETED session the user just logged was
    // silently dropped. The save must NOT depend on the plan re-deriving; it must
    // persist the in-memory sets the user actually logged this session.
    //
    // HIGH-CODE-06 truth preserved: when the plan is gone we must NOT fabricate a
    // muscle-group title (the old 'Push (piept si umeri)' lie). We save under an
    // honest neutral title 'Antrenament' (it genuinely WAS a workout — no claim
    // about which muscles) + the real logged sets; exercise names degrade to the
    // honest 'Exercitiu N' fallback below. Only a session with NOTHING logged is
    // rejected (nothing to save) — that is the legitimate empty case.
    const planned = await getTodayWorkout(currentSessionPlanOptions());
    if (setsDone === 0) {
      submittingRef.current = false; // nothing persisted — allow a retry
      toast.show({
        message: t('postRpe.noSetsToast'),
        variant: 'error',
      });
      navigate(gotoPath('antrenor'));
      return;
    }

    // Double-workout-per-day explicit confirm: a workout is already logged today
    // and the user hasn't confirmed a second one yet → reveal the confirm panel
    // and bail (release the submit latch so the confirm tap can re-enter). The
    // real session data the user logged is untouched — this only defers the save.
    // SKIPPED on the finish-early path: the user already confirmed cutting the
    // session short at FinishEarlyConfirm, so a second "log another?" gate would
    // be redundant friction that drops the partial session (Daniel audit
    // 2026-06-05). The same-day streak no-op (nextStreak) still prevents a second
    // finish from double-counting the streak day.
    if (loggedToday && !confirmAnother && !finishEarly) {
      submittingRef.current = false;
      setConfirmAnother(true);
      return;
    }
    const rawTitle = planned?.workoutTitle;
    const title =
      rawTitle && rawTitle !== ENGINE_WORKOUT_TITLE_FALLBACK
        ? rawTitle
        : t('postRpe.fallbackTitle');
    // Locale-aware sets phrase: RO uses pluralRo grammar (1 set / 4 seturi);
    // EN uses the simple "{n} set(s)" form (1 set / 4 sets). Both flow into
    // postRpe.metaTemplate "{sets} · {minutes} min · {kg} kg".
    const setsPart = setsDone === 1 ? `1 ${t('common.set')}` : `${setsDone} ${t('common.setsPlural')}`;
    const meta = t('postRpe.metaTemplate', {
      sets: setsPart,
      minutes: dur,
      kg: formatKg(volume),
    });

    const performedExercises = useWorkoutStore.getState().performedExercises;
    // The order the session RAN (defer / bring-forward move slots); the re-derived
    // plan keeps its own order, so its ids can land on another lift (Codex audit
    // 12-15, session #5: an Istoric edit then changed the wrong exercise).
    const kept = useWorkoutStore.getState().sessionExercises;
    const ranList = kept && kept.sessionStart === useWorkoutStore.getState().sessionStart ? kept.list : null;
    const exercisesBase: SessionExerciseBreakdown[] = Object.entries(history)
      .map(([exIdxStr, sets]) => {
        const exIdx = Number(exIdxStr);
        const planEx = planned?.exercises[exIdx];
        // Engine identity recorded WITH the set at log time (Daniel P0 2026-06-06).
        // This is the authoritative source — it was captured live on the Workout
        // screen where currentExercise.engineName is correct, so it survives any
        // finish-time plan drift (getTodayWorkout() returning null on a midnight
        // roll, a swap the re-derived plan never reflected, reordered slots). The
        // re-derived plan + performed-swap below are now only the LEGACY fallback
        // for in-flight sets logged before this fix shipped.
        const loggedEngineName = sets.find((s) => s.engineName)?.engineName;
        const loggedExerciseName = sets.find((s) => s.exerciseName)?.exerciseName;
        // Prefer the substitute actually performed at this slot (in-session swap)
        // over the re-derived plan, so History + engine logs record what was DONE,
        // not the original recommendation (bug 2026-06-03).
        const performed = performedExercises[exIdx];
        const exerciseId = performed?.id ?? ranList?.[exIdx]?.id ?? planEx?.id ?? `ex-${exIdx}`;
        const exerciseName =
          loggedExerciseName ?? performed?.name ?? planEx?.name ?? t('postRpe.fallbackExerciseName', { n: exIdx + 1 });
        // English canonical key the engine (DP/PR records) reads. exerciseName is
        // the RO DISPLAY name; persisting logs under it stranded the history so DP
        // never saw it (Daniel P0). The set-recorded engineName takes precedence;
        // fall back to the swap / re-derived plan / display name for legacy sets.
        const engineName = loggedEngineName ?? performed?.engineName ?? planEx?.engineName ?? exerciseName;
        let totalVolume = 0;
        let peakOneRM = 0;
        const breakdownSets = sets.map((s) => {
          const loadKg = loadOf(engineName, s.kg);
          totalVolume += loadKg * s.reps;
          const oneRM = loadKg * (1 + s.reps / 30);
          if (oneRM > peakOneRM) peakOneRM = oneRM;
          return {
            kg: s.kg,
            reps: s.reps,
            rating: s.rating,
            timestamp: s.timestamp ?? Date.now(),
            // Gym-log arc 2026-06-11: the CALIBRATION flag (level-set over a
            // cold-start rec / massive manual jump, stamped at log time) rides
            // through to the durable logs row so detectPR excludes it from
            // prevBest. Absent on normal sets → shape unchanged.
            ...(s.calibration ? { calibration: true } : {}),
            ...(typeof s.recKg === 'number' && s.recKg > 0 ? { recKg: s.recKg } : {}), ...(s.shortRest ? { shortRest: true as const } : {}),
            // C17-METRIC-DURATION-LOST — carry the PERFORMED seconds for a
            // time/carry set into the breakdown (was dropped here → durable row
            // stored reps:0, losing the user's real timed work). Absent on reps
            // sets → shape unchanged.
            ...(s.durationSec ? { durationSec: s.durationSec } : {}),
          };
        });
        return {
          exerciseId,
          exerciseName,
          engineName,
          sets: breakdownSets,
          totalVolume,
          peakOneRM: Math.round(peakOneRM * 10) / 10,
        };
      })
      .filter((bd) => bd.sets.length > 0);

    // CRIT #3 + MED #8 shape-check audit chat 5 — enrich exercises cu isPR
    // flag per set before finishSession persists. detectPR runs vs prior
    // DB.get('logs') accumulator. PR Wall (prHistoryAggregate) now surfaces
    // real PRs from React production path.
    const priorLogs = (DB.get<LogEntry[]>('logs') ?? []) as LogEntry[];
    const exercises = enrichExercisesWithPR(exercisesBase, priorLogs);

    // Persist the pre-workout readiness traffic-light on the finished session so
    // the live energy engines read a per-session signal off recentSessions[*].
    // Source = sessionContext.intensityMod (set by WorkoutPreview from the
    // EnergyCheck readiness pick); absent when the user entered Antrenor directly
    // (no energy-check) → engines see no-signal baseline (NU fabricate green).
    const energy =
      sessionContext !== null
        ? energyLightForIntensityMod(sessionContext.intensityMod)
        : undefined;

    // dp_deload_self_feed_fix_v1 — PROVENANCE marker. The persisted energyEmoji is
    // derived from sessionContext.intensityMod, which can carry the engine's own
    // deload band ('minus' → red) rather than a fresh user signal. Stamp the
    // energy as USER-reported ONLY when a real EnergyCheck self-report exists
    // (sessionEnergy present). The deload AA-trigger then counts a red as a fresh
    // "energy DOWN" data point only for user-reported reds — severing the
    // deload→red→deload self-feed (the loop that kept the founder in a permanent
    // deload while he PR'd every set). Flag OFF → field never written →
    // byte-identical legacy.
    const energyUserReported =
      isEnabled('dp_deload_self_feed_fix_v1') && energy !== undefined && sessionEnergy !== null;

    // Training together — read before finishSession clears the session picks: the
    // host closes the live session, a friend shows as done (each saved his own).
    const live = useWorkoutStore.getState().liveSession;
    const summary = {
      title,
      meta,
      ts: Date.now(),
      sets: setsDone,
      durationMin: dur,
      volumeKg: volume,
      exercises,
      ...(energy !== undefined ? { energyEmoji: energy, energy } : {}),
      ...(energyUserReported ? { energyUserReported: true } : {}),
      ...(isEnabled('dp_session_rating_on_summary_v1') ? { rating } : {}),
      ...liveWith(live),
    };
    finishSession(summary);
    // The day it was trained: finished past midnight, it still belongs to the evening it
    // started, else that scheduled day counts as missed and the streak restarts.
    incrementStreak(startTs ?? undefined);
    if (live) void endLive(live, { exName: '', engineName: '', setIdx: 0, sets: 0, restEndsAt: null, joinedAt: live.startedAt });

    // CRIT #3 — after finishSession persists new logs (workoutStore writeback),
    // refresh pr-records hash from full logs scan. MMI Engine #9
    // buildSilentMmiContext consumes DB.get('pr-records') — was permanent
    // null pre-shim. Returning users 6+mo now receive baseline weight cap
    // protection in React production path.
    refreshPRRecordsFromLogs();
    // Desktop feed (opt-in) — end-of-session publish, after the PR writeback.
    void publishDesktopFeed();

    navigate(gotoPath('post-summary'));
  }

  return (
    <section className="p-6 bg-paper min-h-screen flex flex-col" data-testid="post-rpe">
      {/* Pulse reskin (mockup interfata-noua/screens-workout.jsx:467-483) —
          Kicker eyebrow + display h1; coach intro keeps its serif italic +
          testid. */}
      <Kicker color="var(--aqua)">{t('postRpe.kicker')}</Kicker>
      <h1 className="font-display text-2xl font-bold text-ink mt-2 mb-2">{t('postRpe.heading')}</h1>
      {/* §F-post-rpe-01 (HIGH chat5 Wave 15) — coach quote Lora italic mockup
          andura-clasic.html#L1596 verbatim. Product personality signal Andura
          Suflet (D-LEGACY-052) — engine-transparent framing ("calibreaza
          sesiunea de maine") substitueste subtitle plain anterior. */}
      <p
        className="coach-quote text-base text-ink2 italic font-serif mb-6 leading-relaxed"
        data-testid="post-rpe-intro"
      >
        “{t('postRpe.intro')}”
      </p>
      {/* No role="list": children are <button>s (not valid role="listitem"),
          which makes a screen reader announce an empty list. The "Cum a fost
          sesiunea?" heading already labels the group (parity §6-M3 revert).
          Select-then-Save: a tap sets pick (aria-pressed), the radio circle
          fills with the feel accent; finalize fires only on Save. */}
      <div className="flex flex-col gap-3 flex-1">
        {RATING_META.map((opt) => {
          const selected = pick === opt.rating;
          return (
            <button
              key={opt.rating}
              type="button"
              onClick={() => setPick(opt.rating)}
              data-rating={opt.rating}
              aria-pressed={selected}
              className="pulse-card flex items-center gap-4 p-5 transition text-left animate-card-rise"
              style={{
                borderColor: selected ? opt.accent : 'var(--line)',
                borderWidth: 1.5,
                background: selected
                  ? `color-mix(in oklab, ${opt.accent} 9%, var(--surface))`
                  : undefined,
                boxShadow: selected
                  ? `0 0 28px -8px color-mix(in oklab, ${opt.accent} 60%, transparent)`
                  : undefined,
              }}
            >
              <span className="flex flex-col items-start gap-1 flex-1 min-w-0">
                <span
                  className="font-display text-lg font-bold"
                  style={{ color: selected ? opt.accent : 'var(--ink)' }}
                >
                  {t(opt.labelKey)}
                </span>
                <span className="text-sm text-ink2">{t(opt.descriptionKey)}</span>
              </span>
              {/* Radio check circle (mockup .rpe-check) — fills with the feel
                  accent when selected. Decorative; aria-pressed on the button
                  carries selection to assistive tech. */}
              <span
                className="w-7 h-7 rounded-full border flex items-center justify-center flex-shrink-0 transition"
                style={{
                  borderColor: selected ? opt.accent : 'var(--line-strong)',
                  background: selected ? opt.accent : 'transparent',
                }}
                aria-hidden="true"
              >
                {selected && (
                  <Check className="w-4 h-4" style={{ color: 'var(--on-accent)' }} strokeWidth={2.6} />
                )}
              </span>
            </button>
          );
        })}
      </div>
      {/* Sticky footer action group (2026-06-02) — the rating list + intro +
          gratitude footer can run taller than the viewport, pushing the primary
          "Save" below the fold so the user had to scroll to finalize. Pin the
          whole action area (Save / double-log confirm / gratitude line) to the
          bottom of the scroll surface (.app-scroll on desktop, the viewport on
          mobile) so the primary CTA is ALWAYS reachable without scrolling; the
          rating cards scroll above it. BottomNav is hidden on in-session routes
          (Layout IN_SESSION_ROUTES) so there is no nav to overlap — but we still
          reserve env(safe-area-inset-bottom) so the CTA clears the home
          indicator on notch phones (PWA). Negative inset + padding span the
          footer edge-to-edge under the section p-6 so the paper backdrop fully
          masks content scrolling beneath it. */}
      <div
        className="sticky bottom-0 -mx-6 -mb-6 px-6 pt-3 bg-paper"
        style={{ paddingBottom: 'calc(1.5rem + env(safe-area-inset-bottom, 0px))' }}
        data-testid="post-rpe-footer-actions"
      >
      {/* Double-workout-per-day confirm — explicit "log another?" (not a block). */}
      {confirmAnother && (
        <div
          className="mt-4 p-4 rounded-2xl bg-paper2 border border-lineStrong"
          data-testid="post-rpe-already-logged"
        >
          <p className="text-base font-semibold text-ink">{t('postRpe.alreadyLoggedTitle')}</p>
          <p className="text-sm text-ink2 mt-1">{t('postRpe.alreadyLoggedBody')}</p>
          <div className="flex gap-3 mt-3">
            <button
              type="button"
              onClick={() => setConfirmAnother(false)}
              data-testid="post-rpe-already-logged-no"
              className="btn-secondary-lift flex-1 px-4 py-3 bg-paper border border-lineStrong text-ink rounded-xl text-sm font-semibold"
            >
              {t('postRpe.alreadyLoggedNo')}
            </button>
            <button
              type="button"
              onClick={() => { if (pick) void handleSubmit(pick); }}
              data-testid="post-rpe-already-logged-yes"
              className="btn-primary-lift pulse-grad-bg flex-1 px-4 py-3 text-paper rounded-xl text-sm font-semibold"
            >
              {t('postRpe.alreadyLoggedYes')}
            </button>
          </div>
        </div>
      )}
      {/* Save (mockup .btn-grad gated on pick) — finalize pipeline fires once
          here. Disabled until a feel is picked (opacity + pointer guard +
          disabled attr for assistive tech). When the double-log confirm is
          showing, the primary Save hides — the user answers the confirm. */}
      {!confirmAnother && (
        <button
          type="button"
          onClick={() => { if (pick) void handleSubmit(pick); }}
          disabled={pick === null}
          data-testid="post-rpe-save"
          className="btn-primary-lift pulse-grad-bg pulse-shine w-full py-4 mt-4 text-paper rounded-full text-base font-semibold disabled:opacity-45 disabled:pointer-events-none"
        >
          {t('postRpe.submitCta')}
        </button>
      )}
      {/* §F-post-rpe-04 (MED chat5 Wave 15) — footer gratitude + explainer
          mockup andura-clasic.html#L1624 verbatim. Andura Suflet warmth
          (D-LEGACY-052) — recunoaste valoarea contribution Gigel/Marius
          fara paternalism. Pozitionat post-rating ca anchor recognition. */}
      <p
        className="mt-4 text-xs text-ink3 text-center leading-relaxed"
        data-testid="post-rpe-footer"
      >
        {t('postRpe.footer')}
      </p>
      </div>
    </section>
  );
}
