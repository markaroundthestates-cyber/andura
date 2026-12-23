// Audit 2026-12-22 (classes path): the steps describe what this user will get.
import { it, expect } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { Onboarding } from '../../routes/screens/Onboarding';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { setLocale } from '../../../i18n/index.js';

const DATA = { age: 38, sex: 'f', goal: 'slabire', frequency: '3', experience: 'incepator', weight: 71, height: 165 } as const;

it.each([['5', 'both', 'Zilele de sala pe saptamana. Clasele le loghezi separat, cand le faci.'], ['7', 'aerobic', 'Din ea estimam caloriile de care ai nevoie si pe cele arse la clase.'], ['7', 'gym', 'Ne ajuta sa alegem greutati potrivite si sa calculam caloriile.']] as const)('step %s, %s', (step, trainingType, text) => {
  setLocale('ro');
  useOnboardingStore.setState((s) => ({ completed: false, data: { ...s.data, ...DATA, trainingType } }));
  render(<MemoryRouter initialEntries={[`/onboarding/${step}`]}><Routes><Route path="/onboarding/:step" element={<Onboarding />} /></Routes></MemoryRouter>);
  expect(screen.getByText(text)).toBeTruthy();
});

// Founder 2026-12-22: classes only is not asked what only shapes a gym plan.
it('classes only walks past experience and injury, and finishes without them', () => {
  setLocale('ro');
  useOnboardingStore.setState((s) => ({ completed: false, data: { ...s.data, ...DATA, experience: null, trainingType: 'aerobic' } }));
  render(<MemoryRouter initialEntries={['/onboarding/5']}><Routes><Route path="/onboarding/:step" element={<Onboarding />} /><Route path="/app/antrenor" element={<p>gata</p>} /></Routes></MemoryRouter>);
  expect(screen.getByText('5 din 8')).toBeTruthy();
  const next = () => fireEvent.click(screen.getByTestId('onb-next'));
  next();
  expect(screen.getByTestId('onboarding-step-7')).toBeTruthy();
  fireEvent.click(screen.getByTestId('onb-back'));
  expect(screen.getByTestId('onboarding-step-5')).toBeTruthy();
  next();
  next();
  expect(screen.getByTestId('onboarding-step-8')).toBeTruthy();
  next();
  expect(screen.getByTestId('onb-summary')).toBeTruthy();
  expect(screen.queryByText('Experienta')).toBeNull();
  next();
  expect(screen.getByText('gata')).toBeTruthy();
  expect(useOnboardingStore.getState().completed).toBe(true);
});
