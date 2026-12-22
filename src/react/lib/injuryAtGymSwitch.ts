// Classes only skips the injury step of the onboarding. When he adds the gym later (Profil),
// the same question is asked there, once, and Save waits for it: the first gym plan must know
// about a bad back. Shared by web + native.

import { useState } from 'react';
import { applyDeclaredInjury, useOnboardingStore } from '../stores/onboardingStore';
import type { OnboardingData, OnboardingInjury } from '../stores/onboardingStore';
import { deleteStoredPain, keepStoredPain, storedPainLabels } from './storedPain';

export interface InjuryAtGymSwitch {
  asked: boolean;
  /** null = not answered yet. */
  injury: OnboardingInjury | null;
  pick: (v: OnboardingInjury) => void;
  /** "No problems" with pain still stored: what to delete or keep. Empty = nothing to ask. */
  storedPain: string[];
  answerStored: (v: 'delete' | 'keep') => void;
  answered: boolean;
  /** Right after the profile is written; returns what the form must now hold. */
  commit: () => Partial<OnboardingData>;
}

export function useInjuryAtGymSwitch(draft: OnboardingData): InjuryAtGymSwitch {
  const data = useOnboardingStore((s) => s.data);
  const [injury, setInjury] = useState<OnboardingInjury | null>(null);
  const [stored, setStored] = useState<'delete' | 'keep' | null>(null);
  const asked = data.trainingType === 'aerobic' && draft.trainingType !== 'aerobic' && data.injury === undefined;
  const storedPain = asked && injury === 'none' && stored === null ? storedPainLabels() : [];
  return {
    asked,
    injury,
    pick: (v) => { setInjury(v); setStored(null); },
    storedPain,
    answerStored: setStored,
    answered: !asked || (injury !== null && storedPain.length === 0),
    commit: () => {
      if (!asked || injury === null) return {};
      useOnboardingStore.getState().setField('injury', injury);
      applyDeclaredInjury();
      if (stored === 'delete') deleteStoredPain();
      if (stored === 'keep') keepStoredPain();
      const { refusedPatterns } = useOnboardingStore.getState().data;
      return { injury, ...(refusedPatterns ? { refusedPatterns } : {}) };
    },
  };
}
