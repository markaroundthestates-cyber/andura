// ══ OBIECTIV CARD — Target Weight + Deadline + ETA (Progres tab) ═════════
// §obiectiv-tinta 2026-05-28 Daniel verbatim "tot ce e la Obiectiv, pe toate
// themes trebuie mutat la progres undeva". Moved from Cont > Profil si tinte
// (SettingsProfile.tsx "Tinte personale") where the values were ephemeral
// local form state (discarded between visits) — useless for actual progress
// tracking. Now lives at the top of Progres tab where it logically belongs
// alongside current weight + trend, and is persisted in progresStore.
//
// Surfaces:
//   - Greutate tinta input (kg) — number, 30-250 range like SettingsProfile.
//   - Pana in input (YYYY-MM-DD) — HTML date picker (deadline desired, full
//     day precision per Daniel feedback 2026-06-01 "vreau sa aleg si ziua").
//     Legacy YYYY-MM values (month-only) hydrate by defaulting to day 01 so
//     the native date input shows a value instead of going blank.
//   - Realistic ETA derived from current weight + target + height at a safe
//     rate (0.5 kg/sapt loss / 0.25 kg/sapt gain via lib/targetEta).
//   - Subponderal guard: target below BMI 18.5 floor → warning, NO projection.
//
// Persistence: progresStore.setTargetObiectiv (zustand persist localStorage).

import type { ChangeEvent, FocusEvent, JSX } from 'react';
import { useEffect, useRef, useState } from 'react';
import { sanitizeNum } from '../ui/NumberField';
import { useProgresStore } from '../../stores/progresStore';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { getCurrentWeightKg } from '../../lib/userTdee';
import { computeTargetEta, fmtKg } from '../../lib/targetEta';
import { evaluateTargetRate, MAX_SAFE_KG_PER_WEEK, daysUntilTarget } from '../../lib/targetSafety';
import { formatDateDMY } from '../../lib/format';
import { dangerousFloorWeightKg, estimateBfDeurenbergCapped } from '../../../engine/bodyComposition.js';
import { evaluateGoalRealism } from '../../../engine/goalRealism.js';
import { isEnabled } from '../../../util/featureFlags.js';
import { t, getCurrentLocale } from '../../../i18n/index.js';

/**
 * §i18n 2026-05-28 — pluralized horizon label via t() keys. Uses CLDR-style
 * "_one" / "_other" suffix per locale (English: 1 month/2 months; Romanian:
 * 1 luna/2 luni). The pure `etaHorizonLabel` in lib/targetEta.ts still emits
 * a Romanian default for legacy non-React callers (e.g. ad-hoc CDL strings);
 * this React-side helper wraps it in i18n.
 */
function localizeEta(weeks: number): string {
  if (weeks < 8) {
    const key = weeks === 1 ? 'obiectiv.weeks_one' : 'obiectiv.weeks_other';
    return t(key, { n: weeks });
  }
  const months = Math.round(weeks / 4.345);
  const key = months === 1 ? 'obiectiv.months_one' : 'obiectiv.months_other';
  return t(key, { n: months });
}

