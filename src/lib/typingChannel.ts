import { supabase } from '@/integrations/supabase/client';

/**
 * Typing indicators on the PRIVATE Realtime channel `typing:<conversationId>`
 * (policies: 99991796666268_private_typing_channels.sql — only participants may
 * join, receive or send). The payload carries the sender's user id only.
 *
 * One channel per conversation, shared by every mounted useMessaging instance
 * and ref-counted: subscribing the same topic twice, or one instance removing
 * a channel another still listens on, is what the per-instance version did.
 */
export interface TypingSignal {
  userId: string;
  typing: boolean;
}

type Listener = (signal: TypingSignal) => void;

interface Entry {
  channel: ReturnType<typeof supabase.channel>;
  listeners: Set<Listener>;
}

const entries = new Map<string, Entry>();

const channelFor = (conversationId: string) =>
  supabase.channel(`typing:${conversationId}`, { config: { private: true } });

export function subscribeTyping(conversationId: string, listener: Listener): () => void {
  let entry = entries.get(conversationId);
  if (!entry) {
    const listeners = new Set<Listener>();
    const emit =
      (typing: boolean) =>
      ({ payload }: { payload?: { user_id?: unknown } }) => {
        // Never trust anything else in the payload (names, conversation id).
        if (typeof payload?.user_id !== 'string') return;
        const signal = { userId: payload.user_id, typing };
        listeners.forEach((l) => l(signal));
      };
    const channel = channelFor(conversationId)
      .on('broadcast', { event: 'typing' }, emit(true))
      .on('broadcast', { event: 'stop_typing' }, emit(false));
    channel.subscribe();
    entry = { channel, listeners };
    entries.set(conversationId, entry);
  }
  const current = entry;
  current.listeners.add(listener);
  return () => {
    current.listeners.delete(listener);
    if (current.listeners.size === 0 && entries.get(conversationId) === current) {
      entries.delete(conversationId);
      void supabase.removeChannel(current.channel);
    }
  };
}

export async function sendTyping(conversationId: string, userId: string, typing: boolean) {
  const channel = entries.get(conversationId)?.channel ?? channelFor(conversationId);
  await channel.send({
    type: 'broadcast',
    event: typing ? 'typing' : 'stop_typing',
    payload: { user_id: userId },
  });
}
