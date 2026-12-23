// ══ COACH TODAY CARD — Workout Mode ═══════════════════════════════════════
// Per mockup andura-clasic.html#L741 coach-today-card.
// Rendered cand coachStore.schedContext === 'workout'.
//
// §A001 audit fix (MP-pass2-coachtoday-01..03): wire workoutTitle + duration
// + exerciseCount din PlannedWorkoutOutput. Fallback mockup stub cand
// workout=null (loading state pre-aggregate or T0 baseline).
//
// HIGH-CODE-03 chat5 (2026-05-23) — italic quote line wired engine-driven via
// getCoachTodayQuote() composer. Replaces prior hardcoded "Pectoralii
// recupereaza din marti · spatele e gata." (Bugatti truth violation: claim
// shown to ALL users regardless of training). Now: real recovered group +
// days-since label. Safe generic fallback via coachPick('preview') cand engine
// emits null (T0 fresh / no qualifying group). Supersedes §B012 mockup-parity
// preserve note (Bugatti truth > mockup verbatim — Gigel filter wins).
//
// §F-pass2-coachtoday-04 + §F-pass2-coachtoday-06 (HIGH-EPSILON 2026-05-22) —
// Lagging weakness signal extension (mockup L747 coach-today-lagging hidden
// block) + "Vrei altceva azi?" override link (mockup L754
// openScheduleOverride). Lagging via getLaggingSignal() weaknessDetector
// wrapper memoized. Override link navigates internally - Antrenor.tsx
// untouched (HIGH-GAMMA territory same wave 2c). Namespace import + optional-
// chained call tolerates partial mocks in sibling tests.
//
// §F-pass2-coachtoday-07 (LOW chat5 Wave 10) — radial brick gradient
// decoration top-right corner mockup L742 verbatim. 140x140 cerc absolute
// pozitionat -30/-30 cu radial-gradient brick 35% opacity → transparent
// 70%. Subtle warmth highlight pe ink card (decorative-only, NU semantic).
// Content z-relative pentru a sta deasupra gradient (overflow-hidden taie
// la border-radius).

import type { JSX } from 'react';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Clock, Layers, Dumbbell, ArrowRight, CheckCircle2, Trash2, Plus } from 'lucide-react';
import { tod, todTs } from '../../../db.js';
import type { PlannedWorkoutOutput } from '../../lib/engineWrappers';
import * as engineWrappers from '../../lib/engineWrappers';
import { coachPick } from '../../lib/coachVoice';
import { composeCoachInsight, getPlanAllocationByGroup } from '../../lib/coachInsight';
import { BIG11_EN_TO_RO_MAP } from '../../../engine/periodization/constants.js';
import { Sparkles } from 'lucide-react';
import { ENGINE_WORKOUT_TITLE_FALLBACK } from '../../lib/scheduleAdapterAggregate';
import { gotoPath } from '../../lib/navigation';
import { useWorkoutStore } from '../../stores/workoutStore';
import { Ripple } from '../Ripple';
import { Kicker } from '../pulse/Kicker';
import { haptic } from '../../lib/motion';
import { t } from '../../../i18n/index.js';

// ANDURA PULSE reskin (2026-05-29) — the prior warm-gold inline color tokens
// (lora/meta/lagging/override) are retired in favor of the Pulse palette
// (volt/aqua/ember + ink tokens) applied inline below. The card itself is a
// gradient surface defined by the scoped `.coach-today-card` rule in
// src/styles/global.css.

interface Props {
  onStart: () => void;
  workout?: PlannedWorkoutOutput | null;
}

