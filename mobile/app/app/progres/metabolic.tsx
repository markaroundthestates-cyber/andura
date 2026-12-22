// ══ METABOLIC — '/app/progres/metabolic' (APK only, metabolic_screen_v1) ═══
// One message: roughly how many logged kcal a day keep the weight steady, or why we
// cannot say yet. Everything comes from metabolicView; colours only from useTheme.

import { useCallback, useState } from 'react';
import { InteractionManager, Pressable, ScrollView, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { ChevronDown, ChevronRight, ChevronUp } from 'lucide-react-native';
import { readMetabolicView } from '../../../../src/react/lib/metabolicScreen';
import { ledgerProgress } from '../../../../src/react/lib/metabolicLedger';
import type { MetabolicView } from '../../../../src/react/lib/metabolicScreen';
import { formatDateDMY } from '../../../../src/react/lib/format';
import { SubHeader } from '../../../components/SubHeader';
import { ProgresCard } from '../../../components/Progres/ProgresCard';
import { SIGNATURE_METRICS, SignatureButton, useSignature } from '../../../components/signature';
import { PressScale } from '../../../components/Press';
import { goBack, gotoPath } from '../../../lib/nav';
import { useTheme } from '../../../lib/theme';
import { t } from '../../../../src/i18n/index.js';

/** Straight to the private events, far down the preferences. */
function openEvents(): void {
  router.push({ pathname: gotoPath('settings-prefs'), params: { section: 'events' } } as never);
}

export default function Metabolic(): React.JSX.Element {
  const { colors } = useTheme();
  const sig = useSignature();
  const signed = sig.shape !== 'plain';
  const [view, setView] = useState<MetabolicView | null>(null);
  const [testing, setTesting] = useState<ReturnType<typeof ledgerProgress>>(null);
  const [open, setOpen] = useState(false);

  // On every return (a weigh-in or an event may have been added), after the transition.
  useFocusEffect(
    useCallback(() => {
      const task = InteractionManager.runAfterInteractions(() => {
        setView(readMetabolicView());
        setTesting(ledgerProgress());
      });
      return () => task.cancel();
    }, []),
  );

  const Chevron = open ? ChevronUp : ChevronDown;
  return (
    <View style={{ flex: 1 }}>
      <SubHeader title={t('progres.metabolic.title')} onBack={goBack} testIdBack="metabolic-back" />
      <ScrollView testID="metabolic-screen" contentContainerStyle={{ padding: signed ? SIGNATURE_METRICS.gutter : 24, paddingBottom: 48 }}>
        <ProgresCard glow seal style={{ padding: 20, marginBottom: 16 }} testID={view ? `metabolic-${view.kind}` : 'metabolic-loading'}>
          {view ? <Message view={view} /> : <Body>{t('progres.metabolic.loading')}</Body>}
        </ProgresCard>
        {view?.heldDate && (
          <Body testID="metabolic-held" style={{ marginBottom: 16 }}>
            {t('progres.metabolic.held', { date: formatDateDMY(view.heldDate) })}
          </Body>
        )}
        {view?.kind === 'estimate' && (
          <ProgresCard style={{ marginBottom: 16 }}>
            <Pressable
              testID="metabolic-sure"
              accessibilityRole="button"
              accessibilityState={{ expanded: open }}
              onPress={() => setOpen((o) => !o)}
              style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16 }}
            >
              <Text style={{ fontFamily: 'Manrope-SemiBold', fontSize: 15, color: colors.ink }}>{t('progres.metabolic.sureTitle')}</Text>
              <Chevron size={18} color={colors.ink2} />
            </Pressable>
            {open && <Body testID="metabolic-sure-body" style={{ paddingHorizontal: 16, paddingBottom: 16 }}>{t('progres.metabolic.sureBody')}</Body>}
            {open && testing && (
              <Body testID="metabolic-testing" style={{ marginTop: 0, paddingHorizontal: 16, paddingBottom: 16 }}>{t('progres.metabolic.testing', testing)}</Body>
            )}
          </ProgresCard>
        )}
        {view && (signed ? (
          <SignatureButton
            testID="metabolic-changed"
            variant="secondary"
            label={t('progres.metabolic.changed')}
            onPress={openEvents}
            trailingIcon={<ChevronRight size={18} color={sig.accent} />}
          />
        ) : (
          <PressScale
            testID="metabolic-changed"
            accessibilityRole="button"
            onPress={openEvents}
            style={{ flexDirection: 'row', alignItems: 'center', padding: 16, borderRadius: 14, borderWidth: 1, borderColor: colors.lineStrong }}
          >
            <Text style={{ flex: 1, fontFamily: 'Manrope-SemiBold', fontSize: 15, color: colors.ink }}>{t('progres.metabolic.changed')}</Text>
            <ChevronRight size={18} color={colors.ink2} />
          </PressScale>
        ))}
      </ScrollView>
    </View>
  );
}

