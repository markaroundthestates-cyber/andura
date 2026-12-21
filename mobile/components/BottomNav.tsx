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
import { withAlpha } from '../lib/tokens';
import { useReducedMotion } from '../lib/useReducedMotion';
import { SIGNATURE_FONTS, useSignature } from './signature';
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
  // Signature: a short accent bar over the active tab, no glow tile, sentence-case labels.
  const signature = useSignature().shape !== 'plain';
  const [barWidth, setBarWidth] = useState(0);

  const isActive = (tab: Tab): boolean =>
    pathname === `/app/${tab}` || pathname.startsWith(`/app/${tab}/`);
  const activeIdx = Math.max(0, TABS.findIndex((x) => isActive(x.id)));

  const pillX = useSharedValue(0);
  const tabWidth = barWidth > 0 ? (barWidth - 16) / TABS.length : 0;
  const tileW = tabWidth > 0 ? Math.min(compact ? 64 : 84, tabWidth - 6) : 0;
  const barW = signature ? 24 : compact ? 32 : 40;

  useEffect(() => {
    if (tabWidth <= 0) return;
    const target = 8 + activeIdx * tabWidth + (tabWidth - tileW) / 2;
    pillX.value = reduced
      ? target
      : withSpring(target, { damping: 20, stiffness: 260, mass: 0.7 });
  }, [activeIdx, tabWidth, tileW, reduced, pillX]);

  const tileStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: pillX.value }],
    opacity: tabWidth > 0 ? 1 : 0,
  }));

  function handleLayout(e: LayoutChangeEvent) {
    const w = e.nativeEvent.layout.width;
    if (w > 0 && Math.abs(w - barWidth) > 1) {
      setBarWidth(w);
      const tw = (w - 16) / TABS.length;
      const cw = Math.min(compact ? 64 : 84, tw - 6);
      pillX.value = 8 + activeIdx * tw + (tw - cw) / 2;
    }
  }

  return (
    <View style={{ position: 'relative' }}>
      {/* Upward gradient bridge fade (PWA nav[data-nav-style]::before twin — 2.25rem = 36px). */}
      <LinearGradient
        pointerEvents="none"
        colors={['transparent', withAlpha(colors.paper, isDark ? 0.94 : 0.95)]}
        style={{ position: 'absolute', left: 0, right: 0, top: -32, height: 32 }}
      />
      <View
        testID="bottom-nav"
        accessibilityRole="tablist"
        accessibilityLabel={t('nav.ariaLabel')}
        onLayout={handleLayout}
        style={{
          height: compact ? 50 : 64,
          paddingHorizontal: 8,
          flexDirection: 'row',
          alignItems: 'center',
          borderTopWidth: 1,
          borderTopColor: colors.line,
          backgroundColor: withAlpha(colors.paper, isDark ? 0.94 : 0.96),
        }}
      >
        {/* Spring-animated borderless soft glow tile + centered 2px top accent bar (PWA 1:1 — single soft wash, no double box). */}
        <Animated.View
          pointerEvents="none"
          style={[
            {
              position: 'absolute',
              top: 0,
              bottom: 5,
              left: 0,
              width: tileW,
              alignItems: 'center',
            },
            tileStyle,
          ]}
        >
          <View
            style={{
              width: barW,
              height: 2,
              borderBottomLeftRadius: 2,
              borderBottomRightRadius: 2,
              backgroundColor: colors.brick,
            }}
          />
          {!signature && <LinearGradient
            colors={[
              withAlpha(colors.brick, 0.22),
              withAlpha(colors.brick, 0.12),
              withAlpha(colors.brick, 0.04),
            ]}
            start={{ x: 0.5, y: 0 }}
            end={{ x: 0.5, y: 1 }}
            style={{
              marginTop: 2,
              width: '100%',
              flex: 1,
              borderRadius: 12,
            }}
          />}
        </Animated.View>

        {TABS.map(({ id, Icon }) => {
          const active = isActive(id);
          return (
            <Pressable
              key={id}
              testID={`bottom-nav-${id}`}
              accessibilityRole="tab"
              accessibilityLabel={t(`nav.tabs.${id}`)}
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
                  width: compact ? 28 : 46,
                  height: compact ? 26 : 30,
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
                  className={signature ? undefined : 'font-mono uppercase'}
                  style={
                    signature
                      ? { fontFamily: active ? SIGNATURE_FONTS.bodyStrong : SIGNATURE_FONTS.body, fontSize: 12, color: active ? colors.brick : colors.ink2 }
                      : { fontSize: 9, letterSpacing: 1, color: active ? colors.brick : colors.ink2 }
                  }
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
