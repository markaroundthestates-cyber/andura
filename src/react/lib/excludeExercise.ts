// Excluding an exercise from the plan, from any screen (founder 2026-12-22: eight exercises sat
// on the list for weeks without his meaning it): say it, offer the way back, note where from.
import {
  addMissingEquipmentExercise,
  getExclusionInfo,
  isEquipmentMissingExercise,
  removeMissingEquipmentExercise,
  type ExclusionSource,
} from '../../engine/schedule/scheduleAdapter.js';
import { getCurrentLocale, t } from '../../i18n/index.js';
import { toast } from './toast';

const UNDO_MS = 10_000;

/**
 * Exclude `engineName` and show "X nu mai apare in plan" with "Anuleaza". `onUndo` runs after
 * the exercise is back, for whatever else the screen changed with it. Returns the new list.
 */
export function excludeExercise(engineName: string, name: string, src: ExclusionSource, onUndo?: () => void): string[] {
  const had = isEquipmentMissingExercise(engineName);
  const list = addMissingEquipmentExercise(engineName, src);
  if (!isEquipmentMissingExercise(engineName)) return list; // not saved: nothing to announce
  toast.show({
    message: t('exclusions.done', { name }),
    variant: 'success',
    durationMs: UNDO_MS,
    ...(had ? {} : {
      action: {
        label: t('exclusions.undo'),
        onPress: () => {
          if (!isEquipmentMissingExercise(engineName)) return;
          removeMissingEquipmentExercise(engineName);
          onUndo?.();
        },
      },
    }),
  });
  return list;
}

const SOURCES: readonly string[] = ['library', 'equipment', 'workout', 'calendar'];

/** "Exclus pe 22 dec · din antrenament" per excluded exercise; none for one from before. */
export function exclusionNotes(now = Date.now()): Record<string, string> {
  const locale = getCurrentLocale() === 'en' ? 'en-US' : 'ro-RO';
  const out: Record<string, string> = {};
  for (const [name, { ts, src }] of Object.entries(getExclusionInfo())) {
    const d = new Date(ts);
    const date = d.toLocaleDateString(locale, {
      day: 'numeric',
      month: 'short',
      ...(d.getFullYear() !== new Date(now).getFullYear() ? { year: 'numeric' } : {}),
    }).replace(/\./g, '');
    out[name] = src !== null && SOURCES.includes(src)
      ? t('exclusions.whenFrom', { date, source: t(`exclusions.source.${src}`) })
      : t('exclusions.when', { date });
  }
  return out;
}
