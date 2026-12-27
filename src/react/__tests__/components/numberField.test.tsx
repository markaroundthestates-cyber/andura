// The decimal comma (2026-12-27): "12,5" typed in a kg box was saved as 125 kg and asked again
// at the next workout. A comma is a decimal point in every number box, web and phone.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { useState } from 'react';
import { NumberField, sanitizeNum } from '../../components/ui/NumberField';
import { PersonalSection } from '../../routes/screens/cont/settingsProfile/PersonalSection';
import { useOnboardingStore } from '../../stores/onboardingStore';
import type { OnboardingData } from '../../stores/onboardingStore';

describe('sanitizeNum', () => {
  it.each([
    ['12,5', '12.5'], ['12.5', '12.5'], ['12,', '12.'], ['12.', '12.'], [',5', '.5'], [',', '.'], ['', ''],
    ['12..5', '12.5'], ['12,,5', '12.5'], ['12,.5', '12.5'], ['12.5,', '12.5'],
    ['1.234,5', '1234.5'], ['1,234.5', '1234.5'], ['1.234,', '1234.'], ['1.234', '1.234'],
    ['12,5 kg', '12.5'], [' 82,5kg', '82.5'], ['kg. 12,5', '12.5'], ['12,5 kg x 8', '12.5'], ['12,5kgx8', '12.5'], ['80-85', '80'], ['7a5', '75'], ['abc', ''],
  ])('a weight: "%s" is "%s"', (raw, text) => {
    expect(sanitizeNum(raw, true)).toBe(text);
  });

  it.each([
    ['12', '12'], ['12,5', '12.5'], ['12.5', '12.5'], ['2.400', '2400'], ['2,400', '2400'], ['2 400', '2400'], ['12 5', '12'], ['8 rep', '8'], ['8-10', '8'], ['3x12', '3'],
  ])('a whole number, cut by its field: "%s" is "%s"', (raw, text) => {
    expect(sanitizeNum(raw, false)).toBe(text);
  });
});

/** Key by key, each on top of what the field shows. */
function typeKeys(input: HTMLInputElement, keys: string): void {
  fireEvent.change(input, { target: { value: '' } });
  for (const key of keys) fireEvent.change(input, { target: { value: input.value + key } });
}

describe('number boxes', () => {
  it.each([['12,5', '12.5'], ['1.234,5', '1234.5'], [',5', '0.5']])('kg typed as "%s" is %s', (keys, kg) => {
    function Box() {
      const [n, setN] = useState(10);
      return <><NumberField value={n} onChange={setN} allowDecimal inputMode="decimal" testId="box" className="" /><i data-testid="n">{n}</i></>;
    }
    render(<Box />);
    typeKeys(screen.getByTestId('box') as HTMLInputElement, keys);
    expect(screen.getByTestId('n').textContent).toBe(kg);
  });

  it('the profile weight and age', () => {
    function Section() {
      const [draft, setDraft] = useState<OnboardingData>({ ...useOnboardingStore.getState().data, age: 31, weight: 81 });
      return <><PersonalSection draft={draft} update={(k, v) => setDraft((d) => ({ ...d, [k]: v }))} /><i data-testid="n">{`${draft.age} ${draft.weight}`}</i></>;
    }
    render(<Section />);
    typeKeys(screen.getByTestId('profile-weight-input') as HTMLInputElement, '82,5');
    typeKeys(screen.getByTestId('profile-age-input') as HTMLInputElement, '3,5');
    expect(screen.getByTestId('n').textContent).toBe('3 82.5');
    typeKeys(screen.getByTestId('profile-weight-input') as HTMLInputElement, '');
    expect(screen.getByTestId('n').textContent).toBe('3 null');
  });

  // In a phone or browser set to English, type="number" drops the comma: 3,5 becomes 35.
  it('no screen uses type="number"', () => {
    const src = join(process.cwd(), 'src/react');
    const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.tsx') && !f.includes('__tests__'));
    expect(files.length).toBeGreaterThan(100);
    const bad = files.filter((f) => /^\s*type="number"/m.test(readFileSync(join(src, f), 'utf8')));
    expect(bad).toEqual([]);
  });
});
