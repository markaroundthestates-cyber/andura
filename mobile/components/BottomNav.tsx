// ══ BOTTOM NAV (RN port) — 4 Taburi LOCKED V1 (Antrenor/Progres/Istoric/Cont) ═
// Mirrors the PWA Pulse BottomNav: translucent glass bar, Reanimated spring
// sliding indicator pill, volt-tinted active glow, Space Mono uppercase labels,
// and subtle selection haptic feedback on tab switch.
import { useEffect, useState } from 'react';
import { View, Text, Pressable, type LayoutChangeEvent } from 'react-native';
import { usePathname, router } from 'expo-router';
import * as Haptics from 'expo-haptics';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { Dumbbell, Activity, CalendarDays, User } from 'lucide-react-native';
import { useTheme } from '../lib/theme';
import { useReducedMotion } from '../lib/useReducedMotion';
import { t } from '../../src/i18n/index.js';

type Tab = 'antrenor' | 'progres' | 'istoric' | 'cont';

const TABS: readonly { id: Tab; Icon: typeof Activity }[] = [
  { id: 'antrenor', Icon: Dumbbell },
  { id: 'progres', Icon: Activity },
  { id: 'istoric', Icon: CalendarDays },
  { id: 'cont', Icon: User },
];

export function BottomNav() {
  const { colors, isDark } = useTheme();
  const reduced = useReducedMotion();
  const pathname = usePathname();
  const [barWidth, setBarWidth] = useState(0);

  const isActive = (tab: Tab): boolean =>
    pathname === `/app/${tab}` || pathname.startsWith(`/app/${tab}/`);
  const activeIdx = Math.max(0, TABS.findIndex((x) => isActive(x.id)));

  const pillX = useSharedValue(0);
  const tabWidth = barWidth > 0 ? (barWidth - 24) / TABS.length : 0;

  useEffect(() => {
    if (tabWidth <= 0) return;
    const target = 12 + activeIdx * tabWidth + (tabWidth - 48) / 2;
    pillX.value = reduced
      ? target
      : withSpring(target, { damping: 20, stiffness: 260, mass: 0.7 });
  }, [activeIdx, tabWidth, reduced, pillX]);

  const pillStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: pillX.value }],
    opacity: tabWidth > 0 ? 1 : 0,
  }));

  function handleLayout(e: LayoutChangeEvent) {
    const w = e.nativeEvent.layout.width;
    if (w > 0 && Math.abs(w - barWidth) > 1) {
      setBarWidth(w);
      const tw = (w - 24) / TABS.length;
      pillX.value = 12 + activeIdx * tw + (tw - 48) / 2;
    }
  }

  return (
    <View
      testID="bottom-nav"
      accessibilityRole="tablist"
      accessibilityLabel={t('nav.ariaLabel')}
      onLayout={handleLayout}
      style={{
        height: 66,
        paddingHorizontal: 12,
        flexDirection: 'row',
        alignItems: 'center',
        borderTopWidth: 1,
        borderTopColor: colors.line,
        backgroundColor: isDark ? 'rgba(13, 16, 28, 0.88)' : 'rgba(238, 240, 246, 0.92)',
      }}
    >
      {/* Spring-animated sliding pill behind the active tab icon. */}
      <Animated.View
        pointerEvents="none"
        style={[
          {
            position: 'absolute',
            top: 9,
            left: 0,
            width: 48,
            height: 30,
            borderRadius: 12,
            backgroundColor: colors.mix.brick16,
            borderWidth: 1,
            borderColor: colors.mix.brick55,
          },
          pillStyle,
        ]}
      />

      {TABS.map(({ id, Icon }) => {
        const active = isActive(id);
        return (
          <Pressable
            key={id}
            testID={`bottom-nav-${id}`}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            onPress={() => {
              if (!active) {
                void Haptics.selectionAsync().catch(() => {});
                router.navigate(`/app/${id}` as never);
              }
            }}
            style={{ flex: 1, height: '100%', alignItems: 'center', justifyContent: 'center', gap: 4 }}
          >
            <View
              style={{
                width: 48,
                height: 30,
                borderRadius: 12,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Icon
                size={20}
                strokeWidth={active ? 2.2 : 1.8}
                color={active ? colors.brick : colors.ink2}
              />
            </View>
            <Text
              className="font-mono uppercase"
              style={{
                fontSize: 9,
                letterSpacing: 1,
                color: active ? colors.brick : colors.ink2,
              }}
            >
              {t(`nav.tabs.${id}`)}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
