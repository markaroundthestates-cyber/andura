// ══ CONT — Tab 4 of 4 (RN port, W6a) ═════════════════════════════════════
// RN twin of src/react/routes/screens/cont/Cont.tsx (the account hub). Markup
// rewritten div/span/button → View/Text/Pressable; ALL else kept verbatim:
// the SECTIONS map + every row `target` navigation, the JWT profile wire
// (getUserProfileDisplay), the streak Pill (useWorkoutStore.streak), i18n keys
// (cont.* / tabs.cont.title) and every testID (cont-home, cont-account-*,
// cont-section-*, cont-row-*, cont-version*).
//
// Navigation: web used react-router `navigate(gotoPath(target))`; here the RN
// nav shim `goto(target)` (mobile/lib/nav.ts → expo-router push) consumes the
// SAME GotoScreen vocabulary, single-source via the shared web navigation.ts.
// (W6b ports the rest of the cont sub-screens; the rows whose targets are not
// yet ported still navigate — the leaf routes are placeholders until then.)

import { useEffect, useState } from 'react';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { useReducedMotion } from '../../../lib/useReducedMotion';
import { ScrollView, View, Text, Pressable, Image } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Entrance } from '../../../components/motion/Entrance';
import { PressableScale } from '../../../components/motion/PressableScale';
import {
  User,
  Bell,
  Sparkles,
  Palette,
  SlidersHorizontal,
  ShieldCheck,
  Dumbbell,
  Building2,
  Users,
  Database,
  AlertTriangle,
  LifeBuoy,
  Megaphone,
  ChevronRight,
  Flame,
  Pencil,
} from 'lucide-react-native';
import { goto } from '../../../lib/nav';
import type { GotoScreen } from '../../../lib/nav';
import { getUserProfileDisplay } from '../../../components/cont/userProfile';
import { useWorkoutStore } from '../../../../src/react/stores/workoutStore';
import { useAerobicStore } from '../../../../src/react/stores/aerobicStore';
import { getStreakStats } from '../../../../src/react/lib/prHistoryAggregate';
import { getUnseenCount } from '../../../../src/react/lib/announcements';
import { useSettingsStore } from '../../../../src/react/stores/settingsStore';
import { UserAvatar } from '../../../components/Avatar/UserAvatar';
import { useSkin } from '../../../lib/skins/skinStore';
import { AvatarPicker } from '../../../components/Avatar/AvatarPicker';
import { Card, ZoneHeading } from '../../../components/cont/fields';
import { withAlpha } from '../../../lib/tokens';
import { Decor, DisplayTitle, SIGNATURE_FONTS, SectionLabel, useSignature } from '../../../components/signature';
import { useTheme } from '../../../lib/theme';
import { getCurrentLocale, t } from '../../../../src/i18n/index.js';

interface ContRow {
  id: string;
  labelKey: string;
  Icon: typeof User;
  danger?: boolean;
  target?: GotoScreen;
  unseenBadge?: boolean;
}

interface ContSection {
  id: 'cont' | 'antrenament' | 'aplicatie' | 'date-legal' | 'ajutor' | 'danger';
  titleKey: string;
  rows: ContRow[];
  danger?: boolean;
}

