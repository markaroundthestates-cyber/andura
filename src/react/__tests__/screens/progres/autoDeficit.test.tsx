// Founder 2026-12-22: the goal "Auto" says in plain words when it means a calorie deficit.
import type { JSX } from 'react';
import { beforeEach, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { ObiectivGoalCard } from '../../../components/Progres/ObiectivGoalCard';
import { TDEEStrip } from '../../../components/Progres/TDEEStrip';
import { Onboarding } from '../../../routes/screens/Onboarding';
import { useOnboardingStore } from '../../../stores/onboardingStore';
import { useProgresStore } from '../../../stores/progresStore';
import { setLocale } from '../../../../i18n/index.js';

const NOTE = 'Auto inseamna acum deficit caloric: mananci mai putin decat consumi, ca sa slabesti.';
const Probe = (): JSX.Element => <p data-testid="sub">{(useLocation().state as { pendingSub: string }).pendingSub}</p>;

function profile(goal: 'auto' | 'forta', targetKg: number | null) {
  useOnboardingStore.setState((s) => ({ data: { ...s.data, age: 40, sex: 'm', goal, frequency: '3', experience: 'incepator', weight: 80, height: 180 } }));
  useProgresStore.setState((s) => ({ weightLog: [], targetObiectiv: { ...s.targetObiectiv, weightKg: targetKg } }));
}
function show(el: JSX.Element) {
  render(<MemoryRouter><Routes><Route path="/" element={el} /><Route path="*" element={<Probe />} /></Routes></MemoryRouter>);
}
const wizard = (step: number) => render(<MemoryRouter initialEntries={[`/onboarding/${step}`]}><Routes><Route path="/onboarding/:step" element={<Onboarding />} /></Routes></MemoryRouter>);

beforeEach(() => { localStorage.clear(); setLocale('ro'); });

it('Auto active in a deficit: the goal card and the nutrition badge say it', () => {
  profile('auto', 70);
  show(<><ObiectivGoalCard /><TDEEStrip /></>);
  expect(screen.getByTestId('obiectiv-auto-deficit')).toHaveTextContent(NOTE);
  expect(screen.getByTestId('tdee-faza-badge')).toHaveTextContent('Faza: Auto (deficit caloric)');
});

it('Auto active without a deficit says nothing', () => {
  profile('auto', 80);
  show(<><ObiectivGoalCard /><TDEEStrip /></>);
  expect(screen.queryByTestId('obiectiv-auto-deficit')).toBeNull();
  expect(screen.getByTestId('tdee-faza-badge')).toHaveTextContent(/Auto$/);
});

it('a phase picked by hand is not presented as Auto in a deficit', () => {
  profile('auto', null);
  localStorage.setItem('phase-override', JSON.stringify('MAINTENANCE'));
  useOnboardingStore.setState((s) => ({ data: { ...s.data, weight: 110 } }));
  show(<ObiectivGoalCard />);
  expect(screen.queryByTestId('obiectiv-auto-deficit')).toBeNull();
});

it('switching to Auto shows it before confirming', () => {
  profile('forta', null);
  useOnboardingStore.setState((s) => ({ data: { ...s.data, weight: 110 } }));
  show(<ObiectivGoalCard />);
  expect(screen.queryByTestId('obiectiv-auto-deficit')).toBeNull();
  fireEvent.click(screen.getByTestId('obiectiv-row-auto'));
  expect(screen.getByTestId('sub')).toHaveTextContent(NOTE);
});

it('the onboarding goal step says it when the target already tells (onboarding redone)', () => {
  profile('forta', 70);
  wizard(4);
  expect(screen.getByTestId('onb-goal-auto')).toHaveTextContent(NOTE);
});

it('the onboarding summary says it once weight and height are known', () => {
  profile('auto', null);
  useOnboardingStore.setState((s) => ({ data: { ...s.data, weight: 110 } }));
  wizard(10);
  expect(screen.getByTestId('onb-auto-deficit')).toHaveTextContent(NOTE);
});

it('no note in the summary at a healthy weight', () => {
  profile('auto', null);
  useOnboardingStore.setState((s) => ({ data: { ...s.data, weight: 72 } }));
  wizard(10);
  expect(screen.queryByTestId('onb-auto-deficit')).toBeNull();
});
