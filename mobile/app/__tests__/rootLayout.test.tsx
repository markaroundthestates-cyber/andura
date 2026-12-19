// ══ ROOT LAYOUT — the app-lifecycle sync bridge (web pagehide/visibilitychange) ══
// The PWA flushes unsent writes (a session finished on a dead signal, the 3 s push
// debounce) when the page goes hidden, and pulls on return. Native has no
// document: the root layout bridges AppState instead. Going to the background
// flushes (flushBeforeBackground), coming back pulls (livePullNow).

import { render } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';

jest.mock('../../global.css', () => ({}));
jest.mock('expo-router', () => ({
  Stack: () => null,
  usePathname: () => '/app/antrenor',
}));
jest.mock('expo-font', () => ({ useFonts: () => [true, null] }));
jest.mock('../../lib/updates', () => ({ runLaunchUpdateCheck: jest.fn() }));
jest.mock('../../lib/healthConnect', () => ({ syncHealthConnect: jest.fn(() => Promise.resolve()) }));
jest.mock('../../../src/react/lib/reactBoot', () => ({ runReactBoot: jest.fn(() => Promise.resolve()) }));
jest.mock('../../../src/react/lib/liveSync', () => ({
  livePullNow: jest.fn(() => Promise.resolve()),
  flushBeforeBackground: jest.fn(() => Promise.resolve()),
}));

import RootLayout from '../_layout';
import { livePullNow, flushBeforeBackground } from '../../../src/react/lib/liveSync';

it('flushes pending writes when the app leaves the foreground and pulls when it returns', () => {
  let onChange: ((s: AppStateStatus) => void) | undefined;
  const remove = jest.fn();
  const spy = jest.spyOn(AppState, 'addEventListener').mockImplementation((type, fn) => {
    if (type === 'change') onChange = fn as (s: AppStateStatus) => void;
    return { remove } as never;
  });
  const view = render(<RootLayout />);
  expect(onChange).toBeDefined();

  onChange!('background');
  expect(flushBeforeBackground).toHaveBeenCalledTimes(1);
  onChange!('inactive');
  expect(flushBeforeBackground).toHaveBeenCalledTimes(2);
  onChange!('active');
  expect(livePullNow).toHaveBeenCalledWith('appstate_active');

  view.unmount();
  expect(remove).toHaveBeenCalled();
  spy.mockRestore();
});
