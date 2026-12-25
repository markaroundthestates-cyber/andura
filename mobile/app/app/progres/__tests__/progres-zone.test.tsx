// The widget's calorie tap opens Progres at the calorie zone (?zone=azi): it scrolls
// there once, and the zones above settling their height later must not yank the
// user back.

import { render, screen, fireEvent } from '@testing-library/react-native';
import { ScrollView } from 'react-native';

jest.mock('expo-router', () => ({
  __esModule: true,
  useLocalSearchParams: () => ({ zone: 'azi' }),
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: () => true },
  useFocusEffect: (cb: () => void) => {
    const { useEffect } = require('react');
    useEffect(() => {
      cb();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, like a focus
    }, []);
  },
}));

import Progres from '../index';
import { kv } from '../../../../../src/storage/kv';

// The plain classic look, kept behind classic_gym_look_v1 (the gym look: gymLook.test).
beforeEach(() => kv.setItem('_devFlags', JSON.stringify({ classic_gym_look_v1: false })));

it('scrolls to the calorie zone once, not again when the layout above settles', () => {
  const scrollTo = (ScrollView as unknown as { prototype: { scrollTo: jest.Mock } }).prototype.scrollTo;
  scrollTo.mockClear();
  render(<Progres />);
  const zone = screen.getByTestId('progres-zone-azi');
  fireEvent(zone, 'layout', { nativeEvent: { layout: { x: 0, y: 500, width: 360, height: 200 } } });
  fireEvent(zone, 'layout', { nativeEvent: { layout: { x: 0, y: 620, width: 360, height: 200 } } });
  expect(scrollTo).toHaveBeenCalledTimes(1);
  expect(scrollTo).toHaveBeenCalledWith({ y: 488, animated: true });
});
