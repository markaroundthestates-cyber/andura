// A session left open in an app Android kept in memory: the 6 h rule lives in the store's
// rehydrate, which only runs on a cold start. Coming back after that window re-reads the
// disk, so the old sets are saved on their own day (reactBoot's rescue) and the workout
// screen of that day is left.
import { router } from 'expo-router';
import { useWorkoutStore, isLiveSessionStale } from '../../src/react/stores/workoutStore';

export function closeStaleSession(): void {
  if (!isLiveSessionStale()) return;
  void useWorkoutStore.persist.rehydrate();
  router.replace('/app/antrenor' as never);
}
