// ══ BOTTOM NAV (RN port) — 4 Taburi LOCKED V1 (Antrenor/Progres/Istoric/Cont) ═
// Mirrors PWA Pulse BottomNav 1:1: compact/standard height (`bottomNavStyle`),
// upward gradient bridge fade, translucent glass surface, 2px top accent bar +
// Reanimated spring sliding indicator pill, and selection haptic feedback.
import { useEffect, useState } from 'react';
import { View, Text, Pressable, type LayoutChangeEvent } from 'react-native';
import { usePathname, router } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { Dumbbell, Activity, CalendarDays, User } from 'lucide-react-native';
import { useSettingsStore } from '../../src/react/stores/settingsStore';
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
  const navStyle = useSettingsStore((s) => s.bottomNavStyle ?? 'standard');
  const compact = navStyle === 'compact';
  const [barWidth, setBarWidth] = useState(0);

  const isActive = (tab: Tab): boolean =>
    pathname === `/app/${tab}` || pathname.startsWith(`/app/${tab}/`);
  const activeIdx = Math.max(0, TABS.findIndex((x) => isActive(x.id)));

  const pillX = useSharedValue(0);
  const tabWidth = barWidth > 0 ? (barWidth - 24) / TABS.length : 0;
  const pillW = compact ? 36 : 48;

  useEffect(() => {
    if (tabWidth <= 0) return;
    const target = 12 + activeIdx * tabWidth + (tabWidth - pillW) / 2;
    pillX.value = reduced
      ? target
      : withSpring(target, { damping: 20, stiffness: 260, mass: 0.7 });
  }, [activeIdx, tabWidth, pillW, reduced, pillX]);

  const pillStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: pillX.value }],
    opacity: tabWidth > 0 ? 1 : 0,
  }));

  function handleLayout(e: LayoutChangeEvent) {
    const w = e.nativeEvent.layout.width;
    if (w > 0 && Math.abs(w - barWidth) > 1) {
      setBarWidth(w);
      const tw = (w - 24) / TABS.length;
      pillX.value = 12 + activeIdx * tw + (tw - pillW) / 2;
    }
  }

  return (
    <View style={{ position: 'relative' }}>
      {/* Upward gradient bridge fade (PWA nav[data-nav-style]::before twin). */}
      <LinearGradient
        pointerEvents="none"
        colors={['transparent', isDark ? 'rgba(9,11,19,0.86)' : 'rgba(238,240,246,0.9)']}
        style={{ position: 'absolute', left: 0, right: 0, top: -18, height: 18 }}
      />
      <View
        testID="bottom-nav"
        accessibilityRole="tablist"
        accessibilityLabel={t('nav.ariaLabel')}
        onLayout={handleLayout}
        style={{
          height: compact ? 50 : 66,
          paddingHorizontal: 12,
          flexDirection: 'row',
          alignItems: 'center',
          borderTopWidth: 1,
          borderTopColor: colors.line,
          backgroundColor: isDark ? 'rgba(13, 16, 28, 0.90)' : 'rgba(238, 240, 246, 0.94)',
        }}
      >
        {/* 2px top accent hairline sliding with the active tab. */}
        <Animated.View
          pointerEvents="none"
          style={[
            {
              position: 'absolute',
              top: 0,
              left: 0,
              width: pillW,
              height: 2,
              borderRadius: 2,
              backgroundColor: colors.brick,
            },
            pillStyle,
          ]}
        />
        {/* Spring-animated sliding glow pill behind the active tab icon. */}
        <Animated.View
          pointerEvents="none"
          style={[
            {
              position: 'absolute',
              top: compact ? 9 : 10,
              left: 0,
              width: pillW,
              height: compact ? 32 : 30,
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
              style={{
                flex: 1,
                height: '100%',
                flexDirection: compact ? 'row' : 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: compact ? 6 : 4,
              }}
            >
              <View
                style={{
                  width: compact ? 28 : 48,
                  height: 30,
                  borderRadius: 12,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Icon
                  size={compact ? 18 : 20}
                  strokeWidth={active ? 2.2 : 1.8}
                  color={active ? colors.brick : colors.ink2}
                />
              </View>
              {!compact && (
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
              )}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
