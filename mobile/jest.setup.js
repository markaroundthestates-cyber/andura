// Jest setup — RN test infra foundation (Wave 2b).
// jest-expo preset + @testing-library/react-native. The jest-expo preset wires
// react-native + the Expo module mocks; Reanimated 3's official jest mock
// (registered via its package "jest" entry under the preset) turns worklets
// into plain synchronous JS, so withTiming/withRepeat resolve instantly and
// useSharedValue is a plain object — components mount without a native bridge.
//
// AccessibilityInfo.isReduceMotionEnabled (queried by useReducedMotion) already
// resolves to false under the RN jest mock, so no extra stub is needed here.

import '@testing-library/react-native';

// Native player: absent under jest.
jest.mock('expo-video', () => ({
  VideoView: 'VideoView',
  useVideoPlayer: () => ({ playing: false, addListener: () => ({ remove: () => {} }) }),
}));

// Long app timers (the 3 s sync debounce in src/firebase.js, the post-save desktop feed)
// outlive a test file and keep its worker alive ("failed to exit gracefully"), or fire
// after teardown. Track the ones armed on real timers and clear what is left after each file.
const realSetTimeout = global.setTimeout;
const realClearTimeout = global.clearTimeout;
const pendingLongTimers = new Set();
global.setTimeout = function trackedSetTimeout(fn, ms, ...rest) {
  const id = realSetTimeout(function run(...args) {
    pendingLongTimers.delete(id);
    return typeof fn === 'function' ? fn(...args) : undefined;
  }, ms, ...rest);
  if (ms >= 1000) pendingLongTimers.add(id);
  return id;
};
global.clearTimeout = function trackedClearTimeout(id) {
  pendingLongTimers.delete(id);
  return realClearTimeout(id);
};
afterAll(() => {
  for (const id of pendingLongTimers) realClearTimeout(id);
  pendingLongTimers.clear();
});
