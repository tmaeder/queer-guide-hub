import type { ComponentType, ReactNode } from 'react';
import { shortLocation } from '@/lib/shortLocation';
import { Button } from '@/components/ui/button';
import { AvatarDisplay } from '@/components/profile/AvatarDisplay';
import type { AvatarConfig } from '@/components/profile/avatarConfig';
import { Cake, Calendar, Camera, Check, MapPin, Plus, UserRound } from '@/components/icons';
import { StartConversationButton } from '@/components/messaging/StartConversationButton';
import { TrustTierBadge } from '@/components/profile/TrustTierBadge';
import { UserRelationshipActions } from '@/components/profile/UserRelationshipActions';
import { SocialAccountsDisplay } from '@/components/profile/SocialAccountsDisplay';
import { readAccounts } from '@/lib/socialAccounts';
import { StatusBar } from '@/components/status/StatusBar';
import { FlagBanner } from '@/components/profile/FlagBanner';
import { HANKY_CODE, knownFlags } from '@/lib/flags';
import { publicDisplayName } from '@/lib/displayName';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { useTranslation } from 'react-i18next';
import type { UserStatus } from '@/hooks/useStatus';
import { TRACK_BG, trackForUser, type Track } from '@/components/transit/routeBulletMap';
import { cn } from '@/lib/utils';
import { ageFromDob } from '@/lib/intimate/ageBand';
import { useAuth } from '@/hooks/useAuth';
import { HankyLine } from '@/components/profile/HankyLine';
import { useAvatarDecor } from '@/hooks/useAvatarDecor';
import { useFollows } from '@/hooks/useFollows';
import { ProfileRouteBand } from '@/components/profile/ProfileRouteBand';

type IconType = ComponentType<{ size?: number; 'aria-hidden'?: boolean | 'true' }>;

/** A fact as a station on the member's line: its icon in a disc of their track
 *  colour, joined to the stop before it by a short stretch of the same line. */
function Stop({
  track,
  icon: Icon,
  first,
  children,
}: {
  track: Track;
  icon: IconType;
  first: boolean;
  children: ReactNode;
}) {
  return (
    <li className="flex items-center">
      {!first && (
        <span aria-hidden="true" className={cn('h-1.5 w-4 shrink-0 sm:w-6', TRACK_BG[track])} />
      )}
      <span className="inline-flex items-center gap-2 rounded-full bg-muted py-1 pl-1 pr-4 text-15 font-bold">
        <span
          aria-hidden="true"
          className={cn(
            'flex size-7 shrink-0 items-center justify-center rounded-full border-2 border-track-ring text-track-ring',
            TRACK_BG[track],
          )}
        >
          <Icon size={14} aria-hidden="true" />
        </span>
        {children}
      </span>
    </li>
  );
}

interface ProfileHeaderProps {
  profile: Record<string, unknown>;
  /** Owner looking at their own page through the "You" lens: edit controls. */
  isOwnProfile: boolean;
  /** Owner previewing through Community/Public: no owner controls, no visitor actions. */
  previewing?: boolean;
  status?: UserStatus | null;
  onEditStatus?: () => void;
  onEditAvatar?: () => void;
  /** Secondary controls (share, settings, report). Owners get them beside Edit
   *  profile; visitors at the end of the contact row. */
  tools?: ReactNode;
  /** One line of community counts, shown under the name. */
  summary?: ReactNode;
  /** Colour the member chose; else one derived from their id. */
  theme?: Track | null;
  /** Visitor opened one of the links (profile stats). */
  onLinkClick?: (url: string) => void;
}

function formatJoined(dateString: string) {
  return new Date(dateString).toLocaleDateString(undefined, { year: 'numeric', month: 'long' });
}

