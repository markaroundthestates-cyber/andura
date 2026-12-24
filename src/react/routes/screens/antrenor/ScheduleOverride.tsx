// ══ SCHEDULE OVERRIDE — Phase 3 task_07 §C Rewrite Stub → Real ═══════════
// Per spec §2 C override picker. Calendar V1 ephemeral override per
// D-LEGACY-076 — azi only (next session resets to original preset per
// scheduleAdapter). location.state propagation drives WorkoutPreview, which
// asks the engine for a real alternative session (different-muscle) or rides
// intensityMod (easier/harder).
//
// NO DEAD BUTTONS (Bugatti) — every visible option does something REAL:
//   easier → intensityMod 'minus' (WorkoutPreview banner + session context)
//   harder → intensityMod 'plus'
//   different-muscle → engine picks the most-recovered ALTERNATIVE cluster
//     (getTodayWorkout({differentMuscle:true}) → a real different session, today
//     only, never mutates the persisted schedule)
//
// REMOVED 2026-06-02 (pending real templates — conscious gap, not silent loss):
//   - mobility: no real mobility/stretching routine exists in the engine.
//   - cardio: aerobic logging is an INLINE Antrenor-tab card (AerobicCoach /
//     BothModeAerobicCard for aerobic/both training types) — there is no
//     standalone aerobic route to navigate to. Re-add when a mobility template
//     and/or a reachable cardio-log route exist.
//
// PAR-009 SubHeader consume — mockup andura-clasic.html L1107 sub-header
// verbatim "Schimbi planul de azi?" sticky top + back-btn. Body h1
// 'Vrei alt antrenament azi?' regresat h2 (single h1 SubHeader pattern
// parity). Mockup body L1108-1119 has only `<p>` helper copy after header.
//
// Cross-refs:
//   - DECISIONS.md §D-LEGACY-076 Calendar V1 ephemeral override
//   - DECISIONS.md §D-LEGACY-064 Romanian no-diacritics rule
//   - mockup andura-clasic.html#L1106-1152 screen-schedule-override

import type { JSX } from 'react';
import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { gotoPath } from '../../../lib/navigation';
import { SubHeader } from '../../../components/SubHeader';
import { getAlternativeClusterOptions } from '../../../lib/engineWrappers';
import { useWorkoutStore } from '../../../stores/workoutStore';
import { t } from '../../../../i18n/index.js';
import type { IntensityMod } from './EnergyCheck';

export type OverrideKind = 'easier' | 'harder' | 'different-muscle';

interface OverrideOption {
  kind: OverrideKind;
  labelKey: string;
  descriptionKey: string;
}

// Label + description resolved via i18n at render time so EN/RO swap is
// wire-only (NU rewrite OVERRIDE_OPTIONS) per Daniel 2026-05-28 EN-default
// mandate.
const OVERRIDE_OPTIONS: readonly OverrideOption[] = [
  { kind: 'easier',            labelKey: 'scheduleOverride.options.easierLabel',           descriptionKey: 'scheduleOverride.options.easierDescription' },
  { kind: 'harder',            labelKey: 'scheduleOverride.options.harderLabel',           descriptionKey: 'scheduleOverride.options.harderDescription' },
  { kind: 'different-muscle',  labelKey: 'scheduleOverride.options.differentMuscleLabel',  descriptionKey: 'scheduleOverride.options.differentMuscleDescription' },
  // mobility + cardio REMOVED 2026-06-02 (no dead buttons) — see file header.
];

function intensityFor(kind: OverrideKind): IntensityMod {
  if (kind === 'easier') return 'minus';
  if (kind === 'harder') return 'plus';
  return 'normal';
}