function Message({ view }: { view: MetabolicView }): React.JSX.Element {
  switch (view.kind) {
    case 'estimate':
      return (
        <>
          <Title>{t('progres.metabolic.estimateTitle', { kcal: view.kcal })}</Title>
          <Body testID="metabolic-range" strong>
            {view.range ? t('progres.metabolic.range', view.range) : t('progres.metabolic.rangeUnknown')}
          </Body>
          <Body>{t('progres.metabolic.basis', { weighIns: view.weighIns, foodDays: view.foodDays })}</Body>
          <Body>{t('progres.metabolic.unit')}</Body>
        </>
      );
    case 'adjusting':
      return (
        <>
          <Title>{t('progres.metabolic.adjustingTitle')}</Title>
          <Body>{t('progres.metabolic.adjustingBody')}</Body>
          {view.last && (
            <Body testID="metabolic-last" strong>
              {t('progres.metabolic.adjustingLast', { kcal: view.last.kcal, date: formatDateDMY(view.last.date) })}
            </Body>
          )}
        </>
      );
    case 'paused':
      return (
        <>
          <Title>{t('progres.metabolic.pausedTitle')}</Title>
          <Body>{t('progres.metabolic.pausedBody')}</Body>
        </>
      );
    case 'thin':
      return (
        <>
          <Title>{t('progres.metabolic.needTitle')}</Title>
          <Body>{t('progres.metabolic.thinBody')}</Body>
        </>
      );
    case 'need':
      return (
        <>
          <Title>{t('progres.metabolic.needTitle')}</Title>
          <Body>{t('progres.metabolic.needBody')}</Body>
          {view.foodDays > 0 && <Left testID="metabolic-need-food" label={t('progres.metabolic.needFood')} n={view.foodDays} />}
          {view.weighIns > 0 && <Left testID="metabolic-need-weigh-ins" label={t('progres.metabolic.needWeighIns')} n={view.weighIns} />}
        </>
      );
  }
}

function Title({ children }: { children: string }): React.JSX.Element {
  const { colors } = useTheme();
  return (
    <Text accessibilityRole="header" style={{ fontFamily: 'SpaceGrotesk-Bold', fontSize: 24, lineHeight: 30, color: colors.ink }}>
      {children}
    </Text>
  );
}

function Body({ children, strong = false, testID, style }: {
  children: string;
  strong?: boolean;
  testID?: string;
  style?: object;
}): React.JSX.Element {
  const { colors } = useTheme();
  return (
    <Text
      testID={testID}
      style={[{ marginTop: 12, fontFamily: strong ? 'Manrope-SemiBold' : 'Manrope', fontSize: 15, lineHeight: 22, color: strong ? colors.ink : colors.ink2 }, style]}
    >
      {children}
    </Text>
  );
}

function Left({ label, n, testID }: { label: string; n: number; testID: string }): React.JSX.Element {
  const { colors } = useTheme();
  return (
    <View testID={testID} style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 12 }}>
      <Text style={{ flex: 1, fontSize: 15, color: colors.ink2 }}>{label}</Text>
      <Text style={{ fontFamily: 'SpaceGrotesk-Bold', fontSize: 18, color: colors.ink }}>{n}</Text>
    </View>
  );
}
