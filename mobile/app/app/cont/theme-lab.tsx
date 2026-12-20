// Theme lab (debug only): plays every place of the active skin without training for it.
import { useCallback, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Redirect } from 'expo-router';
import { SubHeader } from '../../../components/SubHeader';
import { SkinScene, SkinWarm } from '../../../components/skins/SkinScene';
import { PrFlash } from '../../../components/Workout/PrFlash';
import { goBack } from '../../../lib/nav';
import { useTheme } from '../../../lib/theme';
import { useSkin } from '../../../lib/skins/skinStore';
import type { SkinSlot } from '../../../lib/skins/types';
import { isDebugEnabled } from '../../../../src/react/lib/debugLog';

const SHOWS = ['home', 'rest', 'win', 'pr', 'calibration'] as const;
type Show = (typeof SHOWS)[number];

export default function ThemeLab(): React.JSX.Element {
  const { colors } = useTheme();
  const skin = useSkin();
  const [show, setShow] = useState<Show>('home');
  const [run, setRun] = useState(0);
  const close = useCallback((): void => setShow('home'), []);
  if (!skin || !isDebugEnabled()) return <Redirect href="/app/cont" />;

  const flash = show === 'pr' || show === 'calibration';
  return (
    <View testID="theme-lab" style={{ flex: 1, backgroundColor: colors.paper }}>
      {!flash && <SkinScene key={show} slot={show as SkinSlot} />}
      <SkinWarm slot="pr" />
      <SubHeader title="Theme lab" onBack={goBack} testIdBack="theme-lab-back" />
      <View style={{ flex: 1, justifyContent: 'flex-end', padding: 20, gap: 8 }}>
        {SHOWS.map((s) => (
          <Pressable
            key={s}
            testID={`theme-lab-${s}`}
            accessibilityRole="button"
            onPress={() => {
              setShow(s);
              setRun((n) => n + 1);
            }}
            style={{ minHeight: 48, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface.card, borderWidth: 1, borderColor: show === s ? colors.brick : colors.line }}
          >
            <Text style={{ fontSize: 14, fontWeight: '600', color: colors.ink }}>{s}</Text>
          </Pressable>
        ))}
      </View>
      {flash && <PrFlash key={run} exercise="Bench Press" deltaKg={2.5} variant={show === 'pr' ? 'pr' : 'calibration'} onClose={close} />}
    </View>
  );
}
