// The one short buzz at the target of a hold (hold_timer_v1). With the app on screen the phone
// buzzes by itself; with the screen off JavaScript sleeps, so the same silent alert channel as
// the rest does it, under its own id.

import { AppState, Platform, Vibration } from 'react-native';
import { cancelHoldNotification, scheduleHoldNotification } from './restNotification';

export function buzzHoldTarget(): void {
  if (Platform.OS !== 'web' && AppState.currentState === 'active') Vibration.vibrate(250);
}

export function buzzHoldTargetIn(seconds: number | null): void {
  if (seconds === null) void cancelHoldNotification();
  else void scheduleHoldNotification(seconds);
}
