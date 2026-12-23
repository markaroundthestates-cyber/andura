// "· Termini la 19:42" next to the workout clock; a leaf, so its tick redraws nothing else.

import type { JSX } from 'react';
import { useFinishText, type Finish } from '../../routes/screens/antrenor/workout/useFinishTime';

export function FinishTime({ finish }: { finish: Finish | null }): JSX.Element | null {
  const text = useFinishText(finish);
  return text === null ? null : <> · <span data-testid="workout-finish" className="whitespace-nowrap">{text}</span></>;
}
