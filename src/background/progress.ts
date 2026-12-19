import { computeMetrics, evaluateAchievements } from '../shared/achievements';
import type { TablinStore } from '../shared/storage';
import type { UnlockEvent } from '../shared/types';

/**
 * Re-evaluates achievements from stored data.
 * Must be called inside the shared Serial lock. Idempotent.
 */
export async function syncProgress(store: TablinStore, now: number): Promise<UnlockEvent[]> {
  const [stats, record] = await Promise.all([store.getStats(), store.getAchievements()]);
  const result = evaluateAchievements(computeMetrics(stats, now), record, now);
  if (result.events.length > 0) {
    await store.setAchievements(result.record);
    await store.setUnseenUnlocks([...(await store.getUnseenUnlocks()), ...result.events]);
  }
  return result.events;
}
