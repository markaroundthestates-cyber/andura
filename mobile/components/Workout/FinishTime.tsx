// RN twin of src/react/components/Workout/FinishTime.tsx.

import { Text } from 'react-native';
import { useFinishText, type Finish } from '../../../src/react/routes/screens/antrenor/workout/useFinishTime';

export function FinishTime({ finish }: { finish: Finish | null }): React.JSX.Element | null {
  const text = useFinishText(finish);
  // Kept in one piece when the line has to wrap on a narrow phone.
  return text === null ? null : <Text testID="workout-finish"> ·{'\u00A0'}{text.replace(/ /g, '\u00A0')}</Text>;
}
