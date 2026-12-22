// Audit 2026-12-22 (classes path): the steps describe what this user will get.
import { it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { Onboarding } from '../../routes/screens/Onboarding';
import { useOnboardingStore } from '../../stores/onboardingStore';
import { setLocale } from '../../../i18n/index.js';

const DATA = { age: 38, sex: 'f', goal: 'slabire', frequency: '3', experience: 'incepator', weight: 71, height: 165 } as const;

it.each([['5', 'both', 'Zilele de sala pe saptamana. Clasele le loghezi separat, cand le faci.'], ['6', 'aerobic', 'O folosim daca adaugi mai tarziu si sala.'], ['7', 'aerobic', 'Din ea estimam caloriile de care ai nevoie si pe cele arse la clase.'], ['9', 'aerobic', 'Daca adaugi mai tarziu si sala, evitam exercitiile care o pot agrava.'], ['7', 'gym', 'Calculam volum + tonaj real.']] as const)('step %s, %s', (step, trainingType, text) => {
  setLocale('ro');
  useOnboardingStore.setState((s) => ({ completed: false, data: { ...s.data, ...DATA, trainingType } }));
  render(<MemoryRouter initialEntries={[`/onboarding/${step}`]}><Routes><Route path="/onboarding/:step" element={<Onboarding />} /></Routes></MemoryRouter>);
  expect(screen.getByText(text)).toBeTruthy();
});
