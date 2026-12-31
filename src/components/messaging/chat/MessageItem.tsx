import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  MoreVertical,
  Smile,
  Check,
  CheckCheck,
  Clock,
  Eye,
  Reply,
  Pencil,
  Trash2,
  Flag,
} from '@/components/icons';
import { ReportContentDialog } from '@/components/moderation/ReportContentDialog';
import { formatDistanceToNow } from 'date-fns';
import type { Message } from '@/hooks/useMessaging';
import { EmojiPicker } from '@/components/messaging/EmojiPicker';
import { ReactionBurst } from '@/components/messaging/ReactionBurst';
import { AnimatedSticker } from './AnimatedSticker';
import { QUICK_REACTIONS } from '@/lib/emojiData';
import { jumboTier } from '@/lib/messageRender';
import { resolveSticker, stickerPreview } from '@/lib/chatStickers';
import { EntityShareCard } from '@/components/messaging/chat/EntityShareCard';
import { isEntityShareMeta } from '@/components/messaging/chat/entityShare';
import { SubmissionChatCard } from '@/components/messaging/chat/SubmissionChatCard';
import { isSubmissionMeta } from '@/components/messaging/chat/submissionShare';
import { ImageMessageBubble } from '@/components/messaging/chat/ImageMessageBubble';
import { imageAttachment } from '@/components/messaging/chat/chatImage';
import { ItineraryChatCard } from '@/components/messaging/chat/ItineraryChatCard';
import { isItineraryMeta } from '@/components/messaging/chat/itineraryShare';
import { AvatarDecor } from '@/components/profile/AvatarDecor';
import { ConfirmDeleteDialog, type DeleteTarget } from './ConfirmDeleteDialog';

interface MessageItemProps {
  message: Message;
  isOwn: boolean;
  currentUserId?: string;
  replyingTo?: Message | null;
  highlighted?: boolean;
  onReaction: (messageId: string, emoji: string) => void;
  onReply: (message: Message) => void;
  onEdit: (message: Message) => void;
  /** Delete the member's own message for everyone (soft delete). */
  onDelete: (messageId: string) => void;
  /** Delete any message for the current member only. */
  onDeleteForMe: (message: Message) => void;
  onScrollToMessage: (messageId: string) => void;
  /** Group message with no device signature: anyone in the group could have written it. */
  unverifiedSender?: boolean;
  /** Up to 5 readable messages before this one, offered as report context. */
  reportContext?: () => ReportContextMessage[];
  /** Same sender as the message above, minutes apart: no repeated name and avatar. */
  continued?: boolean;
  /** The next message continues this run: no timestamp row, tight spacing. */
  followed?: boolean;
}

export interface ReportContextMessage {
  id: string;
  name: string;
  content: string;
  frankingKey?: string;
}

interface GroupedReaction {
  emoji: string;
  count: number;
  mine: boolean;
  names: string[];
}

function groupReactions(message: Message, currentUserId?: string): GroupedReaction[] {
  const map = new Map<string, GroupedReaction>();
  for (const r of message.reactions ?? []) {
    const g = map.get(r.emoji) ?? { emoji: r.emoji, count: 0, mine: false, names: [] };
    g.count += 1;
    if (r.user_id === currentUserId) g.mine = true;
    if (r.user?.display_name) g.names.push(r.user.display_name);
    map.set(r.emoji, g);
  }
  return [...map.values()];
}

const MessageStatusIcon = ({ status }: { status?: Message['status'] }) => {
  switch (status) {
    case 'sending':
      return <Clock size={12} className="text-muted-foreground" />;
    case 'sent':
      return <Check size={12} className="text-muted-foreground" />;
    case 'delivered':
      return <CheckCheck size={12} className="text-muted-foreground" />;
    case 'read':
      return <Eye size={12} />;
    default:
      return null;
  }
};

