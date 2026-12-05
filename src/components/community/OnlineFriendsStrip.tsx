import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { MessageCircle } from '@/components/icons';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { StatusPicker } from '@/components/status/StatusPicker';
import { useLocalizedNavigate } from '@/hooks/useLocalizedNavigate';
import { useStartDirectConversation } from '@/hooks/useStartDirectConversation';
import type { FriendProfile } from '@/hooks/useFriendProfiles';

export interface OnlineFriendsStripProps {
  /** From `useOnlineFriends` — `null` while loading renders nothing. */
  friends: FriendProfile[] | null;
  /** `row`: compact avatar strip. `list`: one row per friend with a message button. */
  variant: 'row' | 'list';
  /** Cap on rendered friends; the rest collapse into a "+N" link to the friends page. */
  max?: number;
  /**
   * Row variant only: called instead of linking to the profile, e.g. the inbox
   * opens a direct conversation in place.
   */
  onSelect?: (userId: string) => void;
  /** Render the explanatory empty state instead of nothing when nobody is online. */
  showEmpty?: boolean;
  className?: string;
}

function OnlineAvatar({ friend, size }: { friend: FriendProfile; size: 'sm' | 'md' }) {
  const name = friend.display_name || '?';
  return (
    <span className="relative inline-flex shrink-0">
      <Avatar className={size === 'sm' ? 'h-8 w-8' : 'h-10 w-10'}>
        <AvatarImage src={friend.avatar_url || undefined} alt="" />
        <AvatarFallback>{name.charAt(0).toUpperCase()}</AvatarFallback>
      </Avatar>
      {/* Ink dot with a paper ring, matching the inbox rail's online dot. */}
      <span
        aria-hidden
        className="border-2 absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-background bg-foreground"
      />
    </span>
  );
}

/**
 * Which of the signed-in user's friends are online right now.
 *
 * Presence is opt-in (`presence_visibility.global_dot`, off by default), so the
 * empty state says so instead of implying nobody is around, and offers the
 * reader's own switch. Never shows anyone who is not an accepted friend.
 */
export function OnlineFriendsStrip({
  friends,
  variant,
  max,
  onSelect,
  showEmpty = false,
  className,
}: OnlineFriendsStripProps) {
  const { t } = useTranslation();
  const navigate = useLocalizedNavigate();
  const { start, pendingId } = useStartDirectConversation();
  const [statusOpen, setStatusOpen] = useState(false);

  if (friends === null) return null;

  if (friends.length === 0) {
    if (!showEmpty) return null;
    return (
      <div className={cn('flex flex-col items-start gap-2', className)}>
        <p className="text-sm text-muted-foreground">
          {t('people.onlineFriends.empty', 'No friends online.')}{' '}
          {t(
            'people.onlineFriends.optInNote',
            'Only friends who share their online status appear here.',
          )}
        </p>
        <Button variant="link" size="sm" className="h-auto p-0" onClick={() => setStatusOpen(true)}>
          {t('people.onlineFriends.ownStatus', 'Your online status')}
        </Button>
        <StatusPicker open={statusOpen} onOpenChange={setStatusOpen} />
      </div>
    );
  }

  const shown = max ? friends.slice(0, max) : friends;
  const hidden = friends.length - shown.length;
  const nameOf = (f: FriendProfile) => f.display_name || t('common.unknownUser', 'Someone');

  const openChat = async (userId: string) => {
    const conversationId = await start(userId);
    if (conversationId) navigate(`/messages?conversation=${conversationId}`);
  };

  if (variant === 'row') {
    return (
      <ul
        className={cn('flex items-start gap-2 overflow-x-auto', className)}
        aria-label={t('people.onlineFriends.title', 'Online now')}
      >
        {shown.map((f) => {
          const label = t('people.onlineFriends.isOnline', '{{name}}, online', {
            name: nameOf(f),
          });
          const inner = (
            <>
              <OnlineAvatar friend={f} size="sm" />
              <span className="w-12 truncate text-center text-2xs text-muted-foreground">
                {nameOf(f)}
              </span>
            </>
          );
          return (
            <li key={f.user_id}>
              {onSelect ? (
                <button
                  type="button"
                  onClick={() => onSelect(f.user_id)}
                  aria-label={label}
                  className="flex min-h-0 flex-col items-center gap-1 rounded-element p-0.5"
                >
                  {inner}
                </button>
              ) : (
                <LocalizedLink
                  to={`/user/${f.user_id}`}
                  aria-label={label}
                  className="flex flex-col items-center gap-1 rounded-element p-0.5 no-underline"
                >
                  {inner}
                </LocalizedLink>
              )}
            </li>
          );
        })}
        {hidden > 0 && (
          <li>
            <LocalizedLink
              to="/hub/friends"
              aria-label={t('people.onlineFriends.more', '{{count}} more online', {
                count: hidden,
              })}
              className="flex h-8 w-8 items-center justify-center rounded-full bg-muted text-2xs font-medium tabular-nums text-foreground no-underline"
            >
              +{hidden}
            </LocalizedLink>
          </li>
        )}
      </ul>
    );
  }

  return (
    <ul
      className={cn('flex flex-col gap-2', className)}
      aria-label={t('people.onlineFriends.title', 'Online now')}
    >
      {shown.map((f) => (
        <li key={f.user_id} className="flex items-center gap-4">
          <OnlineAvatar friend={f} size="md" />
          <div className="min-w-0 flex-1">
            <LocalizedLink to={`/user/${f.user_id}`} className="block truncate font-medium">
              {nameOf(f)}
            </LocalizedLink>
            <p className="text-2xs text-muted-foreground">
              {t('people.onlineFriends.online', 'Online')}
            </p>
          </div>
          <Button
            variant="soft"
            size="sm"
            disabled={pendingId === f.user_id}
            onClick={() => void openChat(f.user_id)}
            aria-label={t('people.onlineFriends.messageName', 'Message {{name}}', {
              name: nameOf(f),
            })}
          >
            <MessageCircle size={16} className="mr-2" aria-hidden />
            {t('people.onlineFriends.message', 'Message')}
          </Button>
        </li>
      ))}
      {hidden > 0 && (
        <li>
          <LocalizedLink to="/hub/friends" className="text-13 text-muted-foreground">
            {t('people.onlineFriends.more', '{{count}} more online', { count: hidden })}
          </LocalizedLink>
        </li>
      )}
    </ul>
  );
}