export function ObiectivCard(): JSX.Element {
  const target = useProgresStore((s) => s.targetObiectiv);
  const setTarget = useProgresStore((s) => s.setTargetObiectiv);
  const height = useOnboardingStore((s) => s.data.height);
  // #74 goal-realism inputs (only read when the flag is ON — see below).
  const age = useOnboardingStore((s) => s.data.age);
  const sex = useOnboardingStore((s) => s.data.sex);
  const goal = useOnboardingStore((s) => s.data.goal);
  const experience = useOnboardingStore((s) => s.data.experience);
  const weight = useOnboardingStore((s) => s.data.weight);
  // §weight-continuity — canonical current weight = latest log > onboarding
  // seed (cross-screen consistency with SettingsProfile, NutritionInline etc).
  const currentWeightKg = getCurrentWeightKg();
  // §obiectiv-floor 2026-06-01 — kg-ul clamp-uit la floor-ul fiziologic (BMI 17)
  // declanseaza un mesaj vizibil. Local UI state (NU persistat): semnaleaza ca
  // valoarea introdusa a fost respinsa/ridicata, fara sa salvam o tinta letala.
  const [clampedFromKg, setClampedFromKg] = useState<number | null>(null);

  // SELECT-ALL-ON-TAP + decimal-safe buffer (2026-06-07, same fix as the set-log
  // kg/reps inputs): a type="number" field's .select() is a no-op so tapping
  // never selected-all → first keystroke inserted into the old value ("90"→"9590").
  // type="text" + inputMode="decimal" keeps the numeric keypad AND makes
  // .select() work. A LOCAL text buffer lets a mid-typed "75." survive the
  // store-driven re-render; it resyncs only when the STORED value changes
  // (the BMI-floor clamp raised it, or persisted hydration).
  const targetWeightKg = target.weightKg;
  const [weightBuffer, setWeightBuffer] = useState(() =>
    targetWeightKg != null ? String(targetWeightKg) : '',
  );
  useEffect(() => {
    setWeightBuffer(targetWeightKg != null ? String(targetWeightKg) : '');
  }, [targetWeightKg]);
  // Back leaves the field without a blur.
  const saveWeightRef = useRef<(gone?: boolean) => void>(() => {});
  useEffect(() => {
    saveWeightRef.current = saveWeight;
  });
  useEffect(() => () => saveWeightRef.current(true), []);

  const eta = computeTargetEta(target.weightKg, currentWeightKg, height ?? null);
  // §obiectiv-tinta integration (Smoke #16) — surface verdict cand ritm-ul
  // necesar depaseste cap-ul fiziologic (1.5kg/sapt). evaluateTargetRate
  // accepta YYYY-MM (daysUntilTarget interpreteaza ca ultima zi a lunii).
  const rateVerdict = evaluateTargetRate(currentWeightKg, target.weightKg, target.month);

  // #74 GOAL REALISM (dp_goal_realism_v1, default OFF) — a gentle reframe when
  // the ask is unrealistic / contradictory. Flag OFF → this whole block is inert
  // (no detection runs, no message renders) → BYTE-IDENTICAL ObiectivCard.
  // Surfaced ONCE per distinct goal-signature with a 30-day anti-spam cooldown so
  // it never nags (a goal-set advisory, not a per-session banner). The BF estimate
  // (bodyComposition two-tier Deurenberg, capped) is passed as a noisy BAND;
  // classifyBfZone defaults to the conservative zone when it's null.
  const COOLDOWN_KEY = 'goalRealism-shown';
  const COOLDOWN_MS = 30 * 24 * 60 * 60 * 1000;
  const realismFlag = (() => {
    if (!isEnabled('dp_goal_realism_v1')) return null;
    const weeks = target.month ? (() => {
      const days = daysUntilTarget(target.month);
      return days != null && days > 0 ? days / 7 : null;
    })() : null;
    const { bfPct } = estimateBfDeurenbergCapped({
      weightKg: weight ?? NaN,
      heightCm: height ?? NaN,
      ageYears: age ?? NaN,
      ...(sex ? { sex } : {}),
    });
    return evaluateGoalRealism({
      currentKg: currentWeightKg,
      targetKg: target.weightKg,
      weeks,
      bfPct,
      sex,
      goal,
      experience,
    });
  })();
  // Anti-spam: surface a flag only when this exact goal-signature hasn't been
  // shown inside the cooldown window. Computed at render; the dismiss/show stamp
  // is written when the message is actually rendered (effect below).
  const realismSignature = realismFlag
    ? `${realismFlag.type}|${realismFlag.label}|${target.weightKg}|${target.month}|${goal}`
    : null;
  const [realismDismissed, setRealismDismissed] = useState(false);
  const showRealism = (() => {
    if (realismFlag === null || realismDismissed) return false;
    try {
      const raw = localStorage.getItem(COOLDOWN_KEY);
      if (raw) {
        const prev = JSON.parse(raw) as { sig?: string; ts?: number };
        if (prev?.sig === realismSignature && typeof prev.ts === 'number' && Date.now() - prev.ts < COOLDOWN_MS) {
          return false; // same goal already reframed recently
        }
      }
    } catch { /* malformed → show */ }
    return true;
  })();
  useEffect(() => {
    if (!showRealism || realismSignature === null) return;
    try {
      localStorage.setItem(COOLDOWN_KEY, JSON.stringify({ sig: realismSignature, ts: Date.now() }));
    } catch { /* quota → best-effort */ }
  }, [showRealism, realismSignature]);

  // HTML <input type="date"> only renders its value when given a full YYYY-MM-DD.
  // A legacy month-only stored deadline (YYYY-MM) would show blank, so default
  // it to the first day of that month for display. Pure presentation — the
  // stored value is left untouched until the user actually changes it.
  const deadlineInputValue =
    target.month && /^\d{4}-\d{2}$/.test(target.month) ? `${target.month}-01` : target.month ?? '';

  // Only the text: a half-typed "8" of 88 would be raised to the floor, turn the goal
  // to Auto and cut the calories. The number counts when he leaves the field (saveWeight).
  function handleWeightChange(raw: string): void {
    setClampedFromKg(null);
    setWeightBuffer(sanitizeNum(raw, true));
  }

  /** @param gone he left the screen, by Back, by the tab bar or by locking the phone (the field is still the
   *  focused one then): a number under the floor is not written, nobody would tell him */
  function saveWeight(gone = false): void {
    const typed = Number(weightBuffer);
    const n = Number.isFinite(typed) && typed > 0 ? typed : null;
    if (n === (targetWeightKg ?? null)) {
      setWeightBuffer(n === null ? '' : String(n));
      return;
    }
    if (n === null) {
      setTarget({ weightKg: null });
      return;
    }
    // §obiectiv-floor — floor HARD fiziologic (BMI 17 la inaltimea user-ului).
    // O tinta sub el (ex: 20kg/160cm = BMI 7.8, letal) NU se salveaza ca atare —
    // o ridicam (clamp) la floor + afisam warning. Banda 17-18.5 trece (doar
    // subhealthy warning, vezi mai jos). Fara inaltime → nu putem calcula floor,
    // accept valoarea (defense-in-depth ramane in alta parte).
    const floorKg = dangerousFloorWeightKg(height ?? NaN);
    if (floorKg !== null && n < floorKg) {
      if (gone) return;
      setClampedFromKg(n);
      setWeightBuffer(String(floorKg));
      setTarget({ weightKg: floorKg });
      return;
    }
    setTarget({ weightKg: n });
  }

  function handleDeadlineChange(value: string): void {
    // HTML <input type="date"> returns YYYY-MM-DD or "". Empty → clear. The
    // full date flows straight through to the store + daysUntilTarget consumers
    // (both already accept YYYY-MM-DD with day-level precision).
    setTarget({ month: value === '' ? null : value });
  }

  return (
    <section
      className="mb-5"
      data-testid="obiectiv-card"
      aria-label={t('obiectiv.heading')}
    >
      <div className="pulse-card overflow-hidden">
        <label className="flex items-center justify-between px-4 py-3 border-b border-line">
          <span className="text-sm text-ink">{t('obiectiv.targetWeightLabel')}</span>
          <input
            type="text"
            inputMode="decimal"
            autoComplete="off"
            value={weightBuffer}
            onChange={(e: ChangeEvent<HTMLInputElement>) => handleWeightChange(e.target.value)}
            onFocus={(e: FocusEvent<HTMLInputElement>) => e.currentTarget.select()}
            onBlur={(e) => saveWeight(e.currentTarget === document.activeElement || !!e.relatedTarget?.closest('nav'))}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
            data-testid="obiectiv-target-weight-input"
            placeholder="—"
            className="w-20 px-2.5 py-1.5 text-right border border-lineStrong rounded-xl bg-paper text-ink font-mono text-sm"
          />
        </label>
        <label className="flex items-center justify-between px-4 py-3">
          <span className="text-sm text-ink">{t('obiectiv.targetMonthLabel')}</span>
          {/* Founder 2026-10-23: the native picker renders in the phone's locale
              (en-US → mm/dd/yyyy) and no attribute changes that. Show dd/mm/yyyy
              ourselves; the real <input> sits transparent on top so a tap still
              opens the native picker. */}
          <span className="relative w-36">
            <span
              aria-hidden="true"
              data-testid="obiectiv-target-month-display"
              className="block w-full px-2.5 py-1.5 text-right border border-lineStrong rounded-xl bg-paper text-ink font-mono text-[13px]"
            >
              {deadlineInputValue ? formatDateDMY(deadlineInputValue) : '—'}
            </span>
            <input
              type="date"
              value={deadlineInputValue}
              onChange={(e) => handleDeadlineChange(e.target.value)}
              onClick={(e) => { try { e.currentTarget.showPicker?.(); } catch { /* not a user gesture / unsupported */ } }}
              data-testid="obiectiv-target-month-input"
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
            />
          </span>
        </label>
      </div>
      {clampedFromKg !== null && (
        <p
          className="text-xs text-brick mt-2 px-1 leading-snug font-medium"
          role="alert"
          data-testid="obiectiv-clamped-warning"
        >
          {t('obiectiv.targetClampedWarning', {
            entered: fmtKg(clampedFromKg),
            floor: fmtKg(target.weightKg ?? 0),
          })}
        </p>
      )}
      {eta?.kind === 'subhealthy' && (
        <p
          className="text-xs text-brick mt-2 px-1 leading-snug font-medium"
          role="alert"
          data-testid="obiectiv-warning"
        >
          {t('obiectiv.subhealthyWarning', { minKg: fmtKg(eta.minKg) })}
        </p>
      )}
      {eta?.kind !== 'subhealthy' && rateVerdict?.kind === 'unsafe' && (
        <p
          className="text-xs text-brick mt-2 px-1 leading-snug font-medium"
          role="alert"
          data-testid="obiectiv-rate-warning"
        >
          {t('obiectiv.unsafeRateWarning', {
            rate: fmtKg(rateVerdict.requiredKgPerWeek),
            direction: t(
              rateVerdict.direction === 'loss'
                ? 'obiectiv.unsafeDirectionLoss'
                : 'obiectiv.unsafeDirectionGain',
            ),
            cap: String(MAX_SAFE_KG_PER_WEEK),
            safeDate: formatDateDMY(rateVerdict.safeDeadlineDate),
          })}
        </p>
      )}
      {showRealism && realismFlag && (
        <div
          className="mt-2 px-3 py-2.5 rounded-xl bg-paper2 border border-line"
          role="note"
          data-testid="goal-realism-reframe"
        >
          <p className="text-xs text-ink2 leading-snug">
            {t(realismFlag.reframeKey, realismFlag.vars)}
          </p>
          <button
            type="button"
            className="mt-1.5 text-[11px] text-ink3 underline underline-offset-2"
            data-testid="goal-realism-dismiss"
            onClick={() => setRealismDismissed(true)}
          >
            {t('common.dismiss')}
          </button>
        </div>
      )}
      {eta?.kind === 'at-target' && (
        <p
          className="text-xs text-succ mt-2 px-1 leading-snug font-medium"
          data-testid="obiectiv-at-target"
        >
          {t('obiectiv.atTarget')}
        </p>
      )}
      {eta?.kind === 'eta' && (
        <p
          className="text-xs text-ink3 mt-2 px-1 leading-snug"
          data-testid="obiectiv-eta"
        >
          {/* Show the healthy-pace PROJECTED date alongside the horizon so it is
              directly comparable to the user's chosen deadline ("By {date}")
              above — the two are different by design (desired deadline vs
              realistic pace) and looked contradictory without it (audit
              2026-06-05: "By 08/31/2026" vs "~8 months"). */}
          {t('obiectiv.etaPrefix')} {localizeEta(eta.weeks)}{' '}
          {t('obiectiv.etaByDate', {
            date: new Date(Date.now() + eta.weeks * 7 * 86_400_000).toLocaleDateString(
              getCurrentLocale() === 'ro' ? 'ro-RO' : 'en-US',
              { month: 'short', year: 'numeric' },
            ),
          })}{' '}
          {t('obiectiv.etaSuffix')}
        </p>
      )}
    </section>
  );
}
