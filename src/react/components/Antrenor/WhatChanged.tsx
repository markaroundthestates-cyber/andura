// "Ce s-a schimbat fata de data trecuta?" on the workout preview: one quiet line, the details
// under it on tap. Nothing changed = nothing drawn. The twin of mobile/components/Antrenor.
import type { JSX } from 'react';
import { useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { t } from '../../../i18n/index.js';
import type { PlannedExercise, PlannedWorkoutOutput } from '../../lib/engineWrappers';
import { changedSince, readWhatChanged } from '../../lib/whatChanged';

interface Props {
  workout: PlannedWorkoutOutput;
  exercises: ReadonlyArray<PlannedExercise>;
  pain: boolean;
  userIntensity: 'plus' | 'minus' | undefined;
}

export function WhatChanged({ workout, exercises, pain, userIntensity }: Props): JSX.Element | null {
  const [open, setOpen] = useState(false);
  const changed = useMemo(() => readWhatChanged(workout, exercises, { pain, userIntensity }), [workout, exercises, pain, userIntensity]);
  if (!changed) return null;
  return (
    <div className="mb-3">
      <button
        type="button"
        data-testid="preview-changed"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="min-h-[44px] flex items-center gap-1.5 text-left text-sm text-ink2"
      >
        {t('workout.preview.changed.cta')}
        <ChevronDown className={`w-4 h-4 flex-shrink-0${open ? ' rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open && (
        <div className="pulse-card p-3.5 flex flex-col gap-3" data-testid="preview-changed-details">
          {changed.since !== null && <p className="text-sm text-ink2">{changedSince(changed.since)}</p>}
          {changed.lines.map((line) => (
            <div key={line.text} data-testid="preview-changed-line">
              <p className="text-base text-ink">{line.text}</p>
              {line.why && <p className="text-sm text-ink2">{line.why}</p>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