export const MessageItem = ({
  message,
  isOwn,
  currentUserId,
  replyingTo,
  highlighted,
  onReaction,
  onReply,
  onEdit,
  onDelete,
  onDeleteForMe,
  onScrollToMessage,
  unverifiedSender,
  reportContext,
  continued,
  followed,
}: MessageItemProps) => {
  const { t } = useTranslation();
  const [burst, setBurst] = useState<string | null>(null);
  const [reporting, setReporting] = useState(false);
  const [contextMessages, setContextMessages] = useState<ReportContextMessage[]>([]);
  const [confirmDelete, setConfirmDelete] = useState<DeleteTarget | null>(null);
  const isDeleted = !!message.deleted_at;
  // Optimistic message not yet stored: nothing to delete server-side.
  const isPending = message.id.startsWith('temp-');
  // Encrypted message this device cannot open (yet)
  const locked = !isDeleted && (message.e2ee === 'pending' || message.e2ee === 'failed');
  const jumbo =
    isDeleted || locked ? 0 : message.message_type === 'sticker' ? 2 : jumboTier(message.content);
  const sticker = locked ? null : resolveSticker(message.content);
  // Stick-on entrance only for stickers that arrive while the chat is open, not for history.
  const [freshSticker] = useState(
    () =>
      message.status === 'sending' || Date.now() - new Date(message.created_at).getTime() < 10_000,
  );

  const react = (emoji: string) => {
    onReaction(message.id, emoji);
    setBurst(emoji);
  };

  const grouped = groupReactions(message, currentUserId);
  // A run shows one timestamp, under its last message. Keep it wherever it
  // carries more than the time: an edit, or a message still sending.
  const showFooter = !followed || !!message.edited_at || message.status === 'sending' || isDeleted;

  return (
    <div
      id={`msg-${message.id}`}
      style={{ justifyContent: isOwn ? 'flex-end' : 'flex-start' }}
      className={cn('group flex', followed ? 'mb-1' : 'mb-4')}
    >
      <div style={{ maxWidth: '70%', order: isOwn ? 2 : 1 }}>
        {!isOwn && !continued && (
          <div className="flex items-center gap-2 mb-1">
            <AvatarDecor userId={message.sender_id} size={24}>
              <Avatar style={{ height: 24, width: 24 }}>
                <AvatarImage src={message.sender?.avatar_url || ''} />
                <AvatarFallback>{message.sender?.display_name?.charAt(0) || 'U'}</AvatarFallback>
              </Avatar>
            </AvatarDecor>
            <span className="text-xs text-muted-foreground">
              {message.sender?.display_name || 'Unknown User'}
            </span>
          </div>
        )}

        <div className="relative">
          {burst && <ReactionBurst emoji={burst} onDone={() => setBurst(null)} />}

          {/* Hover toolbar: floats above the bubble so it reserves no space. */}
          {!isDeleted && (
            <div
              className={cn(
                'pointer-events-none absolute bottom-full z-10 mb-1 flex w-max max-w-[calc(100vw-2rem)] flex-wrap items-center rounded-element bg-card opacity-0 shadow-soft transition-opacity group-hover:pointer-events-auto group-hover:opacity-100 focus-within:pointer-events-auto focus-within:opacity-100',
                isOwn ? 'right-0' : 'left-0',
              )}
            >
              {QUICK_REACTIONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => react(emoji)}
                  className="flex min-h-11 min-w-11 items-center justify-center rounded-badge text-sm transition-colors hover:bg-muted"
                >
                  {emoji}
                </button>
              ))}
              <EmojiPicker
                onSelect={react}
                side="top"
                align={isOwn ? 'end' : 'start'}
                trigger={
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-6 w-6 p-0"
                    aria-label={t('chat.react', { defaultValue: 'React' })}
                  >
                    <Smile size={13} />
                  </Button>
                }
              />
              <Button
                variant="ghost"
                size="sm"
                className="h-6 w-6 p-0"
                aria-label={t('chat.reply.action', { defaultValue: 'Reply' })}
                onClick={() => onReply(message)}
              >
                <Reply size={13} />
              </Button>
              {!isPending && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-6 w-6 p-0"
                      aria-label={t('common.more', { defaultValue: 'More' })}
                    >
                      <MoreVertical size={13} />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {isOwn && (
                      <DropdownMenuItem onClick={() => onEdit(message)}>
                        <Pencil size={14} className="mr-2" />
                        {t('common.edit', { defaultValue: 'Edit' })}
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem onClick={() => setConfirmDelete('message-for-me')}>
                      <Trash2 size={14} className="mr-2" />
                      {t('chat.delete.forMe', { defaultValue: 'Delete for me' })}
                    </DropdownMenuItem>
                    {isOwn && (
                      <DropdownMenuItem
                        onClick={() => setConfirmDelete('message-for-everyone')}
                        className="text-destructive focus:text-destructive"
                      >
                        <Trash2 size={14} className="mr-2" />
                        {t('chat.delete.forEveryone', { defaultValue: 'Delete for everyone' })}
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              {!isOwn && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-6 w-6 p-0"
                  aria-label={t('chat.report', { defaultValue: 'Report message' })}
                  onClick={() => {
                    setContextMessages(reportContext?.() ?? []);
                    setReporting(true);
                  }}
                >
                  <Flag size={13} />
                </Button>
              )}
            </div>
          )}

          {/* Quoted reply stub */}
          {replyingTo && !isDeleted && (
            <button
              type="button"
              onClick={() => onScrollToMessage(replyingTo.id)}
              className="mb-1 flex w-full flex-col items-start gap-0.5 rounded-element border-l border-border-hairline bg-muted/60 px-2 py-1 text-left"
            >
              <span className="text-2xs font-medium text-foreground">
                {replyingTo.sender?.display_name ||
                  t('chat.reply.someone', { defaultValue: 'Someone' })}
              </span>
              <span className="line-clamp-1 text-xs text-muted-foreground">
                {replyingTo.deleted_at
                  ? t('chat.deleted', { defaultValue: 'Message deleted' })
                  : stickerPreview(replyingTo.content)}
              </span>
            </button>
          )}

          {!isDeleted && message.message_type === 'image' && imageAttachment(message) ? (
            <ImageMessageBubble
              image={imageAttachment(message)!}
              caption={message.content}
              isOwn={isOwn}
              sending={message.status === 'sending'}
              highlighted={highlighted}
            />
          ) : !isDeleted &&
            message.message_type === 'entity_share' &&
            isEntityShareMeta(message.metadata) ? (
            <EntityShareCard meta={message.metadata} note={message.content} />
          ) : !isDeleted &&
            message.message_type === 'itinerary' &&
            isItineraryMeta(message.metadata) ? (
            <ItineraryChatCard meta={message.metadata} />
          ) : !isDeleted &&
            message.message_type === 'submission' &&
            isSubmissionMeta(message.metadata) ? (
            <SubmissionChatCard messageId={message.id} meta={message.metadata} />
          ) : !isDeleted && message.message_type === 'sticker' && sticker ? (
            <AnimatedSticker
              src={sticker.src}
              label={sticker.label}
              fresh={freshSticker}
              className="h-36 w-36"
              style={{
                marginLeft: isOwn ? 'auto' : undefined,
                opacity: message.status === 'sending' ? 0.6 : 1,
                ...(highlighted
                  ? {
                      outline: '2px solid hsl(var(--foreground))',
                      borderRadius: 'var(--radius-element)',
                    }
                  : {}),
              }}
            />
          ) : jumbo > 0 && !isDeleted ? (
            <div
              className="leading-none"
              style={{
                fontSize: message.message_type === 'sticker' || jumbo === 2 ? 56 : 40,
                textAlign: isOwn ? 'right' : 'left',
                opacity: message.status === 'sending' ? 0.6 : 1,
                ...(highlighted
                  ? {
                      outline: '2px solid hsl(var(--foreground))',
                      borderRadius: 'var(--radius-element)',
                    }
                  : {}),
              }}
            >
              {message.content}
            </div>
          ) : (
            <div
              className="transition-shadow"
              style={{
                paddingLeft: 16,
                paddingRight: 16,
                paddingTop: 8,
                paddingBottom: 8,
                borderRadius: 'var(--radius-container)',
                ...(isOwn
                  ? {
                      backgroundColor: 'hsl(var(--primary))',
                      color: 'hsl(var(--primary-foreground))',
                      borderBottomRightRadius: 'var(--radius-element)',
                    }
                  : {
                      backgroundColor: 'hsl(var(--muted))',
                      borderBottomLeftRadius: 'var(--radius-element)',
                    }),
                ...(message.status === 'sending' ? { opacity: 0.6 } : {}),
                ...(highlighted ? { boxShadow: '0 0 0 2px hsl(var(--foreground))' } : {}),
              }}
            >
              {isDeleted ? (
                <p className="text-sm italic opacity-70">
                  {t('chat.deleted', { defaultValue: 'Message deleted' })}
                </p>
              ) : locked ? (
                <p className="text-sm italic opacity-70">
                  {message.e2ee === 'pending'
                    ? t('chat.e2ee.pending', {
                        defaultValue:
                          'Encrypted message. This device gets the key the next time another person in this conversation opens Queer Guide.',
                      })
                    : t('chat.e2ee.failed', {
                        defaultValue: 'This encrypted message could not be opened.',
                      })}
                </p>
              ) : (
                <>
                  <p className="text-sm whitespace-pre-wrap break-words">{message.content}</p>
                  {unverifiedSender && (
                    <p className="text-xs italic opacity-70">
                      {t('chat.e2ee.unsigned', {
                        defaultValue:
                          'Sender not verified: sent without a device signature, so anyone in this group could have written it.',
                      })}
                    </p>
                  )}
                </>
              )}
            </div>
          )}

          {showFooter && (
            <div className={cn('mt-1 flex items-center gap-2', isOwn && 'justify-end')}>
              <span className="text-xs text-muted-foreground">
                {formatDistanceToNow(new Date(message.created_at), { addSuffix: true })}
              </span>
              {message.edited_at && !isDeleted && (
                <span className="text-2xs text-muted-foreground">
                  {t('chat.edited', { defaultValue: 'edited' })}
                </span>
              )}
              {isOwn && <MessageStatusIcon status={message.status} />}
            </div>
          )}

          {/* Grouped reaction badges with counts + who-reacted tooltip */}
          {grouped.length > 0 && (
            <TooltipProvider>
              <div style={{ flexWrap: 'wrap' }} className="flex gap-1 mt-2">
                {grouped.map((g) => (
                  <Tooltip key={g.emoji}>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        onClick={() => react(g.emoji)}
                        className={`rounded-badge border px-1.5 py-0.5 text-xs transition-colors ${
                          g.mine ? 'bg-muted' : 'border-border bg-muted hover:bg-muted/70'
                        }`}
                      >
                        {g.emoji} {g.count}
                      </button>
                    </TooltipTrigger>
                    {g.names.length > 0 && <TooltipContent>{g.names.join(', ')}</TooltipContent>}
                  </Tooltip>
                ))}
              </div>
            </TooltipProvider>
          )}
        </div>
      </div>
      {!isOwn && (
        <ReportContentDialog
          open={reporting}
          onOpenChange={setReporting}
          contentType="message"
          contextMessages={contextMessages}
          contentId={message.id}
          targetUserId={message.sender_id}
          evidence={
            locked || !message.content
              ? undefined
              : { content: message.content, frankingKey: message.franking_key }
          }
        />
      )}
      <ConfirmDeleteDialog
        target={confirmDelete}
        onCancel={() => setConfirmDelete(null)}
        onConfirm={(target) => {
          setConfirmDelete(null);
          if (target === 'message-for-everyone') onDelete(message.id);
          else onDeleteForMe(message);
        }}
      />
    </div>
  );
};
