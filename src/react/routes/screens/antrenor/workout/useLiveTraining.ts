// ══ useLiveTraining — the Workout screen's half of a live session ══════════════
// Posts my beat (exercise, sets done, rest end) whenever it changes, reads the
// others' every few seconds, and raises "Randul tau" (with a short vibration) when
// the one before me in the rotation finishes a set on the exercise I am on.
// Inert outside a live session (liveSession null → no network at all).

import { useEffect, useRef, useState } from 'react';
import { useWorkoutStore } from '../../../../stores/workoutStore';
import { partnerUid } from '../../../../lib/partner';
import { BUSY_SYNC_MS, noteLiveFriends, predecessor, readLive, writeBeat, type Beat, type OrderMark, type SlotSwap } from '../../../../lib/liveSession';
import { isEnabled } from '../../../../../util/featureFlags.js';
import { toast } from '../../../../lib/toast';
import { sameLiveExercise, sameLiveName } from '../../../../lib/liveOrder';
import { t } from '../../../../../i18n/index.js';

export const LIVE_POLL_MS = 3000;
const CUE_MS = 20_000;

export interface LiveTraining {
  others: Array<{ uid: string; beat: Beat }>;
  cue: boolean;
  ended: boolean;
}

export interface LiveBusy {
  /** My busy marks (machines I deferred with "Ocupat"). */
  busy?: ReadonlyArray<OrderMark>;
  /** A friend marked my current machine busy: defer it here too; false = nothing moved. */
  onPartnerBusy?: (who: string, engineName: string) => boolean;
  /** My "Fa-l acum" marks (exercises I pulled forward). */
  now?: ReadonlyArray<OrderMark>;
  /** live_order_sync_v1: a friend's busy ('defer') or "Fa-l acum" ('now') mark, on any of
   *  my exercises. true / false = followed (moved or not, never again); null = not now
   *  (a set waits for its rating) → asked again at the next poll while the mark is fresh. */
  onPartnerOrder?: (who: string, kind: 'defer' | 'now', mark: OrderMark) => boolean | null;
  /** live_leader_v1: the slots I replaced, sent only when I am the host. */
  swaps?: ReadonlyArray<SlotSwap>;
  /** live_leader_v1: the slots the host replaced; true = my list changed. */
  onLeaderSwaps?: (who: string, swaps: ReadonlyArray<SlotSwap>) => boolean;
}

const fresh = (marks: ReadonlyArray<OrderMark>): OrderMark[] => marks.filter((b) => Date.now() - b.at < BUSY_SYNC_MS).map((b) => ({ ...b }));
const markKey = (marks: ReadonlyArray<OrderMark>): string => marks.map((b) => `${b.engineName}|${b.of ?? ''}|${b.after ?? ''}|${b.at}`).join(',');

