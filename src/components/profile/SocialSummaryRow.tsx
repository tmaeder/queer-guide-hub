import { Fragment } from 'react';
import { useTranslation } from 'react-i18next';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { useSocialSummary } from '@/hooks/useSocialSummary';
import { cn } from '@/lib/utils';

interface SocialSummaryRowProps {
  userId: string;
  isOwnProfile: boolean;
  onPostsClick?: () => void;
  /**
   * Owner preview of another audience: drop what the owner chose not to show.
   * Visitors need no flag — the RPC already returns NULL for a hidden count.
   */
  hideFriends?: boolean;
  hideGroups?: boolean;
  className?: string;
}

/**
 * Friends / groups / posts as one line of counts under the member's name.
 * Counts link to their surfaces; zero and hidden counts are left out.
 */
export function SocialSummaryRow({
  userId,
  isOwnProfile,
  onPostsClick,
  hideFriends = false,
  hideGroups = false,
  className,
}: SocialSummaryRowProps) {
  const { t } = useTranslation();
  const { data } = useSocialSummary(userId);

  const items = [
    {
      key: 'friends',
      label: t('profile.social.friends', {
        count: data?.friends ?? 0,
        defaultValue: data?.friends === 1 ? 'friend' : 'friends',
      }),
      count: hideFriends ? 0 : (data?.friends ?? 0),
      note: data?.mutual
        ? t('profile.social.mutual', { count: data.mutual, defaultValue: `${data.mutual} mutual` })
        : undefined,
      to: isOwnProfile ? '/hub/friends' : undefined,
    },
    {
      key: 'groups',
      label: t('profile.social.groups', {
        count: data?.groups ?? 0,
        defaultValue: data?.groups === 1 ? 'group' : 'groups',
      }),
      count: hideGroups ? 0 : (data?.groups ?? 0),
      to: isOwnProfile ? '/meet/groups?tab=mine' : undefined,
    },
    {
      key: 'posts',
      label: t('profile.social.posts', {
        count: data?.posts ?? 0,
        defaultValue: data?.posts === 1 ? 'post' : 'posts',
      }),
      count: data?.posts ?? 0,
      onClick: onPostsClick,
    },
  ].filter((item) => item.count > 0);

  if (!data || items.length === 0) return null;

  const cls =
    'inline-flex min-h-0 items-baseline gap-1 rounded-badge text-15 text-muted-foreground no-underline';
  const linkCls = 'hover:text-foreground hover:underline underline-offset-4';

  return (
    <p
      aria-label={t('profile.social.summary', { defaultValue: 'Community summary' })}
      className={cn('flex flex-wrap items-baseline gap-x-2 gap-y-1', className)}
    >
      {items.map(({ key, label, count, note, to, onClick }, i) => {
        const inner = (
          <>
            <span className="font-bold tabular-nums text-foreground">{count}</span>
            <span>{label}</span>
            {note && <span className="text-13">— {note}</span>}
          </>
        );
        return (
          <Fragment key={key}>
            {i > 0 && (
              <span aria-hidden="true" className="text-muted-foreground">
                ·
              </span>
            )}
            {to ? (
              <LocalizedLink to={to} className={cn(cls, linkCls)}>
                {inner}
              </LocalizedLink>
            ) : onClick ? (
              <button type="button" onClick={onClick} className={cn(cls, linkCls)}>
                {inner}
              </button>
            ) : (
              <span className={cls}>{inner}</span>
            )}
          </Fragment>
        );
      })}
    </p>
  );
}
