import { useTranslation } from 'react-i18next';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { profileEditPath } from '@/lib/profileEditing';
import type { ProfileSocialSection } from '@/hooks/useProfileSocialDisplay';
import { useUserFriends } from '@/hooks/useUserFriends';
import type { FriendsDisplay } from '@/lib/profileSocialDisplay';

interface FriendsSectionProps {
  userId: string;
  isOwnProfile: boolean;
  display: ProfileSocialSection<FriendsDisplay>;
  /** Owner preview of another audience: the server leaves some friends out. */
  previewing?: boolean;
}

/** A member's friends on their profile: a list, a number, or nothing. */
export function FriendsSection({ userId, isOwnProfile, display, previewing }: FriendsSectionProps) {
  const { t } = useTranslation();
  const { friends, isLoading } = useUserFriends(userId, display.mode === 'list');

  const settingsLink = isOwnProfile && (
    <LocalizedLink to={profileEditPath(userId, 'privacy')} className="underline">
      {t('profile.privacySettings', 'Privacy settings')}
    </LocalizedLink>
  );

  if (display.mode === undefined) return null;

  if (display.mode === 'hidden') {
    return (
      <p className="text-13 text-muted-foreground">
        {t('profile.friends.hidden', 'Friends hidden at this visibility.')} {settingsLink}
      </p>
    );
  }

  if (display.mode === 'count') {
    const n = display.count ?? 0;
    return (
      <p className="text-15 text-muted-foreground">
        {n === 0
          ? t('profile.friends.countNone', 'No friends yet.')
          : n === 1
            ? t('profile.friends.countOne', '1 friend.')
            : t('profile.friends.countMany', { count: n, defaultValue: '{{count}} friends.' })}{' '}
        {settingsLink}
      </p>
    );
  }

  if (isLoading) {
    return <div className="h-16 rounded-container bg-card" />;
  }

  if (friends.length === 0) {
    return (
      <p className="text-15 text-muted-foreground">
        {t('profile.friends.noneListed', 'No friends to show.')}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <ul className="flex flex-wrap gap-4">
        {friends.map((f) => {
          const name = f.display_name || f.username || '';
          return (
            <li key={f.user_id} className="min-w-0 flex-1 basis-40">
              <LocalizedLink
                to={`/user/${f.user_id}`}
                className="flex min-w-0 items-center gap-2 rounded-element text-15 no-underline hover:underline underline-offset-4"
              >
                <Avatar style={{ height: 40, width: 40 }}>
                  <AvatarImage src={f.avatar_url || undefined} alt="" />
                  <AvatarFallback>{name.charAt(0).toUpperCase()}</AvatarFallback>
                </Avatar>
                <span className="truncate">{name}</span>
              </LocalizedLink>
            </li>
          );
        })}
      </ul>
      {previewing && (
        <p className="text-13 text-muted-foreground">
          {t(
            'profile.friends.previewNote',
            'Others only see friends who share their own friends with them.',
          )}
        </p>
      )}
    </div>
  );
}
