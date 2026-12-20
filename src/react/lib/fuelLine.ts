// One line for the energy screen: what the coach already counts before he answers.
import { fuelSummary } from './fuel';
import { t } from '../../i18n/index.js';

export function fuelLine(): string | null {
  const f = fuelSummary();
  if (!f) return null;
  const parts: string[] = [];
  if (f.kcal !== null) {
    const key = f.food === 'low' ? 'foodLow' : f.food === 'high' ? 'foodHigh' : 'food';
    parts.push(t(`energyCheck.fuel.${key}`, { kcal: f.kcal }));
  }
  if (f.kgPerWeek !== null) parts.push(t('energyCheck.fuel.scale', { kg: `${f.kgPerWeek > 0 ? '+' : ''}${f.kgPerWeek}` }));
  return `${t('energyCheck.fuel.prefix')}${parts.join(' · ')}`;
}
