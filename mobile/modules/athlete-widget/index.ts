// Crimson Athlete widget bridge (Android only). No-op everywhere else (iOS, web,
// jest) so callers never branch on the platform.
import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';

interface AthleteWidgetNative {
  setSnapshot(json: string): Promise<void>;
  clear(): Promise<void>;
  isPlaced(): boolean;
  getSnapshot(): string | null;
  debugDump(name: string): Promise<string | null>;
  ensureMidnight(): Promise<void>;
}

const native: AthleteWidgetNative | null =
  Platform.OS === 'android' ? requireOptionalNativeModule<AthleteWidgetNative>('AthleteWidget') : null;

export function athleteWidgetAvailable(): boolean {
  return native !== null;
}

export async function setAthleteWidgetSnapshot(json: string): Promise<void> {
  if (native) await native.setSnapshot(json);
}

/** At app start: re-arm the widget's midnight redraw (a force-stop drops it). */
export async function ensureAthleteWidgetMidnight(): Promise<void> {
  if (native) await native.ensureMidnight();
}

export async function clearAthleteWidget(): Promise<void> {
  if (native) await native.clear();
}

/** The JSON the widget currently draws, or null. */
export function getAthleteWidgetSnapshot(): string | null {
  try {
    return native ? native.getSnapshot() : null;
  } catch {
    return null;
  }
}

/** Debug only: save the current drawing as a PNG (path + size), for adb pull. */
export async function dumpAthleteWidget(name: string): Promise<string | null> {
  return native ? native.debugDump(name) : null;
}