// 1:1 with PWA src/react/routes/screens/cont/Cont.tsx SECTIONS (6 grouped sections).
const SECTIONS: readonly ContSection[] = [
  {
    id: 'cont',
    titleKey: 'cont.sections.cont',
    rows: [
      { id: 'noutati', labelKey: 'cont.rows.noutati', Icon: Megaphone, target: 'cont-noutati', unseenBadge: true },
      { id: 'profile', labelKey: 'cont.rows.profile', Icon: User, target: 'settings-profile' },
      { id: 'subscription', labelKey: 'cont.rows.subscription', Icon: Sparkles, target: 'settings-subscription' },
    ],
  },
  {
    id: 'antrenament',
    titleKey: 'cont.sections.antrenament',
    rows: [
      { id: 'prefs', labelKey: 'cont.rows.prefs', Icon: SlidersHorizontal, target: 'settings-prefs' },
      { id: 'exercitii-echipament', labelKey: 'cont.rows.exercitiiEchipament', Icon: Dumbbell, target: 'cont-exercitii-echipament' },
      { id: 'sala-mea', labelKey: 'cont.rows.salaMea', Icon: Building2, target: 'cont-sala-mea' },
      { id: 'prieteni', labelKey: 'cont.rows.prieteni', Icon: Users, target: 'cont-prieteni' },
    ],
  },
  {
    id: 'aplicatie',
    titleKey: 'cont.sections.aplicatie',
    rows: [
      { id: 'appearance', labelKey: 'cont.rows.appearance', Icon: Palette, target: 'settings-appearance' },
      { id: 'notifications', labelKey: 'cont.rows.notifications', Icon: Bell, target: 'settings-notifications' },
    ],
  },
  {
    id: 'date-legal',
    titleKey: 'cont.sections.dateLegal',
    rows: [
      { id: 'datele-mele', labelKey: 'cont.rows.dateleMele', Icon: Database, target: 'cont-datele-mele' },
      { id: 'confidentialitate-termeni', labelKey: 'cont.rows.confidentialitateTermeni', Icon: ShieldCheck, target: 'cont-confidentialitate-termeni' },
    ],
  },
  {
    id: 'ajutor',
    titleKey: 'cont.sections.ajutor',
    rows: [
      { id: 'ajutor-despre', labelKey: 'cont.rows.ajutorDespre', Icon: LifeBuoy, target: 'cont-ajutor-despre' },
    ],
  },
  {
    id: 'danger',
    titleKey: 'cont.sections.danger',
    danger: true,
    rows: [{ id: 'danger', labelKey: 'cont.rows.danger', Icon: AlertTriangle, danger: true, target: 'settings-danger' }],
  },
];

const FILL = { position: 'absolute' as const, top: 0, left: 0, right: 0, bottom: 0 };

