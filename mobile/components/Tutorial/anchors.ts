// ══ TUTORIAL ANCHORS — the RN stand-in for the web's querySelector(testid) ══
// The PWA coach-marks find their target by data-testid in the DOM. RN has no
// such lookup, so a target registers itself under the same id (the step's
// `anchor`) with a ref callback, and CoachMarks measures it in window
// coordinates. A host View is needed (collapsable={false} on Android) so there is
// something real to measure.

import { useCallback } from 'react';

export interface Measurable {
  measureInWindow: (cb: (x: number, y: number, width: number, height: number) => void) => void;
}

export interface WindowRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const anchors = new Map<string, Measurable>();

/** Ref callback that registers the element under `id` while it is mounted. */
export function useTutorialAnchor(id: string): (node: Measurable | null) => void {
  return useCallback(
    (node: Measurable | null) => {
      if (node) anchors.set(id, node);
      else anchors.delete(id);
    },
    [id],
  );
}

/** Window rect of a node; null when it is missing or not laid out (zero area). */
export function measureNode(node: Measurable | null | undefined): Promise<WindowRect | null> {
  if (!node || typeof node.measureInWindow !== 'function') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      node.measureInWindow((x, y, width, height) => {
        resolve(width > 0 && height > 0 ? { x, y, width, height } : null);
      });
    } catch {
      resolve(null);
    }
  });
}

/** Window rect of the registered anchor, or null when it is not on screen. */
export function measureAnchor(id: string | null): Promise<WindowRect | null> {
  return id ? measureNode(anchors.get(id)) : Promise.resolve(null);
}
