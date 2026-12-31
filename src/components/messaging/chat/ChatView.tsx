import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { useTranslation } from 'react-i18next';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { MessageCircle, Search, X, CalendarClock, Users, Lock, Trash2 } from '@/components/icons';
import { supabase } from '@/integrations/supabase/client';
import { useMessaging, type Message } from '@/hooks/useMessaging';
import { CallButton } from '@/components/calls/CallButton';
import { useChatImageUpload, type ChatImage } from '@/hooks/useChatImageUpload';
import { EncryptionStatus } from './EncryptionStatus';
import { DisappearingTimer } from './DisappearingTimer';
import { useUnexpired } from '@/hooks/useDisappearingMessages';
import { ttlLabelKey } from '@/lib/messaging/disappearing';
import type { ReportContextMessage } from './MessageItem';
import { sameRun } from '@/lib/messageRuns';
import { useAuth } from '@/hooks/useAuth';
import { useProfile } from '@/hooks/useProfile';
import { readReceiptsEnabled } from '@/lib/messaging/readReceipts';
import { IntimateMatchThread } from '@/components/messaging/IntimateMatchThread';
import { JoyBurst } from '@/components/messaging/JoyBurst';
import { TypingIndicatorRow } from '@/components/messaging/TypingIndicatorRow';
import { useConversationPresence } from '@/hooks/useConversationPresence';
import { useConversationAvailability } from '@/hooks/useConversationAvailability';
import { usePublicStatus } from '@/hooks/usePublicStatus';
import { MessageItem } from './MessageItem';
import { ConfirmDeleteDialog } from './ConfirmDeleteDialog';
import { TravelInboxAddressBanner } from './TravelInboxAddressBanner';
import { MessageInput } from './MessageInput';
import { InChatSubmitSheet } from './InChatSubmitSheet';
import { useMessageListScroll } from './useMessageListScroll';
import { useJoyBurstTrigger } from './useJoyBurstTrigger';
import { stickerPreview } from '@/lib/chatStickers';

/** The timer a new match chat starts with (server-side default). */
const MATCH_DEFAULT_TTL = 604800;

interface ChatViewProps {
  conversationId: string;
  onBack: () => void;
}

interface SearchHit {
  id: string;
  content: string;
  created_at: string;
  sender_id: string;
  sender_display_name: string | null;
}

/**
 * The live chat detail pane: header, optional match ribbon, message list,
 * typing indicator, reactions, and composer. Owns its own useMessaging instance
 * (per-instance realtime channel topics), so it can be mounted on demand from
 * the unified inbox switch without disturbing the rail.
 *
 * Also renders group threads (conversation_type='group') — the message list,
 * composer, search and reactions machinery is already conversation_id-generic
 * (MessageItem shows each message's actual sender, not a fixed "other
 * participant"), so only the header needed a group-aware branch: group name +
 * member count instead of a single arbitrary member's identity, no
 * presence/vibe/streak/free-to-meet UI (all 1:1 concepts).
 */
