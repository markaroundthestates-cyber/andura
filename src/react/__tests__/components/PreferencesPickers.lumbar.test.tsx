// dp_lumbar_refusal_v1 (D189 #4) — the "spate/lombar" chip in Preferinte (web).
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { PreferencesPickers } from '../../components/PreferencesPickers';
import ro from '../../../i18n/ro.json';
import en from '../../../i18n/en.json';

afterEach(() => localStorage.removeItem('_devFlags'));

const renderPickers = (onRefusedChange = vi.fn()) => {
  render(
    <PreferencesPickers refusedPatterns={[]} equipmentProfile={[]} onRefusedChange={onRefusedChange} onEquipmentChange={vi.fn()} />,
  );
  return onRefusedChange;
};

describe('lower-back refusal chip', () => {
  it('is offered and selecting it stores the engine key', () => {
    const onChange = renderPickers();
    fireEvent.click(screen.getByTestId('pref-refusal-lumbar'));
    expect(onChange).toHaveBeenCalledWith(['lumbar']);
  });

  it('has RO (no diacritics) and EN copy', () => {
    expect(ro.preferences.refusal.lumbar).toBe('Spate / lombar');
    expect(ro.preferences.refusal.lumbar).not.toMatch(/[ăâîșşțţ]/i);
    expect(en.preferences.refusal.lumbar).toBe('Lower back');
  });

  it('flag OFF: the chip is hidden', () => {
    localStorage.setItem('_devFlags', JSON.stringify({ dp_lumbar_refusal_v1: false }));
    renderPickers();
    expect(screen.queryByTestId('pref-refusal-lumbar')).toBeNull();
  });
});
