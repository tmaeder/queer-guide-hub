import { useTranslation } from 'react-i18next';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import type { FriendProfile } from '@/hooks/useFriendProfiles';

/** How many online friends' faces the menu row shows before the count. */
const STACK_MAX = 3;

/**
 * "N friends online" as a trailing count — a dot, the number, and an `sr-only`
 * sentence that is the only thing AT reads.
 *
 * Extracted because the header's avatar menu and the mobile nav sheet carried
 * this block byte-for-byte identically, down to the `aria-hidden` on both
 * visible parts and the pluralised `sr-only` string. Both copies also used a
 * raw `text-xs` (12px, off the micro-scale ladder).
 *
 * Renders nothing while the count is still loading (`null`), which is what
 * both call sites did and what `HeaderFriendsOnline.test.tsx` asserts.
 */
export interface FriendsOnlineCountProps {
  /** `null` means "not loaded yet" — render nothing rather than a zero. */
  count: number | null;
  /**
   * The online friends themselves. When given, up to three faces render as an
   * overlapping stack before the count, so the row says WHO and not only how
   * many. Decorative: the full list lives on /hub/friends, which this row links to.
   */
  friends?: FriendProfile[] | null;
}

export function FriendsOnlineCount({ count, friends }: FriendsOnlineCountProps) {
  const { t } = useTranslation();
  if (count === null) return null;
  return (
    <span className="ml-auto flex items-center gap-1.5 text-13 tabular-nums text-muted-foreground">
      {friends && friends.length > 0 ? (
        <span aria-hidden className="flex -space-x-2">
          {friends.slice(0, STACK_MAX).map((f) => (
            <Avatar key={f.user_id} className="h-5 w-5 ring-2 ring-background">
              <AvatarImage src={f.avatar_url || undefined} alt="" />
              <AvatarFallback className="text-3xs">
                {(f.display_name || '?').charAt(0).toUpperCase()}
              </AvatarFallback>
            </Avatar>
          ))}
        </span>
      ) : (
        <span aria-hidden className="h-2 w-2 rounded-full bg-foreground" />
      )}
      <span aria-hidden>{count}</span>
      <span className="sr-only">
        {t('header.userMenu.friendsOnline', '{{count}} online', { count })}
      </span>
    </span>
  );
}