export function ScheduleOverride(): JSX.Element {
  const navigate = useNavigate();
  // Founder 2026-08-28 — "Alta grupa" used to DECIDE for the user ("tot ce vrea ea
  // imi da"). Tapping it now reveals the engine's ranked alternatives (freshest
  // first, its own auto-pick marked) so the choice is the user's. Empty list (rest
  // day / engine throw) → the row keeps its legacy behaviour: go with the pick.
  const [groupOptions, setGroupOptions] = useState<
    ReadonlyArray<{ cluster: string; label: string; recommended: boolean }>
  >([]);
  const [groupsOpen, setGroupsOpen] = useState(false);
  // Founder 2026-10-10 ("ma duce direct la antrenament sa dau confirm, nu pot selecta
  // altceva"): on his phone the list arrived seconds after the screen, and a tap
  // before it went with the engine's pick. Until it settles the row opens the picker
  // (loading); the plan's own sessionType rides in so the list skips a recompose.
  const [groupsLoaded, setGroupsLoaded] = useState(false);
  const location = useLocation();
  const hint = (location.state as { scheduledSessionType?: unknown } | null)?.scheduledSessionType;
  const scheduledHint = typeof hint === 'string' ? hint : undefined;

  useEffect(() => {
    let cancelled = false;
    getAlternativeClusterOptions(undefined, scheduledHint)
      .then((opts) => { if (!cancelled) { setGroupOptions(opts); setGroupsLoaded(true); } })
      .catch(() => { if (!cancelled) { setGroupOptions([]); setGroupsLoaded(true); } });
    return () => { cancelled = true; };
  }, [scheduledHint]);

  const hasGroupPicker = !groupsLoaded || groupOptions.length > 0;

  // The time screen is where the minutes and today's friends are picked: a changed plan goes
  // through it too (founder 2026-12-24: no way to invite a friend after "something else").
  // A session under way already has both.
  function nextScreen(): string {
    return gotoPath(useWorkoutStore.getState().sessionStart === null ? 'time-budget' : 'workout-preview');
  }

  function handleSelect(kind: OverrideKind): void {
    if (kind === 'different-muscle' && hasGroupPicker) {
      setGroupsOpen((open) => !open);
      return;
    }
    navigate(nextScreen(), {
      state: { overrideKind: kind, intensityMod: intensityFor(kind) },
    });
  }

  function handlePickGroup(cluster: string): void {
    navigate(nextScreen(), {
      state: {
        overrideKind: 'different-muscle' satisfies OverrideKind,
        intensityMod: intensityFor('different-muscle'),
        differentMuscleCluster: cluster,
      },
    });
  }

  function handleBack(): void {
    navigate(-1);
  }

  return (
    <section className="bg-paper min-h-screen flex flex-col" data-testid="schedule-override">
      <SubHeader
        title={t('scheduleOverride.subHeaderTitle')}
        onBack={handleBack}
        testIdBack="schedule-override-back"
      />
      <div className="p-6 flex-1 animate-card-rise">
      <h2 className="font-display text-2xl font-bold text-ink tracking-tight mb-2">{t('scheduleOverride.heading')}</h2>
      <p className="text-base text-ink2 mb-6">
        {t('scheduleOverride.body')}
      </p>
      <div className="flex flex-col gap-3">
        {OVERRIDE_OPTIONS.map((opt) => {
          const isGroupRow = opt.kind === 'different-muscle';
          const expanded = isGroupRow && groupsOpen && hasGroupPicker;
          return (
            <div key={opt.kind} className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => handleSelect(opt.kind)}
                data-override-kind={opt.kind}
                {...(isGroupRow && hasGroupPicker
                  ? { 'aria-expanded': expanded }
                  : {})}
                className="pulse-card flex flex-col items-start gap-1 p-4 hover:bg-paper transition text-left"
              >
                <span className="text-base font-medium text-ink">{t(opt.labelKey)}</span>
                <span className="text-sm text-ink2">{t(opt.descriptionKey)}</span>
              </button>
              {expanded && (
                <div className="flex flex-col gap-2 pl-4" data-testid="override-group-picker">
                  <p className="text-xs uppercase tracking-wide font-semibold text-ink2">
                    {t('scheduleOverride.pickGroupHeading')}
                  </p>
                  {!groupsLoaded && (
                    <p className="text-sm text-ink2" data-testid="override-group-loading">
                      {t('scheduleOverride.loadingGroups')}
                    </p>
                  )}
                  {groupOptions.map((g) => (
                    <button
                      key={g.cluster}
                      type="button"
                      onClick={() => handlePickGroup(g.cluster)}
                      data-testid={`override-group-${g.cluster}`}
                      className="pulse-card flex items-center justify-between gap-2 p-3 hover:bg-paper transition text-left"
                    >
                      <span className="text-base text-ink">{g.label}</span>
                      {g.recommended && (
                        <span className="text-xs font-semibold text-brick">
                          {t('scheduleOverride.groupRecommended')}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
      </div>
    </section>
  );
}
