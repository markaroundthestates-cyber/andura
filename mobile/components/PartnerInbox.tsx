// ══ PARTNER INBOX (RN port) — friend requests, live invites & shared sessions ═
// RN twin of src/react/components/PartnerInbox.tsx. Mounted in AppShellLayout
// outside live workout routes. Refreshes friends (`wv2-partner` cache used by
// TimeBudget "Who's training with you today?"), incoming friend requests, live
// training invites, and shared partner sessions on open, AppState foreground,
// and every 20s while poll-worthy.

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { AppState, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { OverlayModal } from './OverlayModal';
import { router } from 'expo-router';
import Animated from 'react-native-reanimated';
import { Dumbbell, UserPlus, Users } from 'lucide-react-native';
import { t } from '../../src/i18n/index.js';
import { toast } from '../../src/react/lib/toast';
import {
  acceptFriendRequest,
  acceptPartnerSession,
  checkPartnerInbox,
  declineFriendRequest,
  dismissPartnerSession,
  myPartnerName,
  partnerPollWorthy,
  planPartnerImport,
  setMyPartnerName,
  type FriendRequest,
  type PartnerSessionMessage,
} from '../../src/react/lib/partner';
import { sessionDisplayTitle, sessionGroupType } from '../../src/react/lib/sessionTitle';
import { findLiveInvites, holdInvite, inviteOpen, markInviteAnswered, pausedSetsWaiting, type LiveInvite } from '../../src/react/lib/liveSession';
import { useWorkoutStore } from '../../src/react/stores/workoutStore';
import { toExerciseDisplay } from '../../src/react/lib/exerciseDisplay';
import { formatDateDMY } from '../../src/react/lib/format';
import { todTs } from '../../src/db.js';
import { gotoPath } from '../lib/nav';
import { PressScale } from './Press';
import { useTheme } from '../lib/theme';

const POLL_MS = 20_000;

function emitPartnersUpdated(): void {
  try {
    if (typeof globalThis.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
      globalThis.dispatchEvent(new CustomEvent('andura:partners'));
    }
  } catch {
    // non-fatal
  }
}

export function PartnerInbox(): React.JSX.Element | null {
  const { colors } = useTheme();
  const [queue, setQueue] = useState<PartnerSessionMessage[]>([]);
  const [requests, setRequests] = useState<FriendRequest[]>([]);
  const [invites, setInvites] = useState<LiveInvite[]>([]);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState(() => myPartnerName());

  const refresh = useCallback(async () => {
    try {
      const { sessions, requests: incoming } = await checkPartnerInbox();
      emitPartnersUpdated();
      setQueue((cur) => (cur.length > 0 ? cur : sessions));
      setRequests((cur) => (cur.length > 0 ? cur : incoming));
      // A paused workout may be days old: it does not hold the invite back.
      const inWorkout = useWorkoutStore.getState().sessionStart !== null;
      const live = inWorkout ? [] : await findLiveInvites();
      // Replaced, not kept: a session that ended since is no longer one to join.
      setInvites(live.filter(inviteOpen));
    } catch {
      // Offline / transient network errors never disrupt the shell.
    }
  }, []);

  useEffect(() => {
    void refresh();
    const onSynced = (): void => {
      void refresh();
    };
    if (typeof globalThis.addEventListener === 'function') {
      globalThis.addEventListener('andura:synced', onSynced);
    }
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') void refresh();
    });
    const id = setInterval(() => {
      if (AppState.currentState === 'active' && partnerPollWorthy()) {
        void refresh();
      }
    }, POLL_MS);
    return () => {
      if (typeof globalThis.removeEventListener === 'function') {
        globalThis.removeEventListener('andura:synced', onSynced);
      }
      sub.remove();
      clearInterval(id);
    };
  }, [refresh]);

  const invite = invites[0];
  const req = invite ? undefined : requests[0];
  const msg = invite || req ? undefined : queue[0];

  if (invite) {
    const type = sessionGroupType({
      exercises: invite.plan.exercises.map((e) => ({
        engineName: e.engineName,
        sets: Array.from({ length: e.sets }),
      })),
    });
    const what = type ? t(`workout.sessionTitle.${type}`) : t('postRpe.fallbackTitle');
    const answerInvite = (join: boolean): void => {
      if (join) holdInvite(invite.plan);
      else markInviteAnswered(invite);
      setInvites((cur) => cur.slice(1));
      if (join) {
        router.push({
          pathname: gotoPath('workout-preview') as never,
          params: { livePlan: JSON.stringify(invite.plan) },
        } as never);
      }
    };
    return (
      <PartnerSheet testId="live-invite" onDismiss={() => answerInvite(false)}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          <Dumbbell size={20} color={colors.brick} />
          <Text style={{ flex: 1, fontSize: 16, fontWeight: '700', color: colors.ink }}>
            {t('live.invite.title', { name: invite.plan.hostName, what })}
          </Text>
        </View>
        <Text style={{ fontSize: 14, color: colors.ink2, marginBottom: 16 }}>
          {t('live.invite.body', { count: invite.plan.exercises.length })}
        </Text>
        {pausedSetsWaiting() && (
          <Text testID="live-invite-paused" style={{ fontSize: 14, color: colors.ink, marginBottom: 16 }}>
            {t('live.invite.pausedNote')}
          </Text>
        )}
        <PressScale
          testID="live-invite-join"
          accessibilityRole="button"
          onPress={() => answerInvite(true)}
          style={{
            paddingVertical: 13,
            borderRadius: 14,
            backgroundColor: colors.brick,
            alignItems: 'center',
            marginBottom: 10,
          }}
        >
          <Text style={{ fontSize: 16, fontWeight: '600', color: colors.onBrick }}>
            {t('live.invite.joinCta', { name: invite.plan.hostName })}
          </Text>
        </PressScale>
        <PressScale
          testID="live-invite-skip"
          accessibilityRole="button"
          onPress={() => answerInvite(false)}
          style={{
            paddingVertical: 13,
            borderRadius: 14,
            backgroundColor: colors.paper2,
            borderWidth: 1,
            borderColor: colors.lineStrong,
            alignItems: 'center',
          }}
        >
          <Text style={{ fontSize: 16, fontWeight: '600', color: colors.ink }}>
            {t('live.invite.skipCta')}
          </Text>
        </PressScale>
      </PartnerSheet>
    );
  }

  if (req) {
    const needsName = myPartnerName() === '';
    const answerRequest = async (accept: boolean): Promise<void> => {
      if (busy) return;
      setBusy(true);
      if (accept) {
        if (needsName) setMyPartnerName(name);
        const ok = await acceptFriendRequest(req);
        emitPartnersUpdated();
        toast.show({
          message: t(ok ? 'partner.request.acceptedToast' : 'partner.request.failedToast', { name: req.name }),
          variant: ok ? 'success' : 'error',
        });
      } else {
        await declineFriendRequest(req);
      }
      setBusy(false);
      setRequests((cur) => cur.slice(1));
    };
    return (
      <PartnerSheet testId="partner-request" onDismiss={() => void answerRequest(false)}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          <UserPlus size={20} color={colors.brick} />
          <Text style={{ flex: 1, fontSize: 16, fontWeight: '700', color: colors.ink }}>
            {t('partner.request.title', { name: req.name })}
          </Text>
        </View>
        <Text style={{ fontSize: 14, color: colors.ink2, marginBottom: 16 }}>
          {t('partner.request.body', { name: req.name })}
        </Text>
        {needsName && (
          <View style={{ marginBottom: 16 }}>
            <Text style={{ fontSize: 14, fontWeight: '600', color: colors.ink, marginBottom: 6 }}>
              {t('partner.nameLabel')}
            </Text>
            <TextInput
              testID="partner-request-name"
              accessibilityLabel={t('partner.nameLabel')}
              value={name}
              maxLength={40}
              onChangeText={setName}
              placeholder={t('partner.namePlaceholder')}
              placeholderTextColor={colors.ink3}
              style={{
                paddingHorizontal: 12,
                paddingVertical: 10,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: colors.line,
                backgroundColor: colors.paper2,
                color: colors.ink,
                fontSize: 14,
              }}
            />
          </View>
        )}
        <PressScale
          testID="partner-request-accept"
          accessibilityRole="button"
          disabled={busy || (needsName && name.trim() === '')}
          onPress={() => void answerRequest(true)}
          style={{
            paddingVertical: 13,
            borderRadius: 14,
            backgroundColor: colors.brick,
            alignItems: 'center',
            marginBottom: 10,
            opacity: busy || (needsName && name.trim() === '') ? 0.55 : 1,
          }}
        >
          <Text style={{ fontSize: 16, fontWeight: '600', color: colors.onBrick }}>
            {t('partner.request.acceptCta')}
          </Text>
        </PressScale>
        <PressScale
          testID="partner-request-decline"
          accessibilityRole="button"
          disabled={busy}
          onPress={() => void answerRequest(false)}
          style={{
            paddingVertical: 13,
            borderRadius: 14,
            backgroundColor: colors.paper2,
            borderWidth: 1,
            borderColor: colors.lineStrong,
            alignItems: 'center',
            opacity: busy ? 0.55 : 1,
          }}
        >
          <Text style={{ fontSize: 16, fontWeight: '600', color: colors.ink }}>
            {t('partner.request.declineCta')}
          </Text>
        </PressScale>
      </PartnerSheet>
    );
  }

  if (!msg) return null;

  const plan = planPartnerImport(msg.session);
  const title = sessionDisplayTitle({
    title: msg.session.title,
    exercises: plan.exercises.length > 0 ? plan.exercises : msg.session.exercises,
  });

  async function answer(add: boolean): Promise<void> {
    if (!msg || busy) return;
    setBusy(true);
    if (add) {
      await acceptPartnerSession(msg);
      toast.show({ message: t('partner.inbox.addedToast'), variant: 'success' });
    } else {
      await dismissPartnerSession(msg);
    }
    setBusy(false);
    setQueue((cur) => cur.slice(1));
  }

  return (
    <PartnerSheet testId="partner-inbox" onDismiss={() => void answer(false)}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 }}>
        <Users size={20} color={colors.brick} />
        <Text style={{ flex: 1, fontSize: 16, fontWeight: '700', color: colors.ink }}>
          {t('partner.inbox.title', { name: msg.name })}
        </Text>
      </View>
      <Text testID="partner-inbox-session" style={{ fontSize: 14, color: colors.ink2, marginBottom: 12 }}>
        {title} · {formatDateDMY(todTs(msg.session.ts))}
      </Text>
      {plan.exercises.length > 0 ? (
        <View testID="partner-inbox-exercises" style={{ gap: 4, marginBottom: 12 }}>
          {plan.exercises.map((e) => (
            <Text key={e.exerciseId + (e.engineName ?? '')} style={{ fontSize: 14, color: colors.ink }}>
              {toExerciseDisplay(e.engineName ?? e.exerciseName).name} · {e.sets.length} x {e.sets[0]?.kg ?? 0} kg
            </Text>
          ))}
        </View>
      ) : (
        <Text style={{ fontSize: 14, color: colors.ink2, marginBottom: 12 }}>
          {t('partner.inbox.nothingForYou')}
        </Text>
      )}
      {plan.skipped.length > 0 && (
        <Text testID="partner-inbox-skipped" style={{ fontSize: 12, color: colors.ink2, marginBottom: 12 }}>
          {t('partner.inbox.skipped', { names: plan.skipped.join(', ') })}
        </Text>
      )}
      <Text style={{ fontSize: 14, color: colors.ink, marginBottom: 16 }}>{t('partner.inbox.question')}</Text>
      {plan.exercises.length > 0 && (
        <PressScale
          testID="partner-inbox-add"
          accessibilityRole="button"
          disabled={busy}
          onPress={() => void answer(true)}
          style={{
            paddingVertical: 13,
            borderRadius: 14,
            backgroundColor: colors.brick,
            alignItems: 'center',
            marginBottom: 10,
            opacity: busy ? 0.55 : 1,
          }}
        >
          <Text style={{ fontSize: 16, fontWeight: '600', color: colors.onBrick }}>
            {t('partner.inbox.addCta')}
          </Text>
        </PressScale>
      )}
      <PressScale
        testID="partner-inbox-no"
        accessibilityRole="button"
        disabled={busy}
        onPress={() => void answer(false)}
        style={{
          paddingVertical: 13,
          borderRadius: 14,
          backgroundColor: colors.paper2,
          borderWidth: 1,
          borderColor: colors.lineStrong,
          alignItems: 'center',
          opacity: busy ? 0.55 : 1,
        }}
      >
        <Text style={{ fontSize: 16, fontWeight: '600', color: colors.ink }}>{t('partner.inbox.noCta')}</Text>
      </PressScale>
    </PartnerSheet>
  );
}

function PartnerSheet({
  testId,
  onDismiss,
  children,
}: {
  testId: string;
  onDismiss: () => void;
  children: ReactNode;
}): React.JSX.Element {
  const { colors, isDark } = useTheme();
  return (
    <OverlayModal onRequestClose={onDismiss}>
      <View style={{ flex: 1, justifyContent: 'flex-end' }}>
        <Pressable
          testID={`${testId}-backdrop`}
          accessible={false}
          onPress={onDismiss}
          style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(5, 7, 14, 0.68)' }]}
        />
        <Animated.View>
          <View
            testID={testId}
            accessibilityViewIsModal
            style={{
              backgroundColor: colors.surface.sheet,
              borderTopLeftRadius: 22,
              borderTopRightRadius: 22,
              borderTopWidth: 1,
              borderColor: colors.line,
              paddingTop: 18,
              paddingHorizontal: 22,
              paddingBottom: 28,
            }}
          >
            <View
              style={{
                alignSelf: 'center',
                width: 36,
                height: 4,
                borderRadius: 2,
                backgroundColor: colors.lineStrong,
                opacity: 0.45,
                marginBottom: 14,
              }}
            />
            {children}
          </View>
        </Animated.View>
      </View>
    </OverlayModal>
  );
}