export default function Cont() {
  const { colors } = useTheme();
  const handleRowPress = (target: GotoScreen | undefined): void => {
    if (target) goto(target);
  };

  const profile = getUserProfileDisplay();
  const emailLocalPart = profile.email.split('@')[0] ?? '';
  const hasRealName = profile.name.length > 0 && profile.name !== emailLocalPart;
  const firstName = profile.name.split(' ')[0] || profile.name;
  const primaryLine = hasRealName ? firstName : profile.email || t('cont.accountFallback');
  const subtitle = hasRealName ? profile.email : profile.email ? '' : t('cont.emailFallback');

  useWorkoutStore((s) => s.streak);
  useWorkoutStore((s) => s.lastStreakDate);
  useAerobicStore((s) => s.sessions);
  const streak = getStreakStats().currentStreak;
  const avatarId = useSettingsStore((s) => s.avatarId ?? null);
  const setAvatarId = useSettingsStore((s) => s.setAvatar);
  const reduced = useReducedMotion();
  const sweep = useSharedValue(0);
  const [cardWidth, setCardWidth] = useState(0);
  useEffect(() => {
    sweep.value = reduced ? 0 : withRepeat(withSequence(
      withTiming(1, { duration: 2475, easing: Easing.inOut(Easing.ease) }),
      withTiming(1, { duration: 2025 }),
      withTiming(0, { duration: 0 }),
    ), 2);
  }, [reduced, sweep]);
  const shine = useAnimatedStyle(() => ({
    transform: [{ translateX: cardWidth * 0.38 * (3.9 * sweep.value - 1.3) }, { skewX: '-18deg' }],
  }));

  const [pickerOpen, setPickerOpen] = useState(false);
  // With a character theme the picture is the theme's, so changing it means changing the theme.
  const skinned = useSkin() !== null;
  const sig = useSignature();
  const signed = sig.shape !== 'plain';
  const GroupPanel = signed ? View : Card;
  const [opened, setOpened] = useState('');
  const ro = signed && getCurrentLocale() === 'ro';
  const groups = signed ? SECTIONS.filter(s => !s.danger).map(s => {
    const rows = [...s.rows];
    if (s.id === 'cont') return { ...s, rows: rows.filter(r => !r.unseenBadge) };
    if (s.id === 'aplicatie') rows.push(...SECTIONS.flatMap(x => x.rows.filter(r => r.unseenBadge)));
    if (s.id === 'ajutor') rows.push(...SECTIONS.flatMap(x => x.rows.filter(r => r.danger)));
    return { ...s, rows };
  }) : SECTIONS;
  // Signature look (a pack with a signature); older packs keep the standard layout.
  const streakUnit = streak === 1 ? t('stats.streakUnit_one') : t('stats.streakUnit_other');
  const unseenAnnouncements = getUnseenCount();

  return (
    <ScrollView
      testID="cont-home"
      style={{ flex: 1, backgroundColor: 'transparent' }}
      contentContainerStyle={{ paddingTop: 16, paddingHorizontal: 20, paddingBottom: 24 }}
    >
      {/* Pulse header — display wordmark (tabs.cont.title); Signature: emblem + spaced label. */}
      {sig.shape === 'gym' ? (
        <View style={{ marginBottom: 16 }}>
          <SectionLabel header={false} style={{ color: sig.text }}>Andura</SectionLabel>
          <DisplayTitle size="name" style={{ marginTop: 4 }}>{t('tabs.cont.title')}</DisplayTitle>
        </View>
      ) : signed ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 16 }}>
          {sig.emblem ? (
            <Decor>
              <Image source={sig.emblem} style={{ width: 26, height: 26 }} resizeMode="contain" />
            </Decor>
          ) : null}
          <Text accessibilityRole="header" style={{ fontFamily: SIGNATURE_FONTS.label, fontSize: 13, letterSpacing: 2.6, textTransform: 'uppercase', color: sig.text }}>
            {t('tabs.cont.title')}
          </Text>
        </View>
      ) : (
      <Text className="font-display" style={{ fontSize: 24, fontFamily: 'SpaceGrotesk-Bold', color: colors.ink, marginBottom: 16 }}>
        {t('tabs.cont.title')}
      </Text>
      )}

      {/* Account card — tappable illustrated UserAvatar + aqua halo + pencil badge + Flame streak. */}
      <Entrance delay={0}>
      <Card seal style={{ marginBottom: pickerOpen ? 4 : 0 }}>
        <View onLayout={(e) => setCardWidth(e.nativeEvent.layout.width)} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 18 }}>
          <Pressable
            onPress={() => (skinned ? goto('settings-appearance') : setPickerOpen((v) => !v))}
            testID="cont-account-initial"
            accessibilityRole="button"
            accessibilityLabel={t('cont.avatar.change')}
            style={{ position: 'relative' }}
          >
            <UserAvatar own avatarId={avatarId} initial={profile.initial} size={signed ? 62 : 54} halo />
            <LinearGradient
              colors={colors.ctaPair}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={{
                position: 'absolute',
                right: -2,
                bottom: -2,
                width: 22,
                height: 22,
                borderRadius: 11,
                borderWidth: 2.5,
                borderColor: colors.paper,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Pencil size={10} color={colors.onAccent} strokeWidth={2.4} />
            </LinearGradient>
          </Pressable>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text
              testID="cont-account-name"
              className="font-display"
              numberOfLines={1}
              style={{ fontFamily: 'SpaceGrotesk-Bold', fontSize: 16, color: colors.ink }}
            >
              {primaryLine}
            </Text>
            {subtitle ? (
              <Text testID="cont-account-email" numberOfLines={1} style={{ fontFamily: 'Manrope', fontSize: 14, color: colors.ink2 }}>
                {subtitle}
              </Text>
            ) : null}
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: withAlpha(colors.accent.volt, 0.16), borderWidth: 1, borderColor: withAlpha(colors.accent.volt, 0.45) }}>
            <Flame size={13} color={colors.olive} />
            <Text style={{ fontFamily: 'SpaceMono-Bold', textTransform: 'uppercase', fontSize: 11, color: colors.olive }}>
              {`${streak} ${streakUnit}`}
            </Text>
          </View>
        </View>
        {!reduced && cardWidth > 0 && (
          <Animated.View pointerEvents="none" style={[{ position: 'absolute', top: 0, bottom: 0, width: '38%' }, shine]}>
            <LinearGradient colors={['transparent', 'rgba(255,255,255,0.5)', 'transparent']}
              start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ flex: 1 }} />
          </Animated.View>
        )}
      </Card>
      {pickerOpen && (
        <View style={{ marginBottom: 16 }}>
          <AvatarPicker
            currentId={avatarId}
            initial={profile.initial}
            onConfirm={(nextId) => {
              setAvatarId(nextId);
              setPickerOpen(false);
            }}
            onCancel={() => setPickerOpen(false)}
          />
        </View>
      )}
      </Entrance>

      {groups.map((section, sIdx) => (
        <Entrance key={section.id} delay={60 + sIdx * 55}>
        <View testID={`cont-section-${section.id}`}>
          {signed ? null : <ZoneHeading danger={section.danger ?? false}>{t(section.titleKey)}</ZoneHeading>}
          <GroupPanel style={signed ? { borderBottomWidth: 1, borderBottomColor: colors.lineStrong } : undefined}>
            {signed && (
              <Pressable accessibilityRole="button" accessibilityState={{ expanded: opened === section.id }}
                testID={`focus-group-${section.id}`} onPress={() => setOpened(opened === section.id ? '' : section.id)}
                style={{ minHeight: 76, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 6, paddingVertical: 10 }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontFamily: 'Manrope-Bold', fontSize: 16, color: colors.ink }}>
                    {(ro ? ['Profil si abonament','Antrenament','Aplicatie','Date si confidentialitate','Ajutor si acces']
                      : ['Profile & plan','Training','App','Data & privacy','Help & access'])[sIdx]}
                    {section.id === 'aplicatie' && unseenAnnouncements > 0 ? '  (' + unseenAnnouncements + ')' : ''}
                  </Text>
                  <Text style={{ color: colors.ink2, fontSize: 12, marginTop: 3 }}>
                    {section.rows.map(r => t(r.labelKey)).join('  ·  ')}
                  </Text>
                </View>
                <ChevronRight color={sig.accent} size={19} style={{ transform: [{ rotate: opened === section.id ? '90deg' : '0deg' }] }} />
              </Pressable>
            )}
            {(!signed || opened === section.id) && section.rows.map((row, idx) => {
              const Icon = row.Icon;
              const isLast = idx === section.rows.length - 1;
              const color = row.danger ? colors.brickDark : colors.ink;
              const iconColor = signed && !row.danger ? sig.accent : color;
              return (
                <PressableScale
                  key={row.id}
                  testID={`cont-row-${row.id}`}
                  accessibilityRole="button"
                  disabled={!row.target}
                  onPress={() => handleRowPress(row.target)}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 12,
                    paddingHorizontal: 16,
                    paddingVertical: 14,
                    borderBottomWidth: isLast ? 0 : 1,
                    borderBottomColor: colors.line,
                    opacity: row.target ? 1 : 0.5,
                  }}
                >
                  <View
                    style={{
                      width: 36,
                      height: 36,
                      borderRadius: 11,
                      alignItems: 'center',
                      justifyContent: 'center',
                      backgroundColor: signed ? 'transparent' : colors.paper,
                    }}
                  >
                    <Icon size={20} color={iconColor} />
                    {/* PWA: unseen-count badge on the icon chip (gradient pill + count). */}
                    {row.unseenBadge && unseenAnnouncements > 0 ? (
                      <LinearGradient
                        testID="cont-noutati-unseen"
                        accessibilityLabel={t('announcements.unseenBadge', { count: unseenAnnouncements })}
                        colors={colors.ctaPair}
                        start={{ x: 0, y: 0 }}
                        end={{ x: 1, y: 1 }}
                        style={{
                          position: 'absolute',
                          top: -4,
                          right: -4,
                          minWidth: 16,
                          height: 16,
                          paddingHorizontal: 4,
                          borderRadius: 8,
                          borderWidth: 2,
                          borderColor: colors.paper,
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <Text style={{ fontFamily: 'Manrope-Bold', fontSize: 9, lineHeight: 11, color: colors.onAccent }}>
                          {unseenAnnouncements}
                        </Text>
                      </LinearGradient>
                    ) : null}
                  </View>
                  <Text style={{ flex: 1, fontSize: 14, fontFamily: 'Manrope-SemiBold', color }}>{t(row.labelKey)}</Text>
                  <ChevronRight size={20} color={signed ? sig.accent : colors.ink3} strokeWidth={1.6} />
                </PressableScale>
              );
            })}
          </GroupPanel>
        </View>
        </Entrance>
      ))}

      {/* Version footer — terse version + soft serif tagline. */}
      <View style={{ alignItems: 'center', marginTop: 24, marginBottom: 8 }}>
        <Text testID="cont-version" style={{ fontFamily: 'Manrope', fontSize: 12, color: colors.ink3 }}>
          {t('cont.version')}
        </Text>
        <Text
          testID="cont-version-tagline"
          className="font-serif"
          style={{ fontFamily: 'SpaceGrotesk', fontStyle: 'italic', fontSize: 12, color: colors.ink3, marginTop: 4 }}
        >
          {t('cont.versionTagline')}
        </Text>
      </View>
    </ScrollView>
  );
}