export function ProfileHeader({
  profile,
  isOwnProfile,
  previewing = false,
  status,
  onEditStatus,
  onEditAvatar,
  tools,
  summary,
  theme,
  onLinkClick,
}: ProfileHeaderProps) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { isFollowing, follow, unfollow } = useFollows();
  const showContact = !isOwnProfile && !previewing && !!user;
  const username = profile.username as string | undefined;
  // The @username handle is the single visible identity. display_name mirrors it;
  // publicDisplayName stays as an email-strip guard for any un-mirrored legacy row.
  const displayName = username
    ? `@${username}`
    : publicDisplayName(profile.display_name as string) || 'Anonymous User';
  const socialLinks = profile.social_links as Record<string, unknown> | undefined;
  const socialAccounts = readAccounts(profile.social_accounts, socialLinks);
  const hasStatus =
    !!status &&
    (status.emoji ||
      status.text ||
      status.dndActive ||
      status.travel ||
      (status.tags?.length ?? 0) > 0);

  const track = theme ?? trackForUser(String(profile.user_id ?? ''));
  const flagIds = (profile.identity_flags as string[] | undefined) ?? [];
  const hasFlags = knownFlags(flagIds).length > 0;
  // Same gate as the avatar pin: empty unless the member decorates their
  // avatar and this viewer may see their hanky code.
  const { data: decor } = useAvatarDecor(profile.user_id as string | undefined);
  const hanky = (decor?.hanky ?? []).filter((h) => HANKY_CODE.some((e) => e.id === h.colorId));
  const avatar = (
    // No AvatarDecor here: the flags are the banner and the hanky pockets
    // line up under it, so the avatar carries neither ring nor pin.
    <AvatarDisplay
      avatarUrl={profile.avatar_url as string | undefined}
      avatarConfig={profile.avatar_config as AvatarConfig | undefined}
      email={profile.user_id as string}
      size="xl"
    />
  );

  // Visitors get `age` from get_public_profile_safe only when the member opted
  // in; the owner's own row carries date_of_birth instead (never sent to others).
  const age =
    typeof profile.age === 'number'
      ? profile.age
      : ageFromDob(profile.date_of_birth as string | undefined);

  const meta = (
    [
      [UserRound, profile.pronouns as string | undefined],
      [Cake, age !== null ? t('profile.age', '{{age}} years', { age }) : undefined],
      [MapPin, profile.location ? shortLocation(profile.location as string) : undefined],
      [
        Calendar,
        profile.created_at
          ? t('profile.joined', 'Joined {{date}}', {
              date: formatJoined(profile.created_at as string),
            })
          : undefined,
      ],
    ] as [IconType, string | undefined][]
  ).filter((m): m is [IconType, string] => !!m[1]);

  return (
    <section
      aria-label={t('profile.headerLabel', 'Profile')}
      className="overflow-hidden rounded-container bg-card shadow-soft"
    >
      {/* The top band: the member's pride flags when they show any, else
          their line running across a plate in their track colour, with the
          avatar as the station it starts from. */}
      {hasFlags ? (
        <FlagBanner flagIds={flagIds} className="h-28 md:h-36" />
      ) : (
        <ProfileRouteBand track={track} className="h-28 md:h-36" />
      )}
      {/* Hanky pockets hang in a line under the band, on the right; the left
          padding keeps them clear of the avatar that overlaps this row.
          z-10 keeps their tooltips above the overlapping avatar row. */}
      <HankyLine hanky={hanky} className="relative z-10 pl-40 pr-6 md:pl-44 md:pr-8" />
      <div className="flex flex-col gap-4 px-6 pb-6 md:px-8 md:pb-8">
        {/* With a pocket row under the band the avatar reaches further up, so
            it still sits on the band. */}
        <div
          className={cn(
            'flex flex-wrap items-end justify-between gap-4',
            hanky.length > 0 ? '-mt-20' : '-mt-14',
          )}
        >
          <div className="relative shrink-0 rounded-full border-4 border-card bg-card shadow-soft">
            {isOwnProfile && onEditAvatar ? (
              <button
                type="button"
                onClick={onEditAvatar}
                aria-label={t('profile.editAvatar', 'Change avatar')}
                className="group block rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {avatar}
                <span
                  aria-hidden="true"
                  className="absolute -bottom-0.5 -right-0.5 flex size-8 items-center justify-center rounded-full bg-foreground text-background ring-4 ring-card transition-transform group-hover:scale-110"
                >
                  <Camera size={14} />
                </span>
              </button>
            ) : (
              avatar
            )}
          </div>

          {(isOwnProfile || previewing) && (
            <div className="flex flex-wrap items-center gap-2">
              {isOwnProfile && (
                <Button asChild>
                  <LocalizedLink to="/settings/profile">
                    {t('profile.editProfile', 'Edit profile')}
                  </LocalizedLink>
                </Button>
              )}
              {tools}
            </div>
          )}
        </div>

        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <h1 className="min-w-0 break-words font-display text-headline leading-none md:text-display">
              {displayName}
            </h1>
            <div className="flex flex-wrap items-center gap-2 text-13">
              <TrustTierBadge
                userId={profile.user_id as string}
                showLabel
                className="bg-muted px-2 py-1"
              />
              {!!profile.verified_identity && (
                <span className="inline-flex items-center gap-1 rounded-badge bg-foreground px-2 py-1 text-xs font-bold text-background">
                  <Check size={12} aria-hidden="true" />
                  {t('profile.verified', 'Verified')}
                </span>
              )}
            </div>
          </div>
          {summary}
        </div>

        {/* The status reads as something the member is saying: a speech
            bubble whose tight corner points back up at their name. */}
        {hasStatus ? (
          <StatusBar
            status={status ?? undefined}
            onClick={isOwnProfile ? onEditStatus : undefined}
            className="w-fit max-w-2xl rounded-container rounded-tl-badge bg-muted px-4 py-2"
          />
        ) : (
          isOwnProfile && (
            <button
              type="button"
              onClick={onEditStatus}
              className="inline-flex w-fit min-h-0 items-center gap-1.5 rounded-container rounded-tl-badge border border-dashed border-border px-4 py-2 text-sm text-muted-foreground hover:border-foreground hover:text-foreground"
            >
              <Plus size={14} aria-hidden="true" />
              {t('profile.setStatus', 'Set a status…')}
            </button>
          )
        )}

        {meta.length > 0 && (
          <ul
            aria-label={t('profile.facts', 'About')}
            className="flex flex-wrap items-center gap-y-2"
          >
            {meta.map(([icon, text], i) => (
              <Stop key={text} track={track} icon={icon} first={i === 0}>
                {text}
              </Stop>
            ))}
          </ul>
        )}

        {!!profile.bio && (
          <p className="max-w-2xl whitespace-pre-line text-body-lg text-foreground">
            {profile.bio as string}
          </p>
        )}

        {socialAccounts.length > 0 && (
          <SocialAccountsDisplay
            socialAccounts={profile.social_accounts}
            socialLinks={socialLinks}
            onLinkClick={onLinkClick}
            variant="chips"
          />
        )}

        {/* Contact comes after who the person is. The note states the real
            rules: get_or_create_direct_conversation lets any signed-in member
            open a DM unless either has blocked the other; a friend request
            waits for them to accept. */}
        {showContact && (
          <div className="flex flex-col gap-2 border-t border-border-hairline pt-4">
            <div className="flex flex-wrap items-center gap-2">
              <StartConversationButton
                userId={profile.user_id as string}
                userName={displayName}
                variant="default"
                label={t('profile.sayHi', 'Say hi')}
              />
              <Button
                variant="outline"
                aria-pressed={isFollowing(profile.user_id as string)}
                disabled={follow.isPending || unfollow.isPending}
                onClick={() =>
                  (isFollowing(profile.user_id as string) ? unfollow : follow).mutate(
                    profile.user_id as string,
                  )
                }
              >
                {isFollowing(profile.user_id as string)
                  ? t('profile.following', 'Following')
                  : t('profile.follow', 'Follow')}
              </Button>
              <UserRelationshipActions targetUserId={profile.user_id as string} />
              {tools && <div className="ms-auto flex items-center gap-2">{tools}</div>}
            </div>
            <p className="max-w-2xl text-13 text-muted-foreground">
              {t(
                'profile.contactNote',
                'Say hi opens a private message now. Add friend sends a request they can accept or ignore.',
              )}
            </p>
          </div>
        )}
        {!showContact && !isOwnProfile && !previewing && tools && (
          <div className="flex justify-end gap-2">{tools}</div>
        )}
      </div>
    </section>
  );
}
