// Character themes in Settings > Appearance. Renders nothing when the build has no packs.
import { Image, Pressable, Text, View } from 'react-native';
import { Check } from 'lucide-react-native';
import { router } from 'expo-router';
import { useTheme } from '../../lib/theme';
import { availableSkins, useSkin, useSkinStore, type SkinMode } from '../../lib/skins/skinStore';
import { isDebugEnabled } from '../../../src/react/lib/debugLog';
import { t } from '../../../src/i18n/index.js';

const MODES: ReadonlyArray<{ value: SkinMode; labelKey: string }> = [
  { value: 'full', labelKey: 'cont.appearance.skinFull' },
  { value: 'lite', labelKey: 'cont.appearance.skinLite' },
];

export function SkinPicker(): React.JSX.Element | null {
  const { colors } = useTheme();
  const skins = availableSkins();
  const active = useSkin();
  const pick = useSkinStore((s) => s.pick);
  const mode = useSkinStore((s) => s.mode);
  const setMode = useSkinStore((s) => s.setMode);
  if (!skins.length) return null;

  const rows = [{ id: null, name: t('cont.appearance.skinNone'), pack: null }, ...skins.map((p) => ({ id: p.id, name: p.name, pack: p }))];
  return (
    <View testID="skin-picker" style={{ marginBottom: 24 }}>
      <Text className="font-mono uppercase" style={{ fontSize: 11, letterSpacing: 1.5, fontWeight: '600', color: colors.ink3, marginBottom: 12 }}>
        {t('cont.appearance.skinLabel')}
      </Text>
      <View accessibilityRole="radiogroup" style={{ backgroundColor: colors.paper2, borderWidth: 1, borderColor: colors.line, borderRadius: 18, overflow: 'hidden' }}>
        {rows.map((r, i) => {
          const selected = (active?.id ?? null) === r.id;
          const avatar = r.pack?.images[r.pack.layers.avatar[0] ?? ''];
          return (
            <Pressable
              key={r.id ?? 'andura'}
              testID={`skin-${r.id ?? 'andura'}`}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              onPress={() => pick(r.id)}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                minHeight: 56,
                paddingHorizontal: 16,
                paddingVertical: 8,
                borderTopWidth: i ? 1 : 0,
                borderTopColor: colors.line,
              }}
            >
              {avatar && <Image source={avatar.src} style={{ width: 40, height: 40, borderRadius: 20 }} />}
              <Text style={{ flex: 1, fontSize: 14, fontWeight: selected ? '600' : '400', color: selected ? colors.brick : colors.ink }}>{r.name}</Text>
              {selected && <Check size={16} color={colors.brick} strokeWidth={2.6} />}
            </Pressable>
          );
        })}
      </View>
      {active && (
        <>
          <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', gap: 6, borderRadius: 14, padding: 4, backgroundColor: colors.surface.s2, marginTop: 12 }}>
            {MODES.map((m) => (
              <Pressable
                key={m.value}
                testID={`skin-mode-${m.value}`}
                hitSlop={{ top: 2, bottom: 2 }}
                accessibilityRole="radio"
                accessibilityState={{ checked: mode === m.value }}
                onPress={() => setMode(m.value)}
                style={{ flex: 1, minHeight: 44, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: mode === m.value ? colors.brick : 'transparent' }}
              >
                <Text style={{ fontSize: 14, fontWeight: '600', color: mode === m.value ? colors.onBrick : colors.ink2 }}>{t(m.labelKey)}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={{ fontSize: 12, lineHeight: 17, color: colors.ink3, marginTop: 10 }}>{t('cont.appearance.skinNote')}</Text>
          {isDebugEnabled() && (
            <Pressable testID="skin-lab-open" hitSlop={{ top: 2, bottom: 2 }} accessibilityRole="button" onPress={() => router.push('/app/cont/theme-lab' as never)} style={{ minHeight: 44, justifyContent: 'center' }}>
              <Text style={{ fontSize: 13, fontWeight: '600', color: colors.brick }}>Theme lab</Text>
            </Pressable>
          )}
        </>
      )}
    </View>
  );
}