export function useLiveTraining(
  current: { exName: string; engineName: string; of?: string | undefined; setIdx: number; sets: number } | null,
  liveBusy: LiveBusy = {},
): LiveTraining {
  const live = useWorkoutStore((s) => s.liveSession);
  const restEndsAt = useWorkoutStore((s) => s.restEndsAt);
  const sessionStart = useWorkoutStore((s) => s.sessionStart);
  const [state, setState] = useState<LiveTraining>({ others: [], cue: false, ended: false });
  const lastSeen = useRef<Record<string, Beat>>({});
  const cueUntil = useRef(0);
  // The set that gave me my turn, and the toast that said so.
  const cueFrom = useRef<{ engineName: string; setIdx: number; toastId: string } | null>(null);
  const me = partnerUid();
  const busyRef = useRef(liveBusy);
  busyRef.current = liveBusy;
  const myBusy = liveBusy.busy ?? [];
  const myBusyKey = markKey(myBusy);
  const myNow = liveBusy.now ?? [];
  const myNowKey = markKey(myNow);
  const mySwaps = liveBusy.swaps ?? [];
  const mySwapsKey = mySwaps.map((s) => `${s.of}|${s.to}`).join(',');

  const exName = current?.exName ?? '';
  const engineName = current?.engineName ?? '';
  const of = isEnabled('live_leader_v1') && current?.of !== current?.engineName ? current?.of : undefined;
  const setIdx = current?.setIdx ?? 0;
  const sets = current?.sets ?? 0;

  const lift = `${engineName}|${setIdx}`;
  const lastLift = useRef(lift);

  // The last beat, until it is delivered: one request at a time (an older one must not
  // land after a newer one), and the poll below sends it again after a lost signal.
  const unsent = useRef<{ live: { host: string; startedAt: number }; beat: Parameters<typeof writeBeat>[1] } | null>(null);
  const sending = useRef(false);
  const flush = useRef(async (): Promise<void> => {
    if (sending.current) return;
    sending.current = true;
    while (unsent.current) {
      const b = unsent.current;
      if (useWorkoutStore.getState().liveSession?.startedAt !== b.live.startedAt) break; // left it meanwhile
      if ((await writeBeat(b.live, b.beat)) === false) break;
      if (unsent.current === b) unsent.current = null;
    }
    sending.current = false;
  });

  // My beat, on every change that matters to the others.
  useEffect(() => {
    if (!live || !current) return;
    if (lift !== lastLift.current) cueUntil.current = 0; // I lifted or moved on — my turn is used
    lastLift.current = lift;
    const busy = fresh(myBusy);
    // The host leads: a guest's "Fa-l acum" and replacements stay on his phone.
    const leads = isEnabled('live_leader_v1');
    const now = leads && live.host !== me ? [] : fresh(myNow);
    const swaps = leads && live.host === me ? mySwaps.map((s) => ({ ...s })) : [];
    unsent.current = { live, beat: { exName, engineName, setIdx, sets, restEndsAt: restEndsAt ?? null, joinedAt: sessionStart ?? live.startedAt, ...(busy.length ? { busy } : {}), ...(now.length ? { now } : {}), ...(of ? { of } : {}), ...(swaps.length ? { swaps } : {}) } };
    void flush.current();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `current` / `myBusy` / `myNow` / `mySwaps` are read through their fields / keys
  }, [live, me, exName, engineName, of, setIdx, sets, restEndsAt, sessionStart, myBusyKey, myNowKey, mySwapsKey]);

  // The others' beats.
  useEffect(() => {
    if (!live || !me) return undefined;
    let alive = true;
    const tick = async (): Promise<void> => {
      if (unsent.current) void flush.current();
      const s = await readLive(live);
      if (!alive || !s) return;
      noteLiveFriends(live, s.beats);
      const pred = predecessor(live.host, me, s.beats, (b) => {
        if (isEnabled('live_leader_v1')) return sameLiveExercise([b.engineName, b.of], { engineName, name: engineName, ...(of ? { liveOf: of } : {}) });
        return isEnabled('live_order_sync_v1') ? sameLiveName(b.engineName, engineName) : b.engineName === engineName;
      });
      const pb = pred ? s.beats[pred] : undefined;
      const prev = pred ? lastSeen.current[pred] : undefined;
      if (pb && prev && prev.engineName === pb.engineName && pb.setIdx > prev.setIdx) {
        cueUntil.current = Date.now() + CUE_MS;
        try { navigator.vibrate?.(200); } catch { /* not supported */ }
        // Also over the rest card, wherever the screen is scrolled.
        cueFrom.current = { engineName: pb.engineName, setIdx: pb.setIdx, toastId: toast.show({ message: t('live.yourTurn'), variant: 'info' }) };
      } else if (cueFrom.current && pb?.engineName === cueFrom.current.engineName && pb.setIdx < cueFrom.current.setIdx) {
        // He took that set back: it is still his turn.
        toast.dismiss(cueFrom.current.toastId);
        cueFrom.current = null;
        cueUntil.current = 0;
      }
      lastSeen.current = s.beats;
      // A mark is followed once, whatever came of it — also when the workout is reopened.
      const followed = (k: string): boolean => k in useWorkoutStore.getState().followedMarks;
      const setFollowed = (k: string, at: number): void => useWorkoutStore.getState().addFollowedMark(k, at, BUSY_SYNC_MS);
      // live_leader_v1: the host's replacements first; what they change is on screen by the
      // next poll, and only then an order mark is matched against it.
      const leads = isEnabled('live_leader_v1');
      const hb = live.host === me ? undefined : s.beats[live.host];
      const swapped = leads && hb !== undefined && Array.isArray(hb.swaps)
        && busyRef.current.onLeaderSwaps?.(String(hb.name ?? ''), hb.swaps) === true;
      // live_order_sync_v1: a friend's fresh busy / "Fa-l acum" mark → the same order here,
      // on whichever of my exercises it is (the screen matches and moves), oldest first.
      // One move per poll: the next mark is matched against the list that move made.
      // Flag off: only a busy mark on the machine I am on, by exact name (below).
      const follow = busyRef.current.onPartnerOrder;
      if (follow && isEnabled('live_order_sync_v1')) {
        let moved = swapped;
        for (const [uid, b] of Object.entries(s.beats)) {
          if (uid === me || moved) continue;
          const marks = [
            ...(Array.isArray(b.busy) ? b.busy.map((m) => ['defer', m] as const) : []),
            // Only the host's "Fa-l acum" is followed (an older app still sends a guest's).
            ...(Array.isArray(b.now) && (!leads || uid === live.host) ? b.now.map((m) => ['now', m] as const) : []),
          ].sort((x, y) => x[1].at - y[1].at);
          for (const [kind, mark] of marks) {
            const k = `${uid}|${kind}|${mark.engineName}|${mark.at}`;
            if (typeof mark.engineName !== 'string' || Date.now() - mark.at >= BUSY_SYNC_MS || followed(k)) continue;
            const r = follow(String(b.name ?? ''), kind, mark);
            if (r !== null) setFollowed(k, mark.at);
            if (r === true) { moved = true; break; }
          }
        }
      } else for (const [uid, b] of Object.entries(s.beats)) {
        if (uid === me || !Array.isArray(b.busy)) continue;
        for (const mark of b.busy) {
          const k = `${uid}|${mark.engineName}|${mark.at}`;
          if (mark.engineName !== engineName || Date.now() - mark.at >= BUSY_SYNC_MS || followed(k)) continue;
          setFollowed(k, mark.at);
          busyRef.current.onPartnerBusy?.(b.name, mark.engineName);
        }
      }
      setState({
        others: Object.entries(s.beats).filter(([u]) => u !== me).map(([uid, beat]) => ({ uid, beat })),
        cue: Date.now() < cueUntil.current,
        ended: s.endedAt !== null,
      });
    };
    void tick();
    const id = setInterval(() => void tick(), LIVE_POLL_MS);
    return () => { alive = false; clearInterval(id); };
  }, [live, me, engineName, of]);

  return state;
}