export const ChatView = ({ conversationId, onBack }: ChatViewProps) => {
  const { t } = useTranslation();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const {
    conversations,
    messages,
    sendingMessage,
    typingUsers,
    hasMore,
    loadingOlder,
    fetchMessages,
    fetchOlderMessages,
    loadFromTimestamp,
    sendMessage,
    addReaction,
    editMessage,
    deleteMessage,
    hideMessageForMe,
    clearConversation,
    markAsRead,
    sendTypingIndicator,
    stopTypingIndicator,
  } = useMessaging();

  const [prefilledMessage, setPrefilledMessage] = useState<string | null>(null);
  const [replyTarget, setReplyTarget] = useState<Message | null>(null);
  const [editing, setEditing] = useState<Message | null>(null);
  const [composerKey, setComposerKey] = useState(0);
  const [submitSheetOpen, setSubmitSheetOpen] = useState(false);
  const [pendingImage, setPendingImage] = useState<ChatImage | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const { upload, uploading: uploadingImage } = useChatImageUpload(conversationId);

  const currentMessages = useUnexpired(messages[conversationId] || []);
  const currentMessagesRef = useRef(currentMessages);
  // Index of the first encrypted message that follows a plaintext user
  // message (pre-rollout history), or -1. System rows are server-authored and
  // plaintext by design, so they do not count.
  const encryptionStartIdx = useMemo(() => {
    let sawPlain = false;
    for (let i = 0; i < currentMessages.length; i++) {
      const m = currentMessages[i];
      if (m.message_type === 'system') continue;
      if (m.key_epoch != null || m.e2ee) {
        return sawPlain ? i : -1;
      }
      if (!m.deleted_at) sawPlain = true;
    }
    return -1;
  }, [currentMessages]);
  useEffect(() => {
    currentMessagesRef.current = currentMessages;
  });
  const currentTypingUsers = typingUsers[conversationId] || [];
  const isLoadingOlder = !!loadingOlder[conversationId];
  const messageById = (id: string | null) =>
    id ? (currentMessages.find((m) => m.id === id) ?? null) : null;

  const loadOlder = useCallback(() => {
    if (hasMore[conversationId] !== false && !loadingOlder[conversationId]) {
      void fetchOlderMessages(conversationId);
    }
  }, [conversationId, hasMore, loadingOlder, fetchOlderMessages]);

  const {
    highlightedId,
    messagesEndRef,
    inputRef,
    scrollRootRef,
    scrollToMessage,
    hasNewMessages,
    jumpToLatest,
  } = useMessageListScroll(conversationId, currentMessages, loadOlder, user?.id);

  useEffect(() => {
    void fetchMessages(conversationId);
  }, [conversationId, fetchMessages]);

  const latestMessageId = currentMessages[currentMessages.length - 1]?.id;
  useEffect(() => {
    const readVisibleMessages = () => {
      const viewport = scrollRootRef.current?.querySelector<HTMLElement>(
        '[data-radix-scroll-area-viewport]',
      );
      if (document.visibilityState !== 'visible' || hasNewMessages) return;
      if (viewport && viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight > 80)
        return;
      void markAsRead(conversationId).then(() => {
        void queryClient.invalidateQueries({ queryKey: ['inbox-feed', user?.id] });
        void queryClient.invalidateQueries({ queryKey: ['inbox-unread', user?.id] });
      });
    };
    readVisibleMessages();
    document.addEventListener('visibilitychange', readVisibleMessages);
    return () => document.removeEventListener('visibilitychange', readVisibleMessages);
  }, [
    conversationId,
    latestMessageId,
    hasNewMessages,
    markAsRead,
    queryClient,
    user?.id,
    scrollRootRef,
  ]);

  const handleSendMessage = async (content: string) => {
    if (editing) {
      const saved = await editMessage(editing.id, content);
      if (!saved) return false;
      setEditing(null);
    } else if (pendingImage) {
      const sent = await sendMessage(conversationId, content, replyTarget?.id, 'image', undefined, [
        {
          type: 'image',
          path: pendingImage.path,
          key: pendingImage.key,
          width: pendingImage.width,
          height: pendingImage.height,
        },
      ]);
      if (!sent) return false;
      setPendingImage(null);
      setReplyTarget(null);
    } else {
      const sent = await sendMessage(conversationId, content, replyTarget?.id);
      if (!sent) return false;
      setReplyTarget(null);
    }
    setPrefilledMessage(null);
    void stopTypingIndicator(conversationId);
    return true;
  };

  const handlePickImage = async (file: File) => {
    const img = await upload(file);
    if (img) setPendingImage(img);
  };

  // ── In-thread search ──────────────────────────────────────────────────────
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchHit[]>([]);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    const q = searchQuery.trim();
    if (!searchOpen || q.length < 2) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clearing results when the query is too short is a sync-with-external-input reset, not a cascading render.
      setSearchResults([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    const timer = setTimeout(async () => {
      const { data, error } = await supabase.rpc('search_conversation_messages', {
        p_conversation_id: conversationId,
        p_query: q,
        p_limit: 30,
      });
      // Encrypted messages are blank on the server, so also match the
      // decrypted messages loaded in this view. ponytail: covers the loaded
      // window only; full-history search needs a local index.
      const needle = q.toLowerCase();
      const local: SearchHit[] = currentMessagesRef.current
        .filter((m) => m.e2ee === 'ok' && !m.deleted_at && m.content.toLowerCase().includes(needle))
        .map((m) => ({
          id: m.id,
          content: m.content,
          created_at: m.created_at,
          sender_id: m.sender_id,
          sender_display_name: m.sender?.display_name ?? null,
        }));
      const server = error ? [] : ((data as SearchHit[]) ?? []);
      const seen = new Set(local.map((h) => h.id));
      setSearchResults(
        [...local, ...server.filter((h) => !seen.has(h.id))].sort((a, b) =>
          b.created_at.localeCompare(a.created_at),
        ),
      );
      setSearching(false);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchQuery, searchOpen, conversationId]);

  const jumpToResult = async (hit: SearchHit) => {
    if (!document.getElementById(`msg-${hit.id}`)) {
      await loadFromTimestamp(conversationId, hit.created_at);
    }
    // Let the list render before scrolling to the target.
    setTimeout(() => scrollToMessage(hit.id), 60);
    setSearchOpen(false);
    setSearchQuery('');
  };

  // Report context: the readable messages right before a message (both sides),
  // offered to the reporter, who chooses whether to include them.
  const reportContextFor = (messageId: string): ReportContextMessage[] => {
    const index = currentMessages.findIndex((m) => m.id === messageId);
    return currentMessages
      .slice(Math.max(0, index - 5), Math.max(0, index))
      .filter(
        (m) =>
          !m.deleted_at &&
          !!m.content &&
          !m.id.startsWith('temp-') &&
          m.e2ee !== 'pending' &&
          m.e2ee !== 'failed',
      )
      .map((m) => ({
        id: m.id,
        name:
          m.sender_id === user?.id
            ? t('chat.preview.you', { defaultValue: 'You' })
            : m.sender?.display_name || t('chat.reply.someone', { defaultValue: 'Someone' }),
        content: m.content,
        frankingKey: m.franking_key,
      }));
  };

  const handleReaction = async (messageId: string, emoji: string) => {
    await addReaction(messageId, emoji);
  };

  const handleReply = (message: Message) => {
    setEditing(null);
    setPrefilledMessage(null);
    setReplyTarget(message);
    inputRef.current?.focus();
  };

  const handleEdit = (message: Message) => {
    setReplyTarget(null);
    setEditing(message);
    setPrefilledMessage(message.content);
    setComposerKey((k) => k + 1);
    inputRef.current?.focus();
  };

  const cancelContext = () => {
    setReplyTarget(null);
    if (editing) {
      setEditing(null);
      setPrefilledMessage(null);
      setComposerKey((k) => k + 1);
    }
  };

  const conv = conversations.find((c) => c.id === conversationId);
  const isTravelInbox = conv?.system_kind === 'travel_inbox';
  const isGroup = conv?.conversation_type === 'group';
  // A group thread has N participants, not a single "other" party — presence,
  // vibe, streak and free-to-meet are all 1:1 concepts and stay gated off for
  // groups below rather than picking one arbitrary member to represent them.
  const otherParticipant = isGroup
    ? undefined
    : conv?.participants?.find((p) => p.user_id !== user?.id);
  // Reciprocal, like the setting says: a member who shares no read receipts
  // sees none either.
  const { profile: ownProfile } = useProfile();
  const showReceipts = readReceiptsEnabled(ownProfile?.privacy_settings);
  const otherReadAt = showReceipts ? (otherParticipant?.receipt_read_at ?? null) : null;
  const onlineInThread = useConversationPresence(conversationId);
  const { status: otherStatus } = usePublicStatus(otherParticipant?.user_id);
  const isOtherOnline = otherParticipant ? onlineInThread.has(otherParticipant.user_id) : false;
  const vibeEmoji = otherParticipant?.profile?.vibe_emoji ?? null;
  const vibeText = otherParticipant?.profile?.vibe_text ?? null;
  const vibeExpiresAt = otherParticipant?.profile?.vibe_expires_at ?? null;
  const firstMessageAt = currentMessages.length > 1 ? currentMessages[0].created_at : null;
  // Date.now() lives in useMemo (not render) to satisfy the purity rule; it
  // re-evaluates whenever the inputs change, which is fresh enough for both.
  /* eslint-disable react-hooks/purity, react-hooks/preserve-manual-memoization --
     time-derived display values (vibe expiry + streak); Date.now() in the memo is
     fresh enough and deps are read-only const projections. */
  const { vibeActive, streakDays } = useMemo(() => {
    const now = Date.now();
    const active = !!vibeText && (!vibeExpiresAt || new Date(vibeExpiresAt).getTime() > now);
    const days = firstMessageAt
      ? Math.floor((now - new Date(firstMessageAt).getTime()) / 86_400_000)
      : 0;
    return { vibeActive: active, streakDays: days };
  }, [vibeText, vibeExpiresAt, firstMessageAt]);
  /* eslint-enable react-hooks/purity, react-hooks/preserve-manual-memoization */
  const presenceLabel = isGroup
    ? t('chat.groupMemberCount', {
        defaultValue: '{{count}} members',
        // The loaded participant rows are the truth (RLS lets a member see
        // every participant of their own chat). participants_count is only a
        // fallback for while they load: it used to be written once at insert
        // and was 0 for every group chat created since July.
        count: conv?.participants?.length || conv?.participants_count || 0,
      })
    : isOtherOnline
      ? t('chat.activeNow', { defaultValue: 'Active now' })
      : vibeActive
        ? `${vibeEmoji ?? '✨'} ${vibeText}`
        : otherStatus?.text
          ? otherStatus.text
          : null;

  // Free-to-meet availability for this thread (self + other) — a 1:1 concept,
  // not offered for groups.
  const {
    selfAvailable,
    otherAvailable,
    toggle: toggleAvailability,
  } = useConversationAvailability(conversationId, otherParticipant?.user_id);

  // Queer-joy burst when a new match thread gets its first message.
  const { joy, setJoy } = useJoyBurstTrigger(conv?.conversation_type, currentMessages.length);
  const [e2eeBannerEl, setE2eeBannerEl] = useState<HTMLDivElement | null>(null);

  return (
    <div className="relative flex h-full min-h-0 flex-1 flex-col">
      {joy && <JoyBurst onDone={() => setJoy(false)} />}
      {/* Chat Header */}
      <div
        className="relative shrink-0 border-b px-2 py-2 md:p-4"
        style={{
          backgroundColor: 'hsl(var(--background) / 0.5)',
          backdropFilter: 'blur(8px)',
        }}
      >
        {/* Wraps the actions onto their own row when page zoom leaves too little
            width, instead of pushing them off the screen. */}
        <div className="flex flex-wrap items-center justify-between">
          <div className="flex min-w-0 flex-1 basis-28 items-center gap-2 md:gap-4">
            {/* Back button for mobile */}
            <Button
              variant="ghost"
              size="sm"
              style={{ height: 36, width: 36 }}
              className="min-h-11 min-w-11 p-0 md:hidden"
              aria-label={t('inbox.back', { defaultValue: 'Back to inbox' })}
              onClick={onBack}
            >
              <svg
                style={{ height: 20, width: 20 }}
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M15 19l-7-7 7-7"
                />
              </svg>
            </Button>

            <div className="relative shrink-0">
              <Avatar style={{ height: 40, width: 40 }}>
                {isGroup ? (
                  <AvatarFallback>
                    <Users size={18} aria-hidden />
                  </AvatarFallback>
                ) : (
                  <>
                    <AvatarImage src={otherParticipant?.profile?.avatar_url || ''} />
                    <AvatarFallback>
                      {otherParticipant?.profile?.display_name?.charAt(0) ||
                        (isTravelInbox ? '✈' : 'C')}
                    </AvatarFallback>
                  </>
                )}
              </Avatar>
              {isOtherOnline && (
                <div
                  className="rounded-full absolute bg-foreground"
                  style={{
                    bottom: -2,
                    right: -2,
                    width: 12,
                    height: 12,
                    border: '2px solid hsl(var(--background))',
                  }}
                ></div>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="font-medium overflow-hidden text-ellipsis whitespace-nowrap">
                {isGroup
                  ? conv?.title || t('chat.group', { defaultValue: 'Group' })
                  : otherParticipant?.profile?.display_name || conv?.title || 'Unknown User'}
              </p>
              {presenceLabel && (
                <p className="text-sm text-muted-foreground truncate">{presenceLabel}</p>
              )}
            </div>
          </div>

          <div className="ml-auto flex max-w-full flex-wrap items-center md:gap-1">
            {user && !isTravelInbox && (
              <EncryptionStatus
                me={user.id}
                conversationId={conversationId}
                bannerContainer={e2eeBannerEl}
                others={(conv?.participants ?? [])
                  .filter((p) => p.user_id !== user.id)
                  .map((p) => ({
                    userId: p.user_id,
                    name:
                      p.profile?.display_name ||
                      t('chat.reply.someone', { defaultValue: 'Someone' }),
                  }))}
              />
            )}
            {user && !isTravelInbox && conv && conv.conversation_type !== 'system' && (
              <DisappearingTimer
                conversationId={conversationId}
                ttl={conv.message_ttl_seconds}
                canChange={
                  !isGroup || !!conv.participants?.find((p) => p.user_id === user.id)?.is_admin
                }
              />
            )}
            <Button
              variant={searchOpen ? 'accent' : 'ghost'}
              size="sm"
              className="rounded-element p-0"
              style={{ height: 36, width: 36 }}
              onClick={() => setSearchOpen((v) => !v)}
              aria-label={t('chat.search.title', { defaultValue: 'Search in conversation' })}
              title={t('chat.search.title', { defaultValue: 'Search in conversation' })}
            >
              <Search size={16} />
            </Button>

            {otherParticipant &&
              !isTravelInbox &&
              (conv?.conversation_type === 'direct' || conv?.conversation_type === 'match') && (
                <CallButton
                  contextType="conversation"
                  contextId={conversationId}
                  variant="ghost"
                  iconOnly
                />
              )}
            {!isGroup && (
              <Button
                variant={selfAvailable ? 'accent' : 'ghost'}
                size="sm"
                className="rounded-element gap-1 px-2"
                style={{ height: 36 }}
                onClick={toggleAvailability}
                title={t('chat.freeToMeet.title', { defaultValue: 'Free to meet' })}
              >
                <CalendarClock size={16} />
                <span className="hidden text-13 sm:inline">
                  {selfAvailable
                    ? t('chat.freeToMeet.on', { defaultValue: 'Free now' })
                    : t('chat.freeToMeet.set', { defaultValue: 'Free to meet' })}
                </span>
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              className="rounded-element p-0"
              style={{ height: 36, width: 36 }}
              onClick={() => setConfirmClear(true)}
              aria-label={t('chat.delete.conversation', { defaultValue: 'Delete conversation' })}
              title={t('chat.delete.conversation', { defaultValue: 'Delete conversation' })}
            >
              <Trash2 size={16} />
            </Button>
          </div>
        </div>
        <ConfirmDeleteDialog
          target={confirmClear ? 'conversation' : null}
          otherName={isGroup ? null : otherParticipant?.profile?.display_name}
          onCancel={() => setConfirmClear(false)}
          onConfirm={() => {
            setConfirmClear(false);
            void clearConversation(conversationId).then((ok) => {
              if (!ok || !user) return;
              void queryClient.invalidateQueries({ queryKey: ['inbox-feed', user.id] });
              void queryClient.invalidateQueries({ queryKey: ['inbox-unread', user.id] });
              onBack();
            });
          }}
        />

        {/* In-thread search panel */}
        {searchOpen && (
          <div className="mt-2">
            <div className="relative">
              <Search className="absolute left-2 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('chat.search.placeholder', { defaultValue: 'Search messages…' })}
                className="h-9 rounded-element pl-8"
              />
            </div>
            {searchQuery.trim().length >= 2 && (
              <div className="mt-2 max-h-64 overflow-y-auto rounded-element bg-surface-container">
                {searching ? (
                  <p className="px-4 py-2 text-sm text-muted-foreground">
                    {t('common.loading', { defaultValue: 'Loading…' })}
                  </p>
                ) : searchResults.length === 0 ? (
                  <p className="px-4 py-2 text-sm text-muted-foreground">
                    {t('chat.search.empty', { defaultValue: 'No matches.' })}
                  </p>
                ) : (
                  searchResults.map((hit) => (
                    <button
                      key={hit.id}
                      type="button"
                      onClick={() => jumpToResult(hit)}
                      className="flex w-full flex-col items-start gap-0.5 px-4 py-2 text-left hover:bg-muted"
                    >
                      <span className="text-2xs font-medium text-foreground">
                        {hit.sender_display_name ||
                          t('chat.reply.someone', { defaultValue: 'Someone' })}
                        {' · '}
                        {new Date(hit.created_at).toLocaleDateString()}
                      </span>
                      <span className="line-clamp-2 text-sm text-muted-foreground">
                        {stickerPreview(hit.content)}
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Slot for the encryption "security code changed" banner, in normal
          flow so it pushes the messages down instead of covering them. */}
      <div ref={setE2eeBannerEl} className="shrink-0" />

      {/* Free-to-meet ribbon — 1:1 concept, not shown for groups */}
      {!isGroup && (otherAvailable || selfAvailable) && (
        <div className="bg-muted/50 px-4 py-1.5 text-center text-13 text-muted-foreground">
          {otherAvailable
            ? t('chat.freeToMeet.both', {
                defaultValue: '{{name}} is free to meet right now 🟢',
                name: otherParticipant?.profile?.display_name || 'They',
              })
            : t('chat.freeToMeet.youOnly', { defaultValue: "You're marked free to meet 🟢" })}
        </div>
      )}

      {/* Match thread ribbon — only for conversation_type='match' */}
      {conv?.conversation_type === 'match' && (
        <div className="px-4 pt-4 md:px-4 md:pt-4">
          <IntimateMatchThread
            conversationId={conversationId}
            hasMessages={currentMessages.length > 0}
            onPickOpeningMove={(prompt) => setPrefilledMessage(prompt)}
          />
        </div>
      )}

      {/* Messages */}
      <ScrollArea
        ref={scrollRootRef}
        className="min-h-0"
        style={{
          flex: 1,
          background:
            'linear-gradient(to bottom, hsl(var(--background) / 0.50), hsl(var(--background)))',
        }}
      >
        <div className="p-4 md:p-4">
          {isLoadingOlder && (
            <div className="flex justify-center py-2">
              <TrackLoader size={18} />
            </div>
          )}
          {isTravelInbox && <TravelInboxAddressBanner />}
          {/* Match chats start with a 7-day timer (migration
              99991796755206). Say so until someone changes it, which posts
              its own notice. */}
          {conv?.conversation_type === 'match' &&
            conv.message_ttl_seconds === MATCH_DEFAULT_TTL &&
            !currentMessages.some((m) => m.metadata?.kind === 'message_ttl') && (
              <p className="my-4 flex items-center justify-center gap-1.5 text-center text-2xs text-muted-foreground">
                <CalendarClock size={12} aria-hidden />
                {t('chat.disappearing.matchDefault', {
                  defaultValue:
                    'Messages in match chats disappear after 7 days. Either of you can change this with the timer above.',
                })}
              </p>
            )}
          {currentMessages.length === 0 ? (
            isTravelInbox ? null : (
              <div className="text-center py-8">
                <MessageCircle
                  size={48}
                  style={{ margin: '0 auto 16px' }}
                  className="text-muted-foreground"
                />
                <p className="text-muted-foreground">
                  {t('chat.emptyThread', {
                    defaultValue: 'No messages yet. Start the conversation!',
                  })}
                </p>
              </div>
            )
          ) : (
            <div>
              {streakDays >= 2 && (
                <p className="mb-4 text-center text-2xs text-muted-foreground">
                  {t('chat.streak', {
                    defaultValue: 'You two have been chatting for {{count}} days ✨',
                    count: streakDays,
                  })}
                </p>
              )}
              {currentMessages.map((rawMessage, idx) => {
                const node = (() => {
                  const isOwn = rawMessage.sender_id === user?.id;
                  if (
                    rawMessage.message_type === 'system' &&
                    rawMessage.metadata?.kind === 'message_ttl'
                  ) {
                    const seconds = (rawMessage.metadata.seconds as number | null) ?? null;
                    const who = isOwn
                      ? t('chat.reply.you', { defaultValue: 'You' })
                      : rawMessage.sender?.display_name ||
                        t('chat.reply.someone', { defaultValue: 'Someone' });
                    const l = ttlLabelKey(seconds);
                    return (
                      <p
                        key={rawMessage.id}
                        className="my-4 text-center text-2xs text-muted-foreground"
                      >
                        {seconds
                          ? t('chat.disappearing.setNotice', {
                              defaultValue: '{{who}} set disappearing messages to {{duration}}',
                              who,
                              duration: t(l.key, { defaultValue: l.defaultValue }),
                            })
                          : t('chat.disappearing.offNotice', {
                              defaultValue: '{{who}} turned off disappearing messages',
                              who,
                            })}
                      </p>
                    );
                  }
                  if (
                    rawMessage.message_type === 'system' &&
                    rawMessage.metadata?.kind === 'call_ended'
                  ) {
                    // Posted by call-webhook when a 1:1 call ends.
                    const seconds = (rawMessage.metadata.seconds as number | null) ?? null;
                    return (
                      <p
                        key={rawMessage.id}
                        className="my-4 text-center text-2xs text-muted-foreground"
                      >
                        {seconds
                          ? t('calls.endedNotice', {
                              defaultValue: 'Video call · {{minutes}} min',
                              minutes: Math.max(1, Math.round(seconds / 60)),
                            })
                          : t('calls.endedNoticeShort', { defaultValue: 'Video call ended' })}
                      </p>
                    );
                  }
                  // Derive read receipt: own message is "read" once the other
                  // participant's shared read position is at/after it.
                  const otherRead = otherReadAt ? new Date(otherReadAt).getTime() : 0;
                  const message =
                    isOwn &&
                    otherRead &&
                    new Date(rawMessage.created_at).getTime() <= otherRead &&
                    rawMessage.status !== 'sending'
                      ? { ...rawMessage, status: 'read' as const }
                      : rawMessage;
                  return (
                    <MessageItem
                      key={message.id}
                      message={message}
                      isOwn={isOwn}
                      currentUserId={user?.id}
                      replyingTo={messageById(message.reply_to_id)}
                      highlighted={highlightedId === message.id}
                      onReaction={handleReaction}
                      onReply={handleReply}
                      onEdit={handleEdit}
                      onDelete={deleteMessage}
                      onDeleteForMe={(m) => void hideMessageForMe(m)}
                      onScrollToMessage={scrollToMessage}
                      unverifiedSender={
                        isGroup && !isOwn && message.e2ee === 'ok' && message.signed === false
                      }
                      reportContext={() => reportContextFor(message.id)}
                      continued={
                        idx !== encryptionStartIdx && sameRun(currentMessages[idx - 1], rawMessage)
                      }
                      followed={
                        idx + 1 !== encryptionStartIdx &&
                        sameRun(rawMessage, currentMessages[idx + 1])
                      }
                    />
                  );
                })();
                // Older plaintext messages look identical to encrypted ones,
                // so mark where encryption began in this chat.
                if (idx !== encryptionStartIdx) return node;
                return [
                  <p
                    key={`e2ee-start-${rawMessage.id}`}
                    className="my-4 flex items-center justify-center gap-1.5 text-center text-2xs text-muted-foreground"
                  >
                    <Lock size={12} aria-hidden />
                    {t('chat.e2ee.startedNotice', {
                      defaultValue:
                        'Messages above were sent before end-to-end encryption, so Queer Guide can read them. Messages below are encrypted.',
                    })}
                  </p>,
                  node,
                ];
              })}

              <TypingIndicatorRow typingUsers={currentTypingUsers} />
              <div ref={messagesEndRef} />
            </div>
          )}
        </div>
      </ScrollArea>

      {hasNewMessages && (
        <div className="flex justify-center border-t bg-background py-2">
          <Button variant="outline" onClick={jumpToLatest}>
            {t('chat.newMessages', { defaultValue: 'New messages · Jump to latest' })}
          </Button>
        </div>
      )}

      {/* Reply / edit context banner */}
      {(replyTarget || editing) && (
        <div className="flex items-center justify-between gap-2 bg-muted/50 px-4 py-2">
          <div className="min-w-0">
            <p className="text-2xs font-medium text-foreground">
              {editing
                ? t('chat.editing', { defaultValue: 'Editing message' })
                : t('chat.replyingTo', {
                    defaultValue: 'Replying to {{name}}',
                    name:
                      replyTarget?.sender?.display_name ||
                      t('chat.reply.someone', { defaultValue: 'someone' }),
                  })}
            </p>
            <p className="line-clamp-1 text-xs text-muted-foreground">
              {editing ? editing.content : stickerPreview(replyTarget?.content ?? '')}
            </p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 w-7 shrink-0 p-0"
            aria-label={t('common.cancel', { defaultValue: 'Cancel' })}
            onClick={cancelContext}
          >
            <X size={16} />
          </Button>
        </div>
      )}

      {/* Message Input */}
      <MessageInput
        key={`${user?.id}:${conversationId}:${editing?.id ?? 'draft'}:${composerKey}`}
        draftKey={user ? `${user.id}:${conversationId}:${editing?.id ?? 'draft'}` : undefined}
        onSend={handleSendMessage}
        onTyping={() => sendTypingIndicator(conversationId)}
        onStopTyping={() => stopTypingIndicator(conversationId)}
        disabled={sendingMessage}
        inputRef={inputRef}
        prefilledMessage={prefilledMessage}
        onSticker={(emoji) => {
          void sendMessage(conversationId, emoji, undefined, 'sticker');
          void stopTypingIndicator(conversationId);
        }}
        onOpenSubmit={() => setSubmitSheetOpen(true)}
        onPickImage={handlePickImage}
        pendingImage={pendingImage}
        uploadingImage={uploadingImage}
        onClearImage={() => setPendingImage(null)}
      />

      <InChatSubmitSheet
        open={submitSheetOpen}
        onOpenChange={setSubmitSheetOpen}
        conversationId={conversationId}
      />
    </div>
  );
};
