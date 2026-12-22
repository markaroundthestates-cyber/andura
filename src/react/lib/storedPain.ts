// Redoing the onboarding and answering "no problems" (founder 2026-12-22): the pain told
// before is neither deleted nor kept silently, the injury step asks. Shared by web + native.

import { recordAllPainCleared, storedPainReports } from '../../engine/injuredDayCap.js';
import { getPainPins } from '../../engine/dp/painMemory.js';
import { isEnabled } from '../../util/featureFlags.js';
import { useOnboardingStore } from '../stores/onboardingStore';
import { t } from '../../i18n/index.js';

/** What the app still remembers as painful, as labels. Empty = nothing to ask about. */
export function storedPainLabels(): string[] {
  const labels = storedPainReports().map(({ region, source }) =>
    // The onboarding asks "Genunchi", without a side; the report stores one.
    source === 'onboarding' ? t(`onboarding.options.injury.${region.split('-')[0]}`) : t(`painButton.regions.${region}`));
  for (const [exercise, pin] of Object.entries(getPainPins())) {
    labels.push(pin.region ? t(`painButton.regions.${pin.region}`) : exercise);
  }
  return [...new Set(labels)];
}

export function deleteStoredPain(): void {
  recordAllPainCleared();
}

/** The reset wiped the "Spate / lombar" refusal that a lower back told at onboarding turned
 *  on; keeping that pain keeps the refusal. */
export function keepStoredPain(): void {
  if (!isEnabled('dp_lumbar_refusal_v1')) return;
  if (!storedPainReports().some((r) => r.source === 'onboarding' && r.region === 'lombar')) return;
  const { data, setField } = useOnboardingStore.getState();
  const refused = data.refusedPatterns ?? [];
  if (!refused.includes('lumbar')) setField('refusedPatterns', [...refused, 'lumbar']);
}
