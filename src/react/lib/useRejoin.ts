// ══ useRejoin — the live session I left, while the host is still in it ═════════
// Founder 2026-12-22: no dialog asks again, but the Coach hub keeps one line that takes him
// back in one tap. Web and native. No network without a session left on this device.

import { useCallback, useEffect, useState } from 'react';
import { useWorkoutStore } from '../stores/workoutStore';
import { findLeftSession, forgetLeft, hasLeft, type LiveInvite } from './liveSession';

const POLL_MS = 20_000;
const inFront = (): boolean => typeof document === 'undefined' || document.visibilityState !== 'hidden';

/** `rejoin` puts this workout back in the live session; false = it ended in the meantime. */
export function useRejoin(): { left: LiveInvite | null; rejoin: () => Promise<boolean> } {
  const idle = useWorkoutStore((s) => s.sessionStart === null && s.pausedSnapshot === null);
  const [left, setLeft] = useState<LiveInvite | null>(null);

  useEffect(() => {
    if (!idle) { setLeft(null); return undefined; }
    let gone = false;
    const check = async (): Promise<void> => {
      if (!inFront()) return;
      const found = hasLeft() ? await findLeftSession() : null;
      if (!gone) setLeft(found);
    };
    void check();
    const id = setInterval(() => { void check(); }, POLL_MS);
    return () => { gone = true; clearInterval(id); };
  }, [idle]);

  const rejoin = useCallback(async (): Promise<boolean> => {
    const now = await findLeftSession();
    const s = useWorkoutStore.getState();
    if (!now || s.sessionStart !== null || s.pausedSnapshot !== null) { setLeft(null); return false; }
    // What the preview's Start does for an invite.
    s.setSessionContext({ intensityMod: s.sessionEnergy?.intensityMod ?? 'normal', painContext: null });
    s.setSessionPlanOptions({ livePlan: now.plan });
    s.setLiveSession({ host: now.host, startedAt: now.plan.startedAt });
    forgetLeft(now);
    return true;
  }, []);

  return { left, rejoin };
}
