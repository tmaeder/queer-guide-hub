import type { QueryClient } from '@tanstack/react-query';

interface Subscription {
  refs: number;
  stop: () => void;
}

// Query caches are independent even when they belong to the same user.
const subscriptions = new WeakMap<QueryClient, Map<string, Subscription>>();
const channelPrefix = Math.random().toString(36).slice(2);
let nextChannel = 0;

/** Keep one inbox observer alive until its final consumer releases it. */
export function acquireInboxRealtime(
  client: QueryClient,
  userId: string,
  start: (channelId: string) => () => void,
): () => void {
  let users = subscriptions.get(client);
  if (!users) {
    users = new Map();
    subscriptions.set(client, users);
  }
  let subscription = users.get(userId);
  if (!subscription) {
    // A channel still unsubscribing must not be reused by a rapid remount.
    subscription = { refs: 0, stop: start(`${channelPrefix}:${++nextChannel}`) };
    users.set(userId, subscription);
  }
  subscription.refs += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    subscription.refs -= 1;
    if (subscription.refs === 0) {
      users.delete(userId);
      if (users.size === 0) subscriptions.delete(client);
      subscription.stop();
    }
  };
}
