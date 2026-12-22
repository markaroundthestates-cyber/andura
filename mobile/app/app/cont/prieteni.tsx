// ══ PRIETENI (RN port, route '/app/cont/prieteni') ═════════════════════════
// RN twin of src/react/routes/screens/cont/Prieteni.tsx.
import { useCallback, useEffect, useState } from 'react';
import { ScrollView, View, Text, TextInput } from 'react-native';
import { Users, UserPlus, Clock } from 'lucide-react-native';
import { goto } from '../../../lib/nav';
import { SubHeader } from '../../../components/SubHeader';
import { Card } from '../../../components/cont/fields';
import { PulseButton } from '../../../components/pulse/PulseButton';
import { PressScale } from '../../../components/Press';
import {
  acceptFriendRequest,
  askedEmails,
  cachedFriends,
  cancelFriendRequest,
  checkPartnerInbox,
  declineFriendRequest,
  myPartnerName,
  removeFriend,
  sendFriendRequest,
  setMyPartnerName,
  type Friend,
  type FriendRequest,
  type RequestResult,
} from '../../../../src/react/lib/partner';
import { withAlpha } from '../../../lib/tokens';
import { useTheme } from '../../../lib/theme';
import { t } from '../../../../src/i18n/index.js';

const WAIT_POLL_MS = 10_000;

