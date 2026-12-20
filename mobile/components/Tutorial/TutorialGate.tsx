// ══ TUTORIAL GATE (RN port) — first-session trigger + persistence ══════════
// RN twin of src/react/components/Tutorial/TutorialGate.tsx, mounted once on the
// Coach home. Shows the coach-marks ONCE for a user who never completed a
// session (durable workoutStore.sessionsHistory) and has not seen/skipped them
// (settingsStore.tutorialSeen, persisted + synced like on the web). Both "sari
// peste" and finishing the last step set the flag. Eligibility is snapshotted at
// mount, so a store change mid-walk never yanks the overlay away.

import { useRef, useState } from 'react';
import { useSettingsStore } from '../../../src/react/stores/settingsStore';
import { useWorkoutStore } from '../../../src/react/stores/workoutStore';
import { TUTORIAL_STEPS } from '../../../src/react/components/Tutorial/steps';
import { CoachMarks } from './CoachMarks';

export function TutorialGate(): React.JSX.Element | null {
  const tutorialSeen = useSettingsStore((s) => s.tutorialSeen);
  const setTutorialSeen = useSettingsStore((s) => s.setTutorialSeen);
  const hasTrainedBefore = useWorkoutStore((s) => s.sessionsHistory.length > 0);

  const eligibleRef = useRef<boolean>(!tutorialSeen && !hasTrainedBefore);
  const [open, setOpen] = useState<boolean>(eligibleRef.current);

  if (!open) return null;

  const finish = (): void => {
    setTutorialSeen(true);
    setOpen(false);
  };

  return <CoachMarks steps={TUTORIAL_STEPS} onComplete={finish} onSkip={finish} />;
}
