// ══ OVERLAY MODAL — in-app replacement for react-native <Modal> ══════════════
// On the A13 (RN 0.76 Fabric, bridgeless) the native Modal dialog opened but its
// content root stayed ~40dp wide: the sheet was invisible, the empty dialog ate
// every touch and the app looked frozen (2026-12-18). Sheets now render in one
// overlay layer mounted at the app root (OverlayHost), no separate native window.
// Without a mounted host (unit tests) the content renders in place.

import { useEffect, useId, useSyncExternalStore, type ReactNode } from 'react';
import { BackHandler, StyleSheet, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

type Entry = { key: string; node: ReactNode };

let entries: Entry[] = [];
let hosts = 0;
const listeners = new Set<() => void>();
const emit = (): void => listeners.forEach((l) => l());
const subscribe = (l: () => void): (() => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const snapshot = (): Entry[] => entries;

function remove(key: string): void {
  if (!entries.some((e) => e.key === key)) return;
  entries = entries.filter((e) => e.key !== key);
  emit();
}

/** The screens. While a sheet is up they leave the TalkBack order (accessibilityViewIsModal
 *  does this on iOS only). */
export function UnderOverlay({ children }: { children: ReactNode }): React.JSX.Element {
  const open = useSyncExternalStore(subscribe, () => entries.length > 0, () => false);
  return (
    <View testID="under-overlay" style={{ flex: 1 }} importantForAccessibility={open ? 'no-hide-descendants' : 'auto'}>
      {children}
    </View>
  );
}

export function OverlayHost(): React.JSX.Element {
  const list = useSyncExternalStore(subscribe, snapshot, snapshot);
  useEffect(() => {
    hosts += 1;
    return () => {
      hosts -= 1;
    };
  }, []);
  return (
    <>
      {list.map((e) => (
        <Animated.View key={e.key} entering={FadeIn.duration(160)} style={[StyleSheet.absoluteFill, { zIndex: 1000, elevation: 1000 }]}>
          {e.node}
        </Animated.View>
      ))}
    </>
  );
}

interface OverlayModalProps {
  visible?: boolean;
  onRequestClose?: () => void;
  children: ReactNode;
}

export function OverlayModal({ visible = true, onRequestClose, children }: OverlayModalProps): React.JSX.Element | null {
  const key = useId();
  const portal = hosts > 0;

  useEffect(() => {
    if (!portal) return;
    if (!visible) {
      remove(key);
      return;
    }
    const next = { key, node: children };
    entries = entries.some((e) => e.key === key)
      ? entries.map((e) => (e.key === key ? next : e))
      : [...entries, next];
    emit();
  }, [portal, visible, children, key]);

  useEffect(() => () => remove(key), [key]);

  useEffect(() => {
    if (!visible) return undefined;
    // Like the native Modal: back goes to the sheet, never to the screen under it.
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onRequestClose?.();
      return true;
    });
    return () => sub.remove();
  }, [visible, onRequestClose]);

  if (!visible || portal) return null;
  return <View style={StyleSheet.absoluteFill}>{children}</View>;
}
