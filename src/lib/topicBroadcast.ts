import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';
import { subscribeSafely } from '@/lib/realtimeSubscribe';

/**
 * Database-sent Broadcast on a PRIVATE topic, shared per topic.
 *
 * Replaces `postgres_changes`. A trigger calls `realtime.send(payload, event,
 * topic, true)` and `realtime.messages` RLS decides who may join the topic, so
 * nothing here can widen what a user receives. Postgres changes kept the
 * wal2json poller running for as long as any client held a subscription.
 *
 * One channel per topic, ref-counted: `supabase.channel(name)` returns the
 * existing channel for a name, and adding a handler after `subscribe()` throws,
 * so every listener for a topic joins one dispatcher instead.
 */
type Handler = (payload: Record<string, unknown>) => void;

interface Entry {
  handlers: Map<string, Set<Handler>>;
  teardown: () => void;
}

const topics = new Map<string, Entry>();

export function subscribeTopic(topic: string, event: string, handler: Handler): () => void {
  let entry = topics.get(topic);
  if (!entry) {
    const handlers = new Map<string, Set<Handler>>();
    const teardown = subscribeSafely<RealtimeChannel>({
      context: `broadcast:${topic.split(':')[0]}`,
      subscribe: () =>
        supabase
          .channel(topic, { config: { private: true } })
          .on('broadcast', { event: '*' }, (msg) => {
            const payload = (msg.payload ?? {}) as Record<string, unknown>;
            handlers.get(msg.event)?.forEach((h) => h(payload));
          })
          .subscribe(),
      teardown: (channel) => void supabase.removeChannel(channel),
    });
    entry = { handlers, teardown };
    topics.set(topic, entry);
  }
  const set = entry.handlers.get(event) ?? new Set<Handler>();
  set.add(handler);
  entry.handlers.set(event, set);

  const owned = entry;
  return () => {
    set.delete(handler);
    if (set.size === 0) owned.handlers.delete(event);
    if (owned.handlers.size === 0 && topics.get(topic) === owned) {
      topics.delete(topic);
      owned.teardown();
    }
  };
}
