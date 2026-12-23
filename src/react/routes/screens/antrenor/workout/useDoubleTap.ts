// The second half of a double tap (set_double_tap_v1). "Set done" makes room for the ratings, so
// a quick second touch in the same place would rate, and save, a set he was not asked about yet.
// Only the same place counts: a finger that moved to a rating is never held back.

import { useRef } from 'react';
import { isEnabled } from '../../../../../util/featureFlags.js';

const WITHIN_MS = 400;
const WITHIN_PX = 30;

export function useDoubleTap(): { touch: (x: number, y: number) => void; second: () => boolean } {
  const last = useRef({ at: 0, x: 0, y: 0, second: false });
  return {
    touch: (x, y) => {
      const { at, x: px, y: py } = last.current;
      const now = performance.now();
      last.current = { at: now, x, y, second: now - at < WITHIN_MS && Math.abs(x - px) < WITHIN_PX && Math.abs(y - py) < WITHIN_PX };
    },
    second: () => last.current.second && isEnabled('set_double_tap_v1'),
  };
}
