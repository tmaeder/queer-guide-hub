import { useState, useEffect, useCallback, useId, useMemo, useRef } from 'react';
import { isMessagingBlockedError, BLOCKED_MESSAGE } from '@/lib/messagingBlocked';
import { supabase } from '@/integrations/supabase/client';
import { untypedFrom } from '@/integrations/supabase/untyped';
import type { Json } from '@/integrations/supabase/types';
import { useAuth } from '@/hooks/useAuth';
import { useToast } from '@/hooks/use-toast';
import {
  decryptRow,
  encryptMessage,
  heal,
  onTrustChange,
  type E2EEState,
} from '@/lib/e2ee/session';
import { sendTyping, subscribeTyping } from '@/lib/typingChannel';

export interface MessageProfile {
  display_name: string | null;
  avatar_url: string | null;
  user_mode?: string | null;
  vibe_emoji?: string | null;
  vibe_text?: string | null;
  vibe_expires_at?: string | null;
}

export interface Message {
  id: string;
  conversation_id: string;
  sender_id: string;
  content: string;
  message_type: string | null;
  created_at: string;
  updated_at: string;
  edited_at: string | null;
  deleted_at: string | null;
  /** Disappearing messages: server-stamped; the row is gone for everyone after this. */
  expires_at?: string | null;
  reply_to_id: string | null;
  attachments: Record<string, unknown>[] | null;
  metadata: Record<string, unknown> | null;
  /** AES-GCM payload {content, metadata, attachments}; content is '' on the row. */
  ciphertext?: string | null;
  key_epoch?: number | null;
  /** HMAC commitment to the text (message franking); public, useless without the key. */
  franking_tag?: string | null;
  /** Client-only, from the decrypted payload: proves the text in a report. */
  franking_key?: string;
  /** Client-only: the sender's device signature checked out. False = unsigned. */
  signed?: boolean;
  /** Set on encrypted rows after decryption: ok, key not shared with this device yet, or broken. */
  e2ee?: E2EEState;
  sender?: MessageProfile;
  reactions?: MessageReaction[];
  status?: 'sending' | 'sent' | 'delivered' | 'read';
}

/** What this member deleted for themselves in one conversation. */
export interface MessageVisibility {
  /** "Delete conversation" watermark: messages at or before it are hidden. */
  clearedAt: string | null;
  /** Messages deleted one by one with "Delete for me". */
  hidden: Set<string>;
}

/** Drop messages this member deleted for themselves. */
export function visibleOnly<T extends Pick<Message, 'id' | 'created_at'>>(
  rows: T[],
  visibility: MessageVisibility,
): T[] {
  const { clearedAt, hidden } = visibility;
  return rows.filter(
    (m) => !hidden.has(m.id) && (!clearedAt || Date.parse(m.created_at) > Date.parse(clearedAt)),
  );
}

export interface MessageReaction {
  id: string;
  message_id: string;
  user_id: string;
  emoji: string;
  created_at: string;
  user?: MessageProfile;
}

export interface ConversationParticipant {
  id: string;
  conversation_id: string;
  user_id: string;
  joined_at: string;
  /**
   * What this participant shares of their read position. Follows their
   * last_read_at only while privacy_settings.read_receipts is not false
   * (set server-side by trg_conversation_participants_receipt).
   */
  receipt_read_at: string | null;
  is_admin: boolean;
  is_muted: boolean;
  profile?: MessageProfile & { user_id: string };
}

export interface Conversation {
  id: string;
  created_at: string;
  updated_at: string;
  last_message_at: string | null;
  last_message_id: string | null;
  participants_count: number;
  conversation_type: string;
  title: string | null;
  description: string | null;
  /** Marks a system thread, e.g. 'travel_inbox' for the email-forwarding inbox. */
  system_kind?: string | null;
  /** Disappearing-message timer in seconds; null = off. */
  message_ttl_seconds?: number | null;
  participants?: ConversationParticipant[];
  last_message?: Message;
}

export interface TypingIndicator {
  user_id: string;
  conversation_id: string;
  display_name: string;
  timestamp: number;
}

/** How often a visible chat retries messages still waiting for a key. */
const PENDING_RETRY_MS = 15_000;

/** Messages loaded per page (initial window + each "load older" fetch). */
const MESSAGE_PAGE_SIZE = 30;

