// Signature Coach hero: the top third over the character art. Crest + "Coach" + the
// avatar (to Account), the date, the day title, and the 96 dp readiness ring drawn over
// the REAL score (no score: a dash, the ring still opens Energy Check). The readiness
// verdict, the "primed for a PR" pill and the energy-check call keep their testIDs.
import { Image, Pressable, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Dumbbell, Zap } from 'lucide-react-native';
import type { ReadinessOutput } from '../../../src/react/lib/engineWrappers';
import { t } from '../../../src/i18n/index.js';
import { goto } from '../../lib/nav';
import { withAlpha } from '../../lib/tokens';
import {
  Decor,
  DisplayTitle,
  SIGNATURE_FONTS,
  SIGNATURE_METRICS,
  SectionLabel,
  SignatureButton,
  SignatureReadinessRing,
  useSignature,
} from '../signature';
import { UserAvatar } from '../Avatar/UserAvatar';
import { ReadinessVerdict } from './ReadinessVerdict';

/** Longer day titles drop to the exercise-name size so they stay on two lines at most. */
const HERO_TITLE_MAX = 12;
const PACK_SHADOW = { textShadowColor: 'rgba(0,0,0,0.6)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 6 };

interface Props {
  dateLabel: string;
  /** Day title; null while the plan is loading (no provisional title). */
  title: string | null;
  subtitle: string;
  readiness: ReadinessOutput | null;
  energyCheckDoneToday: boolean;
  /** Today's check is done but the plan's readiness read is not in yet: neutral loading line. */
  readinessLoading?: boolean;
  hasTrainedBefore: boolean;
  energyCtaAnchor: (node: View | null) => void;
  avatarId: string | null;
  profileInitial: string;
  /** Error / resume / reactivate cards: they outrank the readiness ring, so they sit right under the title. */
  priority?: React.ReactNode;
}

export function SignatureCoachHero({
  dateLabel,
  title,
  subtitle,
  readiness,
  energyCheckDoneToday,
  readinessLoading = false,
  hasTrainedBefore,
  energyCtaAnchor,
  avatarId,
  profileInitial,
  priority,
}: Props): React.JSX.Element {
  const s = useSignature();
  const gutter = SIGNATURE_METRICS.gutter;
  // The gym look: the barbell stays clear above the title, and the text is protected by the
  // page colour (light or dark) instead of a black shadow.
  const gym = s.shape === 'gym';
  const shadow = gym ? null : PACK_SHADOW;
  // "Pull (back and biceps)" → a short display word + the muscles as the line under it (design: PULL / Back & biceps).
  const split = title !== null ? /^(.+?)\s*\((.+)\)\s*$/.exec(title) : null;
  const heroWord = split ? split[1] : title;
  const heroSub = split ? split[2].charAt(0).toUpperCase() + split[2].slice(1) : subtitle;
  return (
    <View testID="antrenor-signature-hero" style={{ marginHorizontal: -gutter, paddingHorizontal: gutter, marginBottom: SIGNATURE_METRICS.sectionGap }}>
      {/* Left mask: keeps the text readable over the art (the gym scene brings its own). */}
      {!gym && <Decor style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }}>
        <LinearGradient
          colors={[withAlpha(s.background, 0.55), withAlpha(s.background, 0)]}
          start={{ x: 0, y: 0 }}
          end={{ x: 0.6, y: 0 }}
          style={{ flex: 1 }}
        />
      </Decor>}

      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: SIGNATURE_METRICS.minTouch }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 1 }}>
          {s.emblem ? (
            <Decor testID="antrenor-crest">
              <Image source={s.emblem} style={{ width: 25, height: 25 }} resizeMode="contain" />
            </Decor>
          ) : gym ? (
            <Decor>
              <Dumbbell size={22} color={s.text} />
            </Decor>
          ) : null}
          <Text
            accessibilityRole="header"
            style={{ fontFamily: SIGNATURE_FONTS.bodyStrong, fontSize: 12, letterSpacing: 2, textTransform: 'uppercase', color: s.text, ...shadow }}
          >
            {t('tabs.antrenor.title')}
          </Text>
        </View>
        <Pressable
          onPress={() => goto('cont')}
          testID="antrenor-header-avatar"
          accessibilityRole="button"
          accessibilityLabel={t('cont.avatar.headerLabel')}
          hitSlop={7}
          style={{ borderRadius: 999, borderWidth: 1, borderColor: s.accent, padding: 1 }}
        >
          <UserAvatar own avatarId={avatarId} initial={profileInitial} size={32} />
        </Pressable>
      </View>

      <View style={{ paddingTop: gym ? 120 : 14, minHeight: 150 }}>
        <Text
          testID="antrenor-header-date"
          style={{ fontFamily: SIGNATURE_FONTS.label, fontSize: SIGNATURE_METRICS.label, letterSpacing: 1.35, textTransform: 'uppercase', color: s.text, ...shadow }}
        >
          {dateLabel}
        </Text>
        {heroWord !== null && (
          <DisplayTitle
            testID="antrenor-day-title"
            size={heroWord.length > HERO_TITLE_MAX ? 'name' : 'hero'}
            style={{ marginTop: 6, ...shadow }}
          >
            {heroWord}
          </DisplayTitle>
        )}
        <Text style={{ fontFamily: SIGNATURE_FONTS.bodyStrong, fontSize: 14, color: s.text, marginTop: 4, ...shadow }}>{heroSub}</Text>
      </View>

      {priority}

      <View testID="readiness-hero" style={{ flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 10 }}>
        <SignatureReadinessRing
          testID="readiness-orb-rerun"
          score={readiness ? readiness.score : null}
          onPress={() => goto('energy-check')}
          accessibilityLabel={t('antrenor.energyCheckRerunAria')}
        />
        <View style={{ flex: 1, minWidth: 0, backgroundColor: gym ? withAlpha(s.background, 0.9) : 'rgba(5, 7, 13, 0.82)', borderRadius: 12, padding: 10 }}>
          <SectionLabel header={false}>{t('readinessVerdictWidget.ariaLabel')}</SectionLabel>
          {readiness ? (
            <>
              <View style={{ marginTop: 4 }}>
                <ReadinessVerdict readiness={readiness} />
              </View>
              {readiness.canPR && (
                <View
                  testID="pulse-pill"
                  style={{
                    alignSelf: 'flex-start',
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 6,
                    marginTop: 6,
                    paddingHorizontal: 11,
                    paddingVertical: 5,
                    borderRadius: 999,
                    backgroundColor: s.accent,
                  }}
                >
                  <Zap size={12} color={s.onAccent} fill={s.onAccent} />
                  <Text style={{ flexShrink: 1, fontFamily: SIGNATURE_FONTS.label, fontSize: 11, lineHeight: 16, letterSpacing: 0.6, textTransform: 'uppercase', color: s.onAccent }}>
                    {t('antrenor.primedForPr')}
                  </Text>
                </View>
              )}
            </>
          ) : readinessLoading ? (
            <Text testID="readiness-loading" style={{ fontFamily: SIGNATURE_FONTS.body, fontSize: 14, lineHeight: 20, color: s.text, marginTop: 4, ...shadow }}>
              {t('common.loading')}
            </Text>
          ) : (
            <Text testID="readiness-empty-microcopy" style={{ fontFamily: SIGNATURE_FONTS.body, fontSize: 14, lineHeight: 20, color: s.text, marginTop: 4, ...shadow }}>
              {t(hasTrainedBefore ? 'antrenor.readinessEmptyReturning' : 'antrenor.readinessEmpty')}
            </Text>
          )}
        </View>
      </View>
      {!energyCheckDoneToday && (
        <View ref={energyCtaAnchor} collapsable={false} style={{ marginTop: 10 }}>
          <SignatureButton
            variant="secondary"
            testID="readiness-energy-check-cta"
            label={t('antrenor.energyCheckCta')}
            onPress={() => goto('energy-check')}
          />
        </View>
      )}
    </View>
  );
}
