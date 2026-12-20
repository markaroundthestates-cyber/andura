// Periodic background import (Android WorkManager). No-op everywhere else (iOS, web,
// jest) so callers never branch on the platform.
import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';

interface HealthSyncNative {
  schedule(intervalMinutes: number): Promise<void>;
  finish(): void;
}

const native: HealthSyncNative | null =
  Platform.OS === 'android' ? requireOptionalNativeModule<HealthSyncNative>('HealthSync') : null;

/** Schedule the import (idempotent): every `intervalMinutes`, only with network. */
export async function scheduleHealthSync(intervalMinutes: number): Promise<void> {
  if (native) await native.schedule(intervalMinutes);
}

/** Tell the worker the headless import is done, so Android can let the process go. */
export function finishHealthSync(): void {
  native?.finish();
}
