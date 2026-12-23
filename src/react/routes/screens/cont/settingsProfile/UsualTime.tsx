// The usual workout time of each training day (dp_time_per_day_v1): one line, opened on a tap.

import { useState, type JSX } from 'react';
import { ChevronDown } from 'lucide-react';
import type { OnboardingData } from '../../../../stores/onboardingStore';
import { useScheduleStore } from '../../../../stores/scheduleStore';
import { TIME_CHOICES, withUsualMinutes } from '../../../../lib/pickedTime';
import { minutesLabel, usualRows, usualSummary } from '../../../../lib/usualTime';
import { t } from '../../../../../i18n/index.js';
import { SelectRow } from './rows';

interface UsualTimeProps {
  value: OnboardingData['usualMinutes'];
  onChange: (value: OnboardingData['usualMinutes']) => void;
}

export function UsualTime({ value, onChange }: UsualTimeProps): JSX.Element {
  const [open, setOpen] = useState(false);
  const rows = usualRows(value, useScheduleStore((s) => s.days));
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        data-testid="profile-usual-time"
        className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left border-b border-line"
      >
        <span className="text-sm text-ink">{t('settings.profile.usualTime')}</span>
        <span className="flex items-center gap-1 text-sm text-ink2 text-right" data-testid="profile-usual-time-summary">
          {usualSummary(rows)}
          <ChevronDown className={`w-4 h-4 flex-shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
        </span>
      </button>
      {open && (
        <div className="border-b border-line" data-testid="profile-usual-time-days">
          <p className="text-xs text-ink2 px-4 pt-3 leading-snug">{t('settings.profile.usualTimeHint')}</p>
          {rows.map((r) => (
            <SelectRow key={r.dayIdx} label={r.name} htmlFor={`profile-usual-time-${r.dayIdx}`} isLast>
              <select
                id={`profile-usual-time-${r.dayIdx}`}
                value={r.min ?? ''}
                onChange={(e) => onChange(withUsualMinutes(value, r.dayIdx, e.target.value === '' ? null : Number(e.target.value)))}
                data-testid={`profile-usual-time-${r.dayIdx}`}
                className="pulse-field px-2.5 py-1.5 rounded-xl text-sm"
              >
                <option value="">{minutesLabel(null)}</option>
                {TIME_CHOICES.map((min) => <option key={min} value={min}>{minutesLabel(min)}</option>)}
              </select>
            </SelectRow>
          ))}
        </div>
      )}
    </>
  );
}