// HIGH-CODE-03 — "when" label formatter. Hour-accurate under a day (e.g. a leg
// session at 18:00 read 07:00 next morning = "13h", NOT the misleading
// "yesterday"), then day buckets: 1=yesterday, 2-6=N days, 7+=last week.
// Locale-aware via i18n bundle. Pure function (testable inline).
function formatRecoveredWhen(elapsedHours: number, days: number): string {
  // Sub-day: show whole hours so a same-night/next-morning gap reads honestly.
  if (elapsedHours < 24) {
    return t('coachToday.daysSince.hoursFmt', { n: Math.max(1, Math.round(elapsedHours)) });
  }
  if (days <= 1) return t('coachToday.daysSince.yesterday');
  if (days <= 6) return t('coachToday.daysSince.daysFmt', { n: days });
  return t('coachToday.daysSince.lastWeek');
}

export function CoachTodayCard({ onStart, workout }: Props): JSX.Element {
  const navigate = useNavigate();
  // MED-CODE-21 chat5 — generic non-claim fallback. Prior 'Pull (spate &
  // biceps)' was Bugatti truth violation (hardcoded muscle-group claim shown
  // to ALL users regardless of actual plan) + D-LEGACY-064 violation (& vs
  // 'si'). Same pattern ca HIGH-CODE-03 quote engine-wire (Wave 9 74650a5f) —
  // here render-only fallback so generic copy suffices.
  //
  // i18n bridge — the engine adapter (scheduleAdapterAggregate) seeds
  // workoutTitle with the non-localized sentinel ENGINE_WORKOUT_TITLE_FALLBACK
  // when the plan has no real title. Treat that sentinel as null on the React
  // side so the locale-aware fallback fires; otherwise it would surface raw.
  // (Legacy 'Antrenament azi'/engineFallbackTitle still detected for persisted
  // plans + back-compat.)
  const engineFallbackSentinel = t('coachToday.engineFallbackTitle');
  const rawWorkoutTitle = workout?.workoutTitle;
  const isEngineFallback =
    rawWorkoutTitle === ENGINE_WORKOUT_TITLE_FALLBACK ||
    rawWorkoutTitle === 'Antrenament azi' ||
    rawWorkoutTitle === engineFallbackSentinel;
  // No real engine title (sentinel) → derive the localized title from the engine
  // SESSION TYPE (PUSH/PULL/...) so a PULL day reads "Pull", not a hardcoded
  // "Push". Only when a real sessionType is present; otherwise keep the existing
  // generic coachToday fallback (T0 fresh / loading / no plan). chained ?.
  // tolerates partial engineWrappers mocks in sibling tests.
  const sessionType = workout?.sessionType;
  const title = rawWorkoutTitle && !isEngineFallback
    ? rawWorkoutTitle
    : sessionType
      ? engineWrappers.resolveSessionTitle?.(sessionType) ?? t('coachToday.fallbackTitle')
      : t('coachToday.fallbackTitle');
  const duration = workout?.estimatedDuration ?? 0;
  // Honest ± band — the estimate is a central guess (sets x rest + per-exercise
  // transition + warmup), but real gym time varies (busy machines, longer rests).
  // Show a +/-10 min range instead of a false-precise single number. Floored at 0.
  const DURATION_BAND_MIN = 10;
  const durationLo = Math.max(0, duration - DURATION_BAND_MIN);
  const durationHi = duration + DURATION_BAND_MIN;
  const exerciseCount = workout?.exerciseCount ?? 0;
  // Pulse meta chip (mockup interfata-noua/screens-antrenor.jsx:50) — the
  // mockup hard-coded "+15%"; the engine exposes a truthful 'plus'|'normal'|
  // 'minus' intensityMod instead (no fabricated percentage — Bugatti truth).
  // Default 'normal' when no plan is loaded (T0 fresh / loading).
  const intensityMod = workout?.intensityMod ?? 'normal';
  const intensityLabel = t(`coachToday.intensity.${intensityMod}`);
  // HIGH-CODE-03 chat5 — engine-driven quote replaces hardcoded muscle-group
  // claim. Composer returns null cand T0 fresh / no qualifying recovered
  // group → fallback safe generic non-claim line via coachPick('preview').
  // Memoized: engine call runs once per mount, NU per render. Optional-
  // chained call tolerates partial engineWrappers mocks (Antrenor.test).
  //
  // MED-CODE-20 chat5 (2026-05-23) — useMemo deps [sessionsHistory, todayDate]
  // pentru recompute cand user finishes workout mid-day (sessionsHistory
  // append) sau day rollover (date string slice change). Prior `[]` empty
  // deps locked engine result la mount — user trains la 09:00, returns post-
  // workout 14:00 → recovery state changed dar quote stays stale.
  // getCoachTodayQuote() reads useWorkoutStore.getState().sessionsHistory
  // imperative (NU subscription), so dep array must trigger recompute via
  // Zustand selector subscription pe sessionsHistory.
  const sessionsHistory = useWorkoutStore((s) => s.sessionsHistory);
  // LOCAL date so the day-rollover quote recompute fires at LOCAL midnight, not
  // UTC (RO = ~02:00/03:00 local). db.js:35 rule. Audit 2026-06-07 LOW-3.
  const todayDate = tod();
  // Plan allocation of TODAY's proposed plan — the SAME truth source the why-line
  // truth-gate + lagging signal use. Declared here so the today-quote is plan-gated
  // too: a "recupereaza" line must never name a group the plan omits (a back day
  // must not say "Pectoralii recupereaza").
  const planAllocation = useMemo(
    () => getPlanAllocationByGroup(workout?.exercises),
    [workout?.exercises],
  );
  const coachQuote = useMemo<string>(() => {
    try {
      const dynamic =
        engineWrappers.getCoachTodayQuote?.(planAllocation.allocatedGroups) ?? null;
      if (dynamic !== null) {
        const whenLabel = formatRecoveredWhen(dynamic.elapsedHours, dynamic.daysSince);
        return t('coachToday.recoveredQuote', { group: dynamic.recoveredLabel, when: whenLabel });
      }
    } catch {
      // fall through to generic fallback
    }
    // Safe non-claim generic — deterministic seed 0 mirrors WorkoutPreview
    // pattern; pool entries are non-claim general motivation (NO muscle
    // recovery claims).
    return coachPick('preview', undefined, 0);
    // MED-CODE-20 — sessionsHistory + todayDate sunt SIGNAL deps intentional
    // (NU direct references in body). getCoachTodayQuote() reads
    // useWorkoutStore.getState().sessionsHistory imperative inside engine
    // wrapper; deps array trigger recompute via Zustand subscription +
    // date rollover signal. eslint-disable warranted — exhaustive-deps
    // lint cannot see indirect engine getState() read pattern.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionsHistory, todayDate, planAllocation]);
  // §F-pass2-coachtoday-04 — memo lagging signal so weaknessDetector engine
  // call NU runs every render. Null cand T0 fresh / balanced training.
  // Namespace-imported with optional-chained access: tolerates partial mocks
  // in sibling tests that stub engineWrappers without exporting
  // getLaggingSignal (Antrenor.test pattern pre-HIGH-EPSILON dispatch).
  // Recovery-cut RO group set for TODAY — shared by the lagging-line gate AND the
  // weekMakeup note gate (both must defer to a same-day recovery cut: recovery is
  // the more-recent dominant truth). recovery-cut adaptations carry RO group keys.
  const recoveryCutGroupsRo = useMemo<Set<string>>(
    () =>
      new Set<string>(
        (workout?.coachAdaptations ?? [])
          .filter((a) => a?.kind === 'recovery-cut' && typeof a.group === 'string')
          .map((a) => a.group as string),
      ),
    [workout?.coachAdaptations],
  );
  const laggingSignal = useMemo<string | null>(() => {
    try {
      return engineWrappers.getLaggingSignal?.(planAllocation, recoveryCutGroupsRo) ?? null;
    } catch {
      return null;
    }
  }, [planAllocation, recoveryCutGroupsRo]);

  // Calibration honesty signal — read ONCE here so BOTH the "still learning you"
  // line AND the narrative truth-gate (below) share one source: a confident
  // multi-session TREND claim ("it's been lagging behind") must never co-exist
  // with "still learning" — same signal, never disagreeing. Non-null = the model
  // is still immature; null = dialed in (PERSONALIZED+ → line disappears for
  // good). Recomputes when session history changes (a finished session matures
  // the model); engineWrappers reads sessionsHistory imperatively (getState).
  const calibrationSig = useMemo(() => {
    try {
      return engineWrappers.getCalibrationMaturity?.() ?? null;
    } catch {
      return null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionsHistory]);
  const calibrationImmature = calibrationSig !== null;

  // Coach Voice — the daily "why" line. ONE plain-language sentence synthesizing
  // the adaptations the engine actually applied to TODAY's plan (recovery cut /
  // weakness amp / imbalance fix / deload), surfaced ABOVE the Start CTA as the
  // first thing the user reads. composeCoachInsight returns null when NOTHING
  // adapted → the line renders nothing (graceful, no filler).
  //
  // Truth-reconciled (2026-06-05): every clause is checked against the SAME live
  // state the plan uses before it is voiced. We pass (1) the plan's real per-group
  // allocation (computed from the PROPOSED exercise list) so a "lighter on {group}"
  // claim is dropped when the plan actually allocates that group heavily, and a
  // "focus" claim can only name a group the plan really trains; and (2) the
  // calibration-immature flag so a confident "it's been lagging behind" trend
  // claim is suppressed while the model is still learning. Memoized on the inputs.
  const coachWhyLine = useMemo<string | null>(() => {
    try {
      return composeCoachInsight(workout?.coachAdaptations, {
        allocation: planAllocation,
        calibrationImmature,
      });
    } catch {
      return null;
    }
  }, [workout?.coachAdaptations, planAllocation, calibrationImmature]);

  // Calibration honesty — the "still learning you" line. The "no fabricated
  // certainty" Andura value made visible: while the model is still immature
  // (early calibration tier), say so plainly; once dialed in the signal is null
  // and the line disappears for good. Truth-only: a real "sessions remaining"
  // count when the engine exposes one; otherwise phrased WITHOUT a number.
  const calibrationLine = useMemo<string | null>(() => {
    if (calibrationSig === null) return null;
    // Nothing logged yet: "already adapting to you" would be a claim about no data.
    if (calibrationSig.sessionsCount === 0) return t('coachCalibration.first');
    // withCount vs noCount keep distinct warm copy; the count itself is no longer
    // surfaced (founder 2026-06-12 — the "N more sessions" number scared users), so
    // the line is chosen by maturity tier, not by injecting a number.
    return calibrationSig.sessionsToNext != null
      ? t('coachCalibration.withCount')
      : t('coachCalibration.noCount');
  }, [calibrationSig]);

  // No-shame return — the warm "welcome back" line. When the user returns this
  // week after missing >=1 scheduled training day EARLIER this week (a short,
  // same-week gap), surface a NO-GUILT line confirming the week already adapted
  // around the miss. The adaptive brain ALREADY rebalanced (a missed group reads
  // as lagging → M2 weakness amp pushes its volume up on the remaining fresh days
  // within MRV + recovery caps); this line is the COMMUNICATION of that truth, no
  // new logic. Hidden entirely when there is no same-week miss / cold start / the
  // user has not actually returned this week (engine returns null) — and the >14d
  // absence is owned by ReactivateCard, so the two never double up. Recomputes on
  // session-history change (a fresh log this week is the "return" trigger).
  const returnLine = useMemo<string | null>(() => {
    try {
      const sig = engineWrappers.getReturnAfterMissSignal?.() ?? null;
      if (sig === null) return null;
      return sig.missedDays === 1
        ? t('coachReturn.line_one')
        : t('coachReturn.line_other', { n: sig.missedDays });
    } catch {
      return null;
    }
    // sessionsHistory is the signal dep — getReturnAfterMissSignal reads it (and
    // the schedule) via getState() (indirect), so the lint cannot see the dep.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionsHistory]);

  // Intra-week make-up note — the SUPPORTIVE, forward-looking line that makes
  // the engine's intra-week adaptation visible (not silent). When the engine
  // ADDED make-up volume to TODAY's session for one or more groups (weekMakeup
  // .added has a positive entry), name the group(s) in a warm, no-blame line
  // ("Am adaugat putin piept azi ca sa prinzi ritmul saptamanii"). 1-2 groups
  // read naturally with "si"; 3+ collapse to a generic "cateva grupe" line.
  // When nothing was added but a deficit remains (behind-only), show an even
  // gentler forward note. Hidden entirely when both maps are empty (cold start /
  // balanced week). Pure derivation from the workout prop — no engine call.
  const weekMakeupNote = useMemo<string | null>(() => {
    try {
      const mk = workout?.weekMakeup;
      if (!mk) return null;
      // Deload precedence gate (cycle-13): a deload week is "lighter on purpose"
      // (intensity-only — it does not cut the volume budget makeup is measured
      // against, so a skipped session can still leave a makeup deficit). The
      // why-line already voices "Saptamana asta e mai usoara intentionat - deload";
      // the makeup note must NOT then say "Am adaugat putin {muscle} azi" (direct
      // contradiction for Gigel). Deload = the dominant week-level truth → suppress
      // the whole makeup note (mirrors the recovery-cut-wins precedent below).
      const isDeloadToday = (workout?.coachAdaptations ?? []).some(
        (a) => a?.kind === 'deload',
      );
      if (isDeloadToday) return null;
      const labelOf = (g: string): string => {
        const k = `coachToday.weekMakeup.label.${g}`;
        const ro = t(k);
        // i18n returns the key itself on miss → fall back to the raw EN group.
        return ro === k ? g : ro;
      };
      // Plan-allocation gate (LLM-judge Pattern B): "Am adaugat putin {group} azi"
      // must only name a group TODAY's plan actually trains. weekMakeup keys are
      // EN volume-target keys; translate to the RO Big-11 buckets the allocation
      // uses (BIG11_EN_TO_RO_MAP) before checking allocatedGroups.
      const allocated = planAllocation.allocatedGroups;
      const isAllocatedToday = (enGroup: string): boolean => {
        const roGroup = BIG11_EN_TO_RO_MAP[enGroup] ?? enGroup;
        return allocated.has(roGroup);
      };
      // Cross-line contradiction gate (cycle-7): a group can be BOTH behind on
      // the week (makeup +X) AND fatigued (recovery cut -Y). The why-line already
      // says "Lighter on your {group} - still recovering"; the makeup note must NOT
      // then say "Added a little {group} today" for the SAME muscle (opposite
      // directions across two lines). The recovery cut is the more-recent dominant
      // truth → exclude any recovery-cut group from the makeup note. recovery-cut
      // group keys are RO (shared memo above); makeup keys are EN → translate before compare.
      const isRecoveryCutToday = (enGroup: string): boolean => {
        const roGroup = BIG11_EN_TO_RO_MAP[enGroup] ?? enGroup;
        return recoveryCutGroupsRo.has(roGroup);
      };
      const positive = (m: Record<string, number>): string[] =>
        Object.entries(m)
          .filter(([, v]) => typeof v === 'number' && v > 0)
          .map(([g]) => g)
          .filter(isAllocatedToday)
          .filter((g) => !isRecoveryCutToday(g));
      const joinGroups = (groups: string[]): string =>
        groups.map(labelOf).join(t('coachToday.weekMakeup.groupsJoin'));

      const added = positive(mk.added ?? {});
      if (added.length >= 3) return t('coachToday.weekMakeup.addedMany');
      if (added.length >= 1) {
        return t('coachToday.weekMakeup.added', { groups: joinGroups(added) });
      }
      // Behind-only — gentler forward note. Soft, optional; still no blame.
      const behind = positive(mk.behind ?? {});
      if (behind.length >= 1) {
        const g = behind.length >= 3 ? null : joinGroups(behind);
        return g ? t('coachToday.weekMakeup.behind', { groups: g }) : null;
      }
      return null;
    } catch {
      return null;
    }
  }, [workout?.weekMakeup, workout?.coachAdaptations, recoveryCutGroupsRo, planAllocation]);

  // START-side double-session guard (counterpart to the PostRpe finish-side
  // confirm shipped dc9400d6). When a gym session is already logged TODAY we
  // must NOT show the normal "Start session" button — an accidental tap would
  // start/log a second session. Mirror the exact today-detection PostRpe uses
  // (todTs(s.ts) === todTs(now), tz-safe local day-key) so the two surfaces
  // agree. We keep the FIRST matching today session's ts for the delete action.
  const todaySession = useMemo(
    () =>
      sessionsHistory.find(
        (s) => Number.isFinite(s.ts) && todTs(s.ts) === todTs(Date.now()),
      ) ?? null,
    [sessionsHistory],
  );
  const deleteSession = useWorkoutStore((s) => s.deleteSession);
  // Two-tap reveal: tapping "Session logged" opens the delete / add-second
  // choice inline (no separate route — matches the lightweight reveal pattern
  // used elsewhere). Add-second is the ONLY path to a 2nd session today.
  const [revealOptions, setRevealOptions] = useState(false);

  const handleDeleteToday = (): void => {
    if (todaySession) deleteSession(todaySession.ts);
    setRevealOptions(false);
  };

  const handleOverride = (): void => {
    navigate(gotoPath('schedule-override'), { state: { scheduledSessionType: workout?.sessionType } });
  };

  // B4 — honest "de ce planul de azi" trace. decisionTrace is already built +
  // attached on the composed output (dp_decision_trace_v1 ON, hash-invisible);
  // here we just RENDER it — collapsed by default, never auto-open. Each row is
  // a localized factor label + the engine's own value token (unfired factors are
  // already OMITTED upstream — honesty enforced at build time, nothing to filter).
  // Display-only: no engine call, no derivation that could move the plan.
  const decisionTrace = Array.isArray(workout?.decisionTrace) ? workout.decisionTrace : [];
  const factorLabel = (factor: string): string => {
    const k = `coachToday.decisionTrace.factor.${factor}`;
    const label = t(k);
    return label === k ? factor : label;
  };

  return (
    <div
      className="pulse-card pulse-card-glow overflow-hidden p-[18px] mb-2.5 animate-card-rise"
      role="region"
      aria-label={t('coachToday.ariaLabel')}
      style={{ ['--wash' as string]: 'var(--volt)' }}
    >
      {/* Pulse volt glow corner (mockup interfata-noua/screens-antrenor.jsx:38
          .coach-glow) — replaces the prior brick radial. aria-hidden decoration,
          token-only volt via color-mix so every theme reads native. */}
      <div
        aria-hidden="true"
        data-testid="coach-today-gradient"
        className="absolute -top-[50px] -right-[50px] w-[180px] h-[180px] rounded-full pointer-events-none"
        style={{
          background:
            'radial-gradient(circle, color-mix(in oklab, var(--volt) 26%, transparent), transparent 68%)',
        }}
      />
      <div className="relative">
        <Kicker color="var(--volt)">{t('coachToday.kicker')}</Kicker>
      </div>
      <div className="relative font-display text-xl font-bold mt-1.5 tracking-tight leading-tight text-ink">
        {title}
      </div>
      <div
        className="relative font-serif italic mt-2 leading-relaxed text-sm"
        style={{ color: 'var(--coach-lora)' }}
        data-testid="coach-today-quote"
      >
        &ldquo;{coachQuote}&rdquo;
      </div>
      {laggingSignal && (
        <div
          data-testid="coach-today-lagging"
          className="relative font-serif italic mt-2 leading-relaxed text-xs pt-2 border-t border-dashed"
          style={{
            color: 'var(--coach-lagging)',
            borderColor: 'color-mix(in oklab, var(--ember) 35%, transparent)',
          }}
        >
          &ldquo;{laggingSignal}&rdquo;
        </div>
      )}
      {/* No plan (yet): the row keeps its place, without numbers nobody computed. */}
      <div className="relative flex gap-3.5 mt-3.5 min-h-5 text-sm text-ink2">
        {workout && (<>
        <span className="flex items-center gap-1.5">
          <Clock className="w-3.5 h-3.5" aria-hidden="true" />
          {t('coachToday.durationRange', { lo: durationLo, hi: durationHi })}
        </span>
        <span className="flex items-center gap-1.5">
          <Layers className="w-3.5 h-3.5" aria-hidden="true" />
          {t(exerciseCount === 1 ? 'coachToday.exercisesCount_one' : 'coachToday.exercisesCount_other', { n: exerciseCount })}
        </span>
        <span className="flex items-center gap-1.5" data-testid="coach-today-intensity">
          <Dumbbell className="w-3.5 h-3.5" aria-hidden="true" />
          {intensityLabel}
        </span>
        </>)}
      </div>
      {coachWhyLine && (
        /* Coach Voice — the daily "why" line. Rendered ABOVE the Start CTA as
           the first thing the user reads when the brain adapted today's plan.
           Subtle volt sparkle affordance + mono kicker, consistent with the
           card's Pulse ink tones. Hidden entirely when the composer returns null
           (nothing adapted). */
        <div
          data-testid="coach-why-line"
          className="relative flex items-start gap-2 mt-3.5 text-sm leading-relaxed text-ink2"
        >
          <Sparkles
            className="w-4 h-4 mt-0.5 shrink-0"
            aria-hidden="true"
            style={{ color: 'var(--volt)' }}
          />
          <span>{coachWhyLine}</span>
        </div>
      )}
      {calibrationLine && (
        /* Calibration honesty — the "still learning you" line. Sits just under
           the coach "why" line, in a quieter ink tone (this is humility, not a
           headline). Hidden entirely once the model is dialed in (composer
           returns null at PERSONALIZED+). */
        <div
          data-testid="coach-calibration-line"
          className="relative flex items-start gap-2 mt-2 text-xs leading-relaxed text-ink3"
        >
          <span>{calibrationLine}</span>
        </div>
      )}
      {returnLine && (
        /* No-shame return — the warm "welcome back, the week rebalanced around
           the miss" line. A quiet aqua-tinted note (reassurance, not a headline).
           Hidden entirely when there is no same-week miss / the user has not
           returned this week (engine returns null). */
        <div
          data-testid="coach-return-line"
          className="relative flex items-start gap-2 mt-2.5 text-sm leading-relaxed text-ink2"
        >
          <Sparkles
            className="w-4 h-4 mt-0.5 shrink-0"
            aria-hidden="true"
            style={{ color: 'var(--aqua)' }}
          />
          <span>{returnLine}</span>
        </div>
      )}
      {weekMakeupNote && (
        /* Intra-week make-up note — the supportive, forward-looking line that
           makes the engine's intra-week adaptation visible. A calm aqua-tinted
           note (reassurance, not an alarm), matching the no-shame return line.
           Hidden entirely when nothing was added / no outstanding deficit. */
        <div
          data-testid="coach-week-makeup-note"
          className="relative flex items-start gap-2 mt-2.5 text-sm leading-relaxed text-ink2"
        >
          <Sparkles
            className="w-4 h-4 mt-0.5 shrink-0"
            aria-hidden="true"
            style={{ color: 'var(--aqua)' }}
          />
          <span>{weekMakeupNote}</span>
        </div>
      )}
      {decisionTrace.length > 0 && (
        /* B4 — "de ce planul de azi" honest decision trace. COLLAPSED by default
           (native <details>, never auto-open) so it never crowds the card. Each
           row is a localized factor label + the engine's own value token. Hidden
           entirely when the trace is empty (flag off / cold start). */
        <details className="relative mt-3.5" data-testid="coach-today-trace">
          <summary
            className="text-xs font-medium text-ink3 cursor-pointer list-none select-none"
            aria-label={t('coachToday.decisionTrace.ariaLabel')}
          >
            {t('coachToday.decisionTrace.toggle')}
          </summary>
          <dl className="mt-2 flex flex-col gap-1.5 text-xs leading-relaxed">
            {decisionTrace.map((entry, i) => (
              <div
                key={`${entry.factor}-${i}`}
                data-testid="coach-today-trace-row"
                className="flex gap-2"
              >
                <dt className="shrink-0 font-medium text-ink2">
                  {factorLabel(entry.factor)}
                </dt>
                <dd className="text-ink3">{String(entry.value)}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}
      {todaySession ? (
        /* A gym session is already logged TODAY → the normal start CTA is
           replaced by a "Session logged" state. Tapping it reveals two
           explicit choices: delete today's session (reverts to the normal
           CTA) or opt in to a genuine second session today. */
        <div className="relative mt-4">
          <button
            type="button"
            onClick={() => {
              haptic(12);
              setRevealOptions((v) => !v);
            }}
            data-testid="coach-session-logged"
            aria-expanded={revealOptions}
            className="press-feedback w-full rounded-full py-[15px] font-semibold flex items-center justify-center gap-2 border"
            style={{
              color: 'var(--volt)',
              borderColor: 'color-mix(in oklab, var(--volt) 45%, transparent)',
              background: 'color-mix(in oklab, var(--volt) 10%, transparent)',
            }}
          >
            <CheckCircle2 className="w-[18px] h-[18px]" aria-hidden="true" />
            <span>{t('coachToday.sessionLogged')}</span>
          </button>
          {revealOptions && (
            <div className="flex flex-col gap-2.5 mt-2.5">
              <button
                type="button"
                onClick={handleDeleteToday}
                data-testid="coach-session-delete"
                className="press-feedback w-full rounded-full py-3 font-semibold text-sm flex items-center justify-center gap-2 border"
                style={{
                  color: 'var(--ember)',
                  borderColor: 'color-mix(in oklab, var(--ember) 45%, transparent)',
                }}
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" />
                {t('coachToday.deleteSessionToday')}
              </button>
              <button
                type="button"
                onClick={() => {
                  haptic(12);
                  onStart();
                }}
                data-testid="coach-session-add-second"
                className="press-feedback w-full rounded-full py-3 font-semibold text-sm flex items-center justify-center gap-2 border text-ink2"
                style={{ borderColor: 'var(--line-strong)' }}
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                {t('coachToday.addSecondToday')}
              </button>
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Wave C3 (2026-05-28) — the day's ritual launch. Ripple + haptic +
              press-feedback so the tap feels like a real commitment. Pulse swaps
              the flat brick fill for the volt→aqua gradient (the signature CTA). */}
          <button
            type="button"
            onClick={() => {
              haptic(12);
              onStart();
            }}
            data-testid="coach-today-start-cta"
            className="btn-primary-lift press-feedback pulse-grad-bg pulse-shine relative overflow-hidden w-full mt-4 rounded-full py-[15px] font-semibold flex items-center justify-center gap-2"
            style={{ color: 'var(--on-accent)' }}
          >
            <Ripple color="rgba(255,255,255,0.55)" />
            <span className="relative">{t('coachToday.startCta')}</span>
            <ArrowRight className="relative w-[18px] h-[18px]" aria-hidden="true" />
          </button>
          <div className="relative text-center mt-2.5">
            <button
              type="button"
              onClick={handleOverride}
              data-testid="coach-today-override"
              className="text-sm underline underline-offset-2 text-ink3"
            >
              {t('coachToday.overrideCta')}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