export default function Prieteni(): React.JSX.Element {
  const { colors } = useTheme();
  const [friends, setFriends] = useState<Friend[]>(() => cachedFriends());
  const [asked, setAsked] = useState<string[]>(() => askedEmails());
  const [requests, setRequests] = useState<FriendRequest[]>([]);
  // Untouched, the field follows the stored name: a sync that lands with the screen open
  // must not be answered with the old one.
  const [typedName, setName] = useState<string | null>(null);
  const name = typedName ?? myPartnerName();
  const [email, setEmail] = useState('');
  const [result, setResult] = useState<RequestResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);

  const refresh = useCallback(async (): Promise<void> => {
    const { requests: incoming } = await checkPartnerInbox();
    setRequests(incoming);
    setFriends(cachedFriends());
    setAsked(askedEmails());
  }, []);

  useEffect(() => {
    void refresh();
    if (asked.length === 0) return undefined;
    const id = setInterval(() => void refresh(), WAIT_POLL_MS);
    return () => clearInterval(id);
  }, [refresh, asked.length]);

  const nameOk = name.trim().length > 0;

  async function handleSend(): Promise<void> {
    setBusy(true);
    setMyPartnerName(name);
    const r = await sendFriendRequest(email);
    setBusy(false);
    setResult(r);
    if (r === 'ok') {
      setEmail('');
      setAsked(askedEmails());
    }
  }

  async function handleAnswer(req: FriendRequest, accept: boolean): Promise<void> {
    setBusy(true);
    if (accept) {
      setMyPartnerName(name);
      await acceptFriendRequest(req);
    } else {
      await declineFriendRequest(req);
    }
    setBusy(false);
    await refresh();
  }

  async function handleRemove(uid: string): Promise<void> {
    setBusy(true);
    await removeFriend(uid);
    setBusy(false);
    setConfirmRemove(null);
    setFriends(cachedFriends());
  }

  async function handleCancel(e: string): Promise<void> {
    setBusy(true);
    await cancelFriendRequest(e);
    setBusy(false);
    setAsked(askedEmails());
  }

  const inputStyle = {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface.well,
    color: colors.ink,
    fontSize: 14,
  } as const;

  return (
    <View testID="prieteni" style={{ flex: 1, backgroundColor: 'transparent' }}>
      <SubHeader title={t('partner.title')} onBack={() => goto('cont')} testIdBack="prieteni-back" />
      <ScrollView contentContainerStyle={{ padding: 20, gap: 16 }} keyboardShouldPersistTaps="handled">
        <Text style={{ fontSize: 14, color: colors.ink2, lineHeight: 20 }}>
          {t('partner.intro')}
        </Text>

        <Card style={{ padding: 16, gap: 8 }}>
          <Text style={{ fontSize: 14, fontWeight: '600', color: colors.ink }}>{t('partner.nameLabel')}</Text>
          <TextInput
            testID="prieteni-name"
            accessibilityLabel={t('partner.nameLabel')}
            value={name}
            maxLength={40}
            onChangeText={setName}
            onBlur={() => {
              if (nameOk) setMyPartnerName(name);
            }}
            placeholder={t('partner.namePlaceholder')}
            placeholderTextColor={colors.ink3}
            style={inputStyle}
          />
        </Card>

        {requests.length > 0 && (
          <Card testID="prieteni-requests" style={{ padding: 16, gap: 12 }}>
            <Text style={{ fontSize: 14, fontWeight: '600', color: colors.ink }}>{t('partner.requestsTitle')}</Text>
            {requests.map((r) => (
              <View key={r.from} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text numberOfLines={1} style={{ flex: 1, fontSize: 14, color: colors.ink }}>{r.name}</Text>
                <PressScale
                  testID={`prieteni-accept-${r.from}`}
                  hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
                  disabled={busy || !nameOk}
                  onPress={() => void handleAnswer(r, true)}
                  style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, backgroundColor: colors.brick, opacity: busy || !nameOk ? 0.5 : 1 }}
                >
                  <Text style={{ fontSize: 13, fontWeight: '600', color: colors.onBrick }}>{t('partner.request.acceptCta')}</Text>
                </PressScale>
                <PressScale
                  disabled={busy}
                  onPress={() => void handleAnswer(r, false)}
                  style={{ paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, borderWidth: 1, borderColor: colors.lineStrong }}
                >
                  <Text style={{ fontSize: 13, color: colors.ink }}>{t('partner.request.declineCta')}</Text>
                </PressScale>
              </View>
            ))}
          </Card>
        )}

        <Card testID="prieteni-list" style={{ overflow: 'hidden' }}>
          {friends.length === 0 ? (
            <Text style={{ padding: 16, fontSize: 14, color: colors.ink3, textAlign: 'center' }}>
              {t('partner.noFriends')}
            </Text>
          ) : (
            friends.map((f, i) => (
              <View
                key={f.uid}
                testID={`prieteni-friend-${f.uid}`}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 12,
                  paddingHorizontal: 16,
                  paddingVertical: 14,
                  borderBottomWidth: i === friends.length - 1 ? 0 : 1,
                  borderBottomColor: colors.line,
                }}
              >
                <View style={{ width: 36, height: 36, borderRadius: 11, borderWidth: 1, borderColor: withAlpha(colors.brick, 0.5), alignItems: 'center', justifyContent: 'center' }}>
                  <Users size={18} color={colors.brick} />
                </View>
                <Text numberOfLines={1} style={{ flex: 1, fontSize: 14, fontWeight: '600', color: colors.ink }}>
                  {f.name || t('partner.fallbackName')}
                </Text>
                {confirmRemove === f.uid ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <PressScale onPress={() => setConfirmRemove(null)}>
                      <Text style={{ fontSize: 13, color: colors.ink2 }}>{t('partner.unpairCancel')}</Text>
                    </PressScale>
                    <PressScale testID={`prieteni-remove-accept-${f.uid}`} hitSlop={{ top: 15, bottom: 15, left: 5, right: 5 }} disabled={busy} onPress={() => void handleRemove(f.uid)}>
                      <Text style={{ fontSize: 13, fontWeight: '600', color: colors.emberInk }}>{t('partner.unpairAccept')}</Text>
                    </PressScale>
                  </View>
                ) : (
                  <PressScale testID={`prieteni-remove-${f.uid}`} hitSlop={{ top: 15, bottom: 15, left: 8, right: 8 }} onPress={() => setConfirmRemove(f.uid)}>
                    <Text style={{ fontSize: 13, color: colors.brick }}>{t('partner.unpairCta')}</Text>
                  </PressScale>
                )}
              </View>
            ))
          )}
        </Card>

        {asked.length > 0 && (
          <Card testID="prieteni-asked" style={{ padding: 16, gap: 10 }}>
            <Text style={{ fontSize: 14, fontWeight: '600', color: colors.ink }}>{t('partner.askedTitle')}</Text>
            {asked.map((e) => (
              <View key={e} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Clock size={14} color={colors.ink3} />
                <Text numberOfLines={1} style={{ flex: 1, fontSize: 14, color: colors.ink2 }}>{e}</Text>
                <PressScale disabled={busy} onPress={() => void handleCancel(e)}>
                  <Text style={{ fontSize: 13, color: colors.brick }}>{t('partner.cancelRequest')}</Text>
                </PressScale>
              </View>
            ))}
          </Card>
        )}

        <Card style={{ padding: 16, gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <UserPlus size={16} color={colors.ink} />
            <Text style={{ fontSize: 14, fontWeight: '600', color: colors.ink }}>{t('partner.addTitle')}</Text>
          </View>
          <TextInput
            testID="prieteni-email"
            accessibilityLabel={t('partner.emailPlaceholder')}
            keyboardType="email-address"
            autoCapitalize="none"
            value={email}
            onChangeText={(val) => {
              setEmail(val);
              setResult(null);
            }}
            placeholder={t('partner.emailPlaceholder')}
            placeholderTextColor={colors.ink3}
            style={inputStyle}
          />
          <Text style={{ fontSize: 12, color: colors.ink3 }}>{t('partner.emailHint')}</Text>
          {result && (
            <Text testID="prieteni-result" style={{ fontSize: 13, color: result === 'ok' ? colors.ink2 : colors.emberInk }}>
              {t(`partner.requestResult.${result}`)}
            </Text>
          )}
          <PulseButton
            testID="prieteni-send"
            label={t('partner.sendRequestCta')}
            disabled={!nameOk || email.trim() === '' || busy}
            onPress={() => void handleSend()}
          />
        </Card>
      </ScrollView>
    </View>
  );
}
