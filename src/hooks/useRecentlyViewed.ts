import { useSyncExternalStore } from 'react';
import { createLocalStorageStore } from '@/lib/localStorageStore';
import {
  getRecentlyViewed,
  RECENTLY_VIEWED_EVENT,
  RECENTLY_VIEWED_STORAGE_KEY,
  type RecentlyViewedItem,
} from '@/lib/recentlyViewed';

const history = createLocalStorageStore(
  RECENTLY_VIEWED_STORAGE_KEY,
  getRecentlyViewed,
  [] as RecentlyViewedItem[],
  RECENTLY_VIEWED_EVENT,
);

/** Same-tab tracking events and relevant cross-tab storage changes share a snapshot. */
export function useRecentlyViewed(): RecentlyViewedItem[] {
  return useSyncExternalStore(history.subscribe, history.getSnapshot, history.getServerSnapshot);
}