const MESSAGE_SELECT =
  '*, sender:profiles!messages_sender_id_profiles_user_id_fkey(display_name, avatar_url), reactions:message_reactions(*)';

/** Counter that makes each realtime subscription run's topic unique. */
let realtimeRun = 0;

/**
 * Realtime `in` filters for a list of ids, at most 100 per filter (the
 * Supabase Realtime limit for `in`). Empty list → no filters, so nothing
 * subscribes to the whole table.
 */
export function inFilters(column: string, ids: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    out.push(`${column}=in.(${ids.slice(i, i + 100).join(',')})`);
  }
  return out;
}

export const useMessaging = () => {
  const { user } = useAuth();
  const { toast } = useToast();
  // Stable per-hook-instance id. Multiple components (SendEventDialog,
  // NotificationList, MessagingInterface, …) can mount useMessaging at the
  // same time; a shared channel topic returns the SAME channel from the
  // realtime client, and the second `.on('postgres_changes', …)` after
  // `.subscribe()` throws "cannot add postgres_changes callbacks … after
  // subscribe()", crashing the consumer. Scope each topic per instance. See
  // the matching fix in useNotifications (D2).
  const instanceId = useId();

  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [messages, setMessages] = useState<Record<string, Message[]>>({});
  const [loading, setLoading] = useState(true);
  const [sendingMessage, setSendingMessage] = useState(false);
  const [typingUsers, setTypingUsers] = useState<Record<string, TypingIndicator[]>>({});
  const [isTyping, setIsTyping] = useState<Record<string, boolean>>({});
  // Whether an older page may still exist for a conversation (got a full page).
  const [hasMore, setHasMore] = useState<Record<string, boolean>>({});
  const [loadingOlder, setLoadingOlder] = useState<Record<string, boolean>>({});
  // Ids of loaded messages, read by the realtime reaction handler.
  const loadedIds = useRef(new Set<string>());
  useEffect(() => {
    loadedIds.current = new Set(Object.values(messages).flatMap((list) => list.map((m) => m.id)));
  }, [messages]);

  // A message sent before this device had a key stays "pending" until another
  // participant's device shares it (useShareMessageKeys). Retry when keys change
  // and every 15 s while any loaded message waits, so it opens without a reload.
  const messagesRef = useRef(messages);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);
  const hasPending = useMemo(
    () => Object.values(messages).some((list) => list.some((m) => m.e2ee === 'pending')),
    [messages],
  );
  useEffect(() => {
    if (!user || !hasPending) return;
    let busy = false;
    let again = false;
    let stopped = false;
    const retry = async (): Promise<void> => {
      if (document.visibilityState !== 'visible') return;
      if (busy) {
        again = true; // keys changed mid-run: run once more after it
        return;
      }
      busy = true;
      try {
        // One try per (conversation, epoch): if its first row is still locked the
        // rest are too, and each try refetches the conversation's keys.
        const groups = new Map<string, Message[]>();
        for (const m of Object.values(messagesRef.current).flat()) {
          if (m.e2ee !== 'pending') continue;
          const k = `${m.conversation_id}|${m.key_epoch}`;
          groups.set(k, [...(groups.get(k) ?? []), m]);
        }
        const opened = new Map<string, Message>();
        for (const rows of groups.values()) {
          const first = await decryptRow(user.id, rows[0]);
          if (first.e2ee === 'pending') continue;
          opened.set(first.id, first);
          for (const r of rows.slice(1)) {
            const o = await decryptRow(user.id, r);
            opened.set(o.id, o);
          }
        }
        if (!opened.size) return;
        setMessages((prev) => {
          const next: Record<string, Message[]> = {};
          for (const [cid, list] of Object.entries(prev)) {
            next[cid] = list.map((m) => {
              const o = opened.get(m.id);
              return o ? { ...m, ...o, sender: m.sender, status: m.status } : m;
            });
          }
          return next;
        });
      } finally {
        busy = false;
        if (again && !stopped) {
          again = false;
          void retry();
        }
      }
    };
    // Keys changed (realtime, via useShareMessageKeys): retry now.
    const unsubscribe = onTrustChange(() => void retry());
    const id = window.setInterval(() => void retry(), PENDING_RETRY_MS);
    return () => {
      stopped = true;
      unsubscribe();
      window.clearInterval(id);
    };
  }, [user, hasPending]);

  // Fetch user's conversations
  const fetchConversations = useCallback(async () => {
    if (!user) {
      setLoading(false);
      return;
    }

    try {
      const { data, error } = await supabase
        .from('conversations')
        .select(
          `
          *,
          participants:conversation_participants(
            id,
            conversation_id,
            user_id,
            joined_at,
            receipt_read_at,
            is_admin,
            is_muted,
            is_pinned,
            is_archived,
            nickname,
            custom_emoji,
            profile:profiles!conversation_participants_user_id_profiles_user_id_fkey(
              display_name,
              avatar_url,
              user_id,
              user_mode,
              vibe_emoji,
              vibe_text,
              vibe_expires_at
            )
          )
        `,
        )
        .order('updated_at', { ascending: false });

      if (error) throw error;

      setConversations((data as Conversation[]) || []);
    } catch (error) {
      console.error('Error fetching conversations:', error);
      toast({
        title: 'Error',
        description: 'Failed to load conversations',
        variant: 'destructive',
      });
    } finally {
      setLoading(false);
    }
  }, [user, toast]);

  const withStatus = useCallback(
    (rows: Message[]): Message[] =>
      rows.map((msg) => ({
        ...msg,
        sender: msg.sender || undefined,
        status: msg.sender_id === user?.id ? 'sent' : 'delivered',
      })),
    [user?.id],
  );

  // Per-member "delete for me" state: the conversation's cleared_at watermark
  // and the ids of messages hidden one by one. Loaded once per conversation
  // and kept in a ref so paging and context jumps apply the same filter.
  const visibilityRef = useRef<Record<string, MessageVisibility>>({});

  const loadVisibility = useCallback(
    async (conversationId: string): Promise<MessageVisibility> => {
      if (!user) return { clearedAt: null, hidden: new Set() };
      const [participant, hidden] = await Promise.all([
        untypedFrom('conversation_participants')
          .select('cleared_at')
          .eq('conversation_id', conversationId)
          .eq('user_id', user.id)
          .maybeSingle(),
        untypedFrom('message_hidden')
          .select('message_id')
          .eq('conversation_id', conversationId)
          .eq('user_id', user.id),
      ]);
      // A failed read must not hide the thread: fall back to showing everything.
      const visibility: MessageVisibility = {
        clearedAt: (participant.data as { cleared_at: string | null } | null)?.cleared_at ?? null,
        hidden: new Set(
          ((hidden.data as { message_id: string }[] | null) ?? []).map((r) => r.message_id),
        ),
      };
      visibilityRef.current[conversationId] = visibility;
      return visibility;
    },
    [user],
  );

  const visibilityFor = useCallback(
    async (conversationId: string) =>
      visibilityRef.current[conversationId] ?? loadVisibility(conversationId),
    [loadVisibility],
  );

  const decryptAll = useCallback(
    (rows: Message[]): Promise<Message[]> =>
      user ? Promise.all(rows.map((r) => decryptRow(user.id, r))) : Promise.resolve(rows),
    [user],
  );

  // Fetch the newest page of messages for a conversation. Older messages load
  // on demand via fetchOlderMessages (scroll-up in ChatView).
  const fetchMessages = useCallback(
    async (conversationId: string) => {
      // Share/refresh encryption keys in parallel with the fetch; a key-sync
      // failure must not hide the thread (legacy plaintext still renders).
      const healing = user
        ? heal(user.id, conversationId).catch((e) => console.error('E2EE key sync failed:', e))
        : null;
      try {
        const visibility = await loadVisibility(conversationId);
        let query = supabase
          .from('messages')
          .select(MESSAGE_SELECT)
          .eq('conversation_id', conversationId);
        if (visibility.clearedAt) query = query.gt('created_at', visibility.clearedAt);
        const { data, error } = await query
          .order('created_at', { ascending: false })
          .limit(MESSAGE_PAGE_SIZE);

        if (error) throw error;

        const page = (data as Message[]) ?? [];
        await healing;
        // Query is newest-first for the LIMIT window; reverse to chronological.
        const messagesWithStatus = await decryptAll(
          withStatus(visibleOnly([...page].reverse(), visibility)),
        );

        // Key sync + decryption take a moment: keep anything that arrived or
        // was sent while this page was in flight instead of overwriting it.
        setMessages((prev) => {
          const fetched = new Set(messagesWithStatus.map((m) => m.id));
          const newest = messagesWithStatus.at(-1)?.created_at ?? '';
          const arrived = (prev[conversationId] ?? []).filter(
            (m) => !fetched.has(m.id) && m.created_at > newest,
          );
          return { ...prev, [conversationId]: [...messagesWithStatus, ...arrived] };
        });
        setHasMore((prev) => ({ ...prev, [conversationId]: page.length === MESSAGE_PAGE_SIZE }));

        return messagesWithStatus;
      } catch (error) {
        console.error('Error fetching messages:', error);
        toast({
          title: 'Error',
          description: 'Failed to load messages',
          variant: 'destructive',
        });
        return [];
      }
    },
    [toast, withStatus, decryptAll, user, loadVisibility],
  );

  // Load the previous page of messages (older than the oldest in memory) and
  // prepend them. ChatView preserves scroll position across the prepend.
  const fetchOlderMessages = useCallback(
    async (conversationId: string) => {
      const current = messages[conversationId];
      const oldest = current?.[0];
      if (!oldest || loadingOlder[conversationId] || hasMore[conversationId] === false) return;

      setLoadingOlder((prev) => ({ ...prev, [conversationId]: true }));
      try {
        const { data, error } = await supabase
          .from('messages')
          .select(MESSAGE_SELECT)
          .eq('conversation_id', conversationId)
          .lt('created_at', oldest.created_at)
          .order('created_at', { ascending: false })
          .limit(MESSAGE_PAGE_SIZE);

        if (error) throw error;

        const page = (data as Message[]) ?? [];
        const visibility = await visibilityFor(conversationId);
        const older = await decryptAll(withStatus(visibleOnly([...page].reverse(), visibility)));

        setMessages((prev) => {
          const existing = prev[conversationId] ?? [];
          const seen = new Set(existing.map((m) => m.id));
          const deduped = older.filter((m) => !seen.has(m.id));
          return { ...prev, [conversationId]: [...deduped, ...existing] };
        });
        setHasMore((prev) => ({ ...prev, [conversationId]: page.length === MESSAGE_PAGE_SIZE }));
      } catch (error) {
        console.error('Error fetching older messages:', error);
      } finally {
        setLoadingOlder((prev) => ({ ...prev, [conversationId]: false }));
      }
    },
    [messages, loadingOlder, hasMore, withStatus, decryptAll, visibilityFor],
  );

  // Load a contiguous window from `sinceIso` forward to the newest message —
  // used to jump to an in-thread search hit that isn't in the current window.
  // Replaces the loaded set so the list stays contiguous (older still exist).
  const loadFromTimestamp = useCallback(
    async (conversationId: string, sinceIso: string) => {
      try {
        const { data, error } = await supabase
          .from('messages')
          .select(MESSAGE_SELECT)
          .eq('conversation_id', conversationId)
          .gte('created_at', sinceIso)
          .order('created_at', { ascending: true })
          .limit(200);
        if (error) throw error;
        const visibility = await visibilityFor(conversationId);
        const rows = await decryptAll(
          withStatus(visibleOnly((data as Message[]) ?? [], visibility)),
        );
        setMessages((prev) => ({ ...prev, [conversationId]: rows }));
        setHasMore((prev) => ({ ...prev, [conversationId]: true }));
        return rows;
      } catch (error) {
        console.error('Error loading message context:', error);
        return [];
      }
    },
    [withStatus, decryptAll, visibilityFor],
  );

  // Send a message
  const sendMessage = useCallback(
    async (
      conversationId: string,
      content: string,
      replyToId?: string,
      messageType: string = 'text',
      metadata?: Record<string, unknown>,
      attachments?: Record<string, unknown>[],
    ) => {
      const trimmed = content.trim();
      // Image/file messages may carry an empty caption, so allow send when
      // attachments are present even without text.
      if (!user || (!trimmed && !(attachments && attachments.length))) return;

      const tempId = `temp-${Date.now()}`;
      const tempMessage: Message = {
        id: tempId,
        conversation_id: conversationId,
        sender_id: user.id,
        content: trimmed,
        message_type: messageType,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        edited_at: null,
        deleted_at: null,
        reply_to_id: replyToId || null,
        attachments: attachments ?? null,
        metadata: metadata ?? null,
        status: 'sending',
        sender: {
          display_name: user.user_metadata?.display_name || user.email || 'You',
          avatar_url: user.user_metadata?.avatar_url || null,
        },
      };

      // Optimistically add the message
      setMessages((prev) => ({
        ...prev,
        [conversationId]: [...(prev[conversationId] || []), tempMessage],
      }));

      setSendingMessage(true);
      try {
        // null = a server-authored system thread (travel inbox): stays plaintext.
        const sealed = await encryptMessage(user.id, conversationId, {
          c: trimmed,
          m: metadata ?? null,
          a: attachments ?? null,
        });
        const { data, error } = await supabase
          .from('messages')
          .insert({
            conversation_id: conversationId,
            sender_id: user.id,
            reply_to_id: replyToId || null,
            message_type: messageType,
            ...(sealed
              ? {
                  content: '',
                  ciphertext: sealed.ciphertext,
                  key_epoch: sealed.key_epoch,
                  franking_tag: sealed.franking_tag,
                }
              : {
                  content: trimmed,
                  metadata: (metadata ?? null) as Json,
                  attachments: (attachments ?? null) as Json,
                }),
          })
          .select('*')
          .single();

        if (error) throw error;

        // Replace temp message with real one (keeping the plaintext we sent)
        setMessages((prev) => ({
          ...prev,
          [conversationId]:
            prev[conversationId]?.map((msg) =>
              msg.id === tempId
                ? {
                    ...(data as Message),
                    content: trimmed,
                    metadata: metadata ?? null,
                    attachments: attachments ?? null,
                    e2ee: sealed ? ('ok' as const) : undefined,
                    franking_key: sealed?.franking_key,
                    signed: sealed?.signed,
                    status: 'sent' as const,
                  }
                : msg,
            ) || [],
        }));

        return data;
      } catch (error) {
        console.error('Error sending message:', error);

        // Remove temp message on error
        setMessages((prev) => ({
          ...prev,
          [conversationId]: prev[conversationId]?.filter((msg) => msg.id !== tempId) || [],
        }));

        const reason = String((error as { message?: string })?.message ?? '');
        toast({
          title: 'Error',
          description: isMessagingBlockedError(error)
            ? BLOCKED_MESSAGE
            : reason.includes('e2ee_storage_unavailable')
              ? 'Encrypted messages need browser storage. Private browsing can block it.'
              : reason.includes('e2ee_required')
                ? 'This chat is end-to-end encrypted. Reload the page, then send again.'
                : 'Failed to send message',
          variant: 'destructive',
        });
      } finally {
        setSendingMessage(false);
      }
    },
    [user, toast],
  );

  // Start a new conversation
  const startConversation = useCallback(
    async (userId: string) => {
      if (!user) return;

      try {
        const { data, error } = await supabase.rpc('get_or_create_direct_conversation', {
          user1_id: user.id,
          user2_id: userId,
        });

        if (error) throw error;

        await fetchConversations();
        return data;
      } catch (error) {
        console.error('Error starting conversation:', error);
        toast({
          title: 'Error',
          description: isMessagingBlockedError(error)
            ? BLOCKED_MESSAGE
            : 'Failed to start conversation',
          variant: 'destructive',
        });
      }
    },
    [user, fetchConversations, toast],
  );

  // Refetch reactions for a single message and patch it into state — avoids the
  // N+1 full-conversation refetch the old addReaction did on every tap.
  const refreshReactions = useCallback(async (messageId: string) => {
    const { data } = await supabase
      .from('message_reactions')
      .select(
        '*, user:profiles!message_reactions_user_id_profiles_user_id_fkey(display_name, avatar_url)',
      )
      .eq('message_id', messageId);
    const reactions = (data as MessageReaction[]) ?? [];
    setMessages((prev) => {
      const next: Record<string, Message[]> = {};
      for (const [convId, list] of Object.entries(prev)) {
        next[convId] = list.map((m) => (m.id === messageId ? { ...m, reactions } : m));
      }
      return next;
    });
  }, []);

  // Toggle a reaction: same (user, emoji) removes it, otherwise adds it.
  const addReaction = useCallback(
    async (messageId: string, emoji: string) => {
      if (!user) return;

      const existing = Object.values(messages)
        .flat()
        .find((m) => m.id === messageId)
        ?.reactions?.some((r) => r.user_id === user.id && r.emoji === emoji);

      try {
        if (existing) {
          const { error } = await supabase
            .from('message_reactions')
            .delete()
            .eq('message_id', messageId)
            .eq('user_id', user.id)
            .eq('emoji', emoji);
          if (error) throw error;
        } else {
          const { error } = await supabase
            .from('message_reactions')
            .insert({ message_id: messageId, user_id: user.id, emoji });
          if (error) throw error;
        }
        await refreshReactions(messageId);
      } catch (error) {
        console.error('Error toggling reaction:', error);
        toast({ title: 'Error', description: 'Failed to add reaction', variant: 'destructive' });
      }
    },
    [user, toast, messages, refreshReactions],
  );

  // Edit own message content
  const editMessage = useCallback(
    async (messageId: string, content: string) => {
      if (!user || !content.trim()) return false;
      const clean = content.trim();
      const original = Object.values(messages)
        .flat()
        .find((m) => m.id === messageId);
      try {
        const sealed = original
          ? await encryptMessage(user.id, original.conversation_id, {
              c: clean,
              m: original.metadata,
              a: original.attachments,
            })
          : null;
        const { error } = await supabase
          .from('messages')
          .update({
            ...(sealed
              ? {
                  content: '',
                  ciphertext: sealed.ciphertext,
                  key_epoch: sealed.key_epoch,
                  franking_tag: sealed.franking_tag,
                  metadata: null,
                  attachments: null,
                }
              : { content: clean }),
            edited_at: new Date().toISOString(),
          })
          .eq('id', messageId)
          .eq('sender_id', user.id);
        if (error) throw error;
        setMessages((prev) => {
          const next: Record<string, Message[]> = {};
          for (const [convId, list] of Object.entries(prev)) {
            next[convId] = list.map((m) =>
              m.id === messageId
                ? { ...m, content: clean, edited_at: new Date().toISOString() }
                : m,
            );
          }
          return next;
        });
        return true;
      } catch (error) {
        console.error('Error editing message:', error);
        toast({ title: 'Error', description: 'Failed to edit message', variant: 'destructive' });
        return false;
      }
    },
    [user, toast, messages],
  );

  // Soft-delete own message (keeps the row so replies stay intact)
  const deleteMessage = useCallback(
    async (messageId: string) => {
      if (!user) return;
      const now = new Date().toISOString();
      try {
        const { error } = await supabase
          .from('messages')
          .update({ deleted_at: now, content: '', ciphertext: null, key_epoch: null })
          .eq('id', messageId)
          .eq('sender_id', user.id);
        if (error) throw error;
        setMessages((prev) => {
          const next: Record<string, Message[]> = {};
          for (const [convId, list] of Object.entries(prev)) {
            next[convId] = list.map((m) =>
              m.id === messageId ? { ...m, deleted_at: now, content: '' } : m,
            );
          }
          return next;
        });
      } catch (error) {
        console.error('Error deleting message:', error);
        toast({ title: 'Error', description: 'Failed to delete message', variant: 'destructive' });
      }
    },
    [user, toast],
  );

  const dropFromView = useCallback((conversationId: string, keep: (m: Message) => boolean) => {
    setMessages((prev) =>
      prev[conversationId]
        ? { ...prev, [conversationId]: prev[conversationId].filter(keep) }
        : prev,
    );
  }, []);

  // Delete one message for this member only. The other participants keep it.
  const hideMessageForMe = useCallback(
    async (message: Pick<Message, 'id' | 'conversation_id'>) => {
      if (!user) return false;
      const { error } = await untypedFrom('message_hidden').upsert(
        { user_id: user.id, message_id: message.id, conversation_id: message.conversation_id },
        { onConflict: 'user_id,message_id', ignoreDuplicates: true },
      );
      if (error) {
        console.error('Error hiding message:', error);
        toast({ title: 'Error', description: 'Failed to delete message', variant: 'destructive' });
        return false;
      }
      visibilityRef.current[message.conversation_id]?.hidden.add(message.id);
      dropFromView(message.conversation_id, (m) => m.id !== message.id);
      return true;
    },
    [user, toast, dropFromView],
  );

  // Delete a whole conversation for this member only. It leaves their inbox
  // until a newer message arrives; the other participants keep the history.
  const clearConversation = useCallback(
    async (conversationId: string) => {
      if (!user) return false;
      const now = new Date().toISOString();
      const { error } = await untypedFrom('conversation_participants')
        .update({ cleared_at: now, last_read_at: now, is_archived: false })
        .eq('conversation_id', conversationId)
        .eq('user_id', user.id);
      if (error) {
        console.error('Error deleting conversation:', error);
        toast({
          title: 'Error',
          description: 'Failed to delete conversation',
          variant: 'destructive',
        });
        return false;
      }
      const visibility = visibilityRef.current[conversationId];
      visibilityRef.current[conversationId] = {
        clearedAt: now,
        hidden: visibility?.hidden ?? new Set(),
      };
      dropFromView(conversationId, () => false);
      setHasMore((prev) => ({ ...prev, [conversationId]: false }));
      return true;
    },
    [user, toast, dropFromView],
  );

  // Mark conversation as read
  const markAsRead = useCallback(
    async (conversationId: string) => {
      if (!user) return;

      try {
        const { error } = await supabase
          .from('conversation_participants')
          .update({ last_read_at: new Date().toISOString() })
          .eq('conversation_id', conversationId)
          .eq('user_id', user.id);

        if (error) throw error;

        // Update message status to 'read' for messages from other users
        setMessages((prev) => ({
          ...prev,
          [conversationId]:
            prev[conversationId]?.map((msg) =>
              msg.sender_id !== user.id ? { ...msg, status: 'read' } : msg,
            ) || [],
        }));
      } catch (error) {
        console.error('Error marking as read:', error);
      }
    },
    [user],
  );

  // Typing indicator functions
  const sendTypingIndicator = useCallback(
    async (conversationId: string) => {
      if (!user || isTyping[conversationId]) return;

      setIsTyping((prev) => ({ ...prev, [conversationId]: true }));

      try {
        await sendTyping(conversationId, user.id, true);

        // Stop typing after 3 seconds
        setTimeout(() => {
          setIsTyping((prev) => ({ ...prev, [conversationId]: false }));
        }, 3000);
      } catch (error) {
        console.error('Error sending typing indicator:', error);
      }
    },
    [user, isTyping],
  );

  const stopTypingIndicator = useCallback(
    async (conversationId: string) => {
      if (!user) return;

      setIsTyping((prev) => ({ ...prev, [conversationId]: false }));

      try {
        await sendTyping(conversationId, user.id, false);
      } catch (error) {
        console.error('Error stopping typing indicator:', error);
      }
    },
    [user],
  );

  // Realtime, scoped to this user's conversations. The ids string only changes
  // when the set of conversations changes, so in-place patches below do not
  // resubscribe.
  const conversationIds = conversations
    .map((c) => c.id)
    .sort()
    .join(',');

  useEffect(() => {
    if (!user) return;
    const ids = conversationIds ? conversationIds.split(',') : [];
    const byConversation = inFilters('conversation_id', ids);

    // A fresh topic per run: channel() returns an existing channel with the same
    // topic until its async removal finishes, and adding handlers to an already
    // subscribed channel throws.
    const run = ++realtimeRun;
    const messagesChannel = supabase.channel(`messages-changes:${instanceId}:${run}`);
    for (const filter of byConversation) {
      messagesChannel
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'messages', filter },
          async (payload) => {
            const newMessage = payload.new as Message;

            // Only update if it's not from the current user (to avoid duplicates)
            if (newMessage.sender_id !== user.id) {
              // Fetch the sender profile for the new message
              const { data: senderData } = await supabase
                .from('profiles')
                .select('display_name, avatar_url')
                .eq('user_id', newMessage.sender_id)
                .single();

              const messageWithSender = {
                ...(await decryptRow(user.id, newMessage)),
                sender: senderData ?? undefined,
                status: 'delivered' as const,
              };

              setMessages((prev) => ({
                ...prev,
                [newMessage.conversation_id]: [
                  ...(prev[newMessage.conversation_id] || []),
                  messageWithSender,
                ],
              }));
            }
          },
        )
        // Edits + soft-deletes from other clients
        .on(
          'postgres_changes',
          { event: 'UPDATE', schema: 'public', table: 'messages', filter },
          async (payload) => {
            const upd = await decryptRow(user.id, payload.new as Message);
            setMessages((prev) => {
              const list = prev[upd.conversation_id];
              if (!list) return prev;
              return {
                ...prev,
                [upd.conversation_id]: list.map((m) =>
                  m.id === upd.id
                    ? {
                        ...m,
                        content: upd.content,
                        metadata: upd.metadata,
                        attachments: upd.attachments,
                        e2ee: upd.e2ee,
                        franking_key: upd.franking_key,
                        signed: upd.signed,
                        edited_at: upd.edited_at,
                        deleted_at: upd.deleted_at,
                      }
                    : m,
                ),
              };
            });
          },
        )
        // Read receipts: patch the one participant row instead of refetching
        // every conversation.
        .on(
          'postgres_changes',
          { event: 'UPDATE', schema: 'public', table: 'conversation_participants', filter },
          (payload) => {
            const row = payload.new as ConversationParticipant;
            setConversations((prev) =>
              prev.map((c) =>
                c.id !== row.conversation_id
                  ? c
                  : {
                      ...c,
                      participants: c.participants?.map((p) =>
                        p.user_id === row.user_id
                          ? {
                              ...p,
                              receipt_read_at: row.receipt_read_at,
                              is_admin: row.is_admin,
                              is_muted: row.is_muted,
                            }
                          : p,
                      ),
                    },
              ),
            );
          },
        );
    }
    // Reactions carry no conversation id, so they cannot be filtered on the
    // server; only refresh messages this view has loaded.
    messagesChannel
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'message_reactions' },
        (payload) => {
          const mid = (payload.new as { message_id?: string }).message_id;
          if (mid && loadedIds.current.has(mid)) void refreshReactions(mid);
        },
      )
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'message_reactions' },
        (payload) => {
          const mid = (payload.old as { message_id?: string }).message_id;
          if (mid && loadedIds.current.has(mid)) void refreshReactions(mid);
        },
      )
      // Added to a new conversation: the one case that needs a full refetch.
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'conversation_participants',
          filter: `user_id=eq.${user.id}`,
        },
        () => {
          void fetchConversations();
        },
      )
      .subscribe();

    // Conversation rows (title, last_message_at, …): patch in place.
    const conversationsChannel = supabase.channel(`conversations-changes:${instanceId}:${run}`);
    for (const filter of inFilters('id', ids)) {
      conversationsChannel.on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'conversations', filter },
        (payload) => {
          const row = payload.new as Partial<Conversation> & { id: string };
          setConversations((prev) =>
            prev
              .map((c) => (c.id === row.id ? { ...c, ...row } : c))
              .sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1)),
          );
        },
      );
    }
    conversationsChannel.subscribe();

    return () => {
      supabase.removeChannel(messagesChannel);
      supabase.removeChannel(conversationsChannel);
    };
  }, [user, conversationIds, fetchConversations, instanceId, refreshReactions]);

  // Typing indicators: one shared private channel per conversation. The name
  // comes from the participant list, never from the payload.
  useEffect(() => {
    if (!user) return;

    const unsubscribes = conversations.map((conversation) =>
      subscribeTyping(conversation.id, ({ userId, typing }) => {
        if (userId === user.id) return;
        const participant = conversation.participants?.find((p) => p.user_id === userId);
        if (!participant) return; // only members can join; belt and braces
        const drop = (prev: Record<string, TypingIndicator[]>) => ({
          ...prev,
          [conversation.id]: prev[conversation.id]?.filter((t) => t.user_id !== userId) || [],
        });
        if (!typing) {
          setTypingUsers(drop);
          return;
        }
        const indicator: TypingIndicator = {
          user_id: userId,
          conversation_id: conversation.id,
          display_name: participant.profile?.display_name || 'Someone',
          timestamp: Date.now(),
        };
        setTypingUsers((prev) => ({
          ...prev,
          [conversation.id]: [
            ...(prev[conversation.id]?.filter((t) => t.user_id !== userId) || []),
            indicator,
          ],
        }));
        // Remove typing indicator after 5 seconds
        setTimeout(() => setTypingUsers(drop), 5000);
      }),
    );

    return () => unsubscribes.forEach((unsubscribe) => unsubscribe());
  }, [user, conversations]);

  // Initial fetch
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- effect synchronizes state with external props/data; React Compiler can't infer the sync direction. Documented exemption from the eslint.config.js staged-ratchet plan.
    fetchConversations();
  }, [fetchConversations]);

  return {
    conversations,
    messages,
    loading,
    sendingMessage,
    typingUsers,
    hasMore,
    loadingOlder,
    fetchMessages,
    fetchOlderMessages,
    loadFromTimestamp,
    sendMessage,
    startConversation,
    addReaction,
    editMessage,
    deleteMessage,
    hideMessageForMe,
    clearConversation,
    markAsRead,
    sendTypingIndicator,
    stopTypingIndicator,
    refetchConversations: fetchConversations,
  };
};
