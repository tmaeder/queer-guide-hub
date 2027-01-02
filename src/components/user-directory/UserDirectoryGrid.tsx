import { packPhotoGrid } from '@/components/ui/photoGrid';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { MapPin, X, Check, Briefcase, Heart } from '@/components/icons';
import { StartConversationButton } from '@/components/messaging/StartConversationButton';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import type { Profile, UserFilters } from '@/hooks/useUserDirectoryQuery';
import { useLocalizedLocations } from '@/hooks/useLocalizedLocations';
import { useDatingMarks } from '@/hooks/useIntimateProfile';
import { PersonPhoto, PersonTile } from '@/components/people/PersonTile';

/** A small sentence-case tag on the tile: Dating (a link), Business. */
const TAG =
  'inline-flex min-h-6 items-center gap-1 rounded-badge px-1.5 text-2xs font-semibold text-foreground';

/** One muted icon line under the name: place, occupation. */
const DetailLine = ({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof MapPin;
  label: string;
  value: string;
}) => (
  <span className="flex min-w-0 items-center gap-1 text-xs leading-4 text-muted-foreground">
    <Icon size={12} className="shrink-0" aria-hidden />
    <span className="sr-only">{label}: </span>
    <span className="truncate" title={value}>
      {value}
    </span>
  </span>
);

interface UserDirectoryGridProps {
  profiles: Profile[] | undefined;
  filters: UserFilters;
  setFilters: React.Dispatch<React.SetStateAction<UserFilters>>;
  activeFiltersCount: number;
  isAuthed: boolean;
  clearAllFilters: () => void;
  /** Signed-out empty state: where the Sign in button goes. */
  onSignIn?: () => void;
}

export const UserDirectoryGrid = ({
  profiles,
  filters,
  setFilters,
  activeFiltersCount,
  isAuthed,
  clearAllFilters,
  onSignIn,
}: UserDirectoryGridProps) => {
  const { t } = useTranslation();
  const hasProfiles = !!profiles && profiles.length > 0;
  const { data: datingIds } = useDatingMarks(
    isAuthed ? (profiles ?? []).map((p) => p.user_id) : [],
  );

  const formatLocation = useLocalizedLocations(
    isAuthed ? (profiles ?? []).map((p) => p.location) : [],
  );

  return (
    <div className="flex flex-col gap-6">
      {hasProfiles && (
        // Same results bar as the Dating list: the count, then its controls.
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <p className="m-0 text-sm" aria-live="polite">
            <span className="font-semibold">
              {t('memberList.count', 'People: {{n}}', { n: profiles.length })}
            </span>
            {activeFiltersCount > 0 && (
              <span className="text-muted-foreground">
                {' '}
                · {t('memberList.filtered', 'filtered')}
              </span>
            )}
          </p>
          <Select
            value={filters.sortBy}
            onValueChange={(value) =>
              setFilters((prev) => ({
                ...prev,
                sortBy: value as 'newest' | 'oldest' | 'alphabetical' | 'match',
              }))
            }
          >
            {/* Chromeless sort control. `text-foreground` is not redundant
                here: stripping the primitive's fill without restating the type
                colour is exactly the coupling that once shipped near-white
                text on a light surface at 1.09:1 — see
                inputPlateOverride.test.ts, which now covers SelectTrigger. */}
            <SelectTrigger className="w-auto border-0 bg-transparent text-foreground shadow-none focus:ring-0">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="match">
                {t('pages.travel.packages.bestMatch', 'Best match')}
              </SelectItem>
              <SelectItem value="newest">
                {t('memberList.sort.newest', 'Newest members')}
              </SelectItem>
              <SelectItem value="oldest">
                {t('memberList.sort.oldest', 'Oldest members')}
              </SelectItem>
              <SelectItem value="alphabetical">
                {t('trips.toolbar.sort.alphabetical', 'Alphabetical')}
              </SelectItem>
            </SelectContent>
          </Select>
        </div>
      )}

      {hasProfiles && (
        // The same tile and grid as the Dating list, so turning the Dating
        // filter on or off keeps the page's shape. The tile shows name, gender,
        // pronouns, age, place and occupation; the rest is on the profile.
        <ul
          ref={packPhotoGrid}
          className="m-0 grid list-none grid-cols-3 gap-2 p-0 sm:grid-cols-4 lg:grid-cols-6"
        >
          {profiles.map((profile) => {
            const dating = !!datingIds?.has(profile.user_id);
            const name = profile.display_name || t('memberList.anonymous', 'Anonymous member');
            const meta = isAuthed
              ? [
                  profile.gender_identity,
                  profile.pronouns,
                  typeof profile.age === 'number'
                    ? t('profile.age', '{{age}} years', { age: profile.age })
                    : null,
                ]
                  .filter(Boolean)
                  .join(' · ')
              : '';

            return (
              <PersonTile
                key={profile.user_id}
                layout="photo"
                name={name}
                href={`/user/${profile.user_id}`}
                meta={meta || null}
                media={
                  <PersonPhoto
                    name={name}
                    src={profile.avatar_url}
                    decorUserId={profile.user_id}
                    mark={
                      profile.verified_identity ? (
                        <span
                          role="img"
                          aria-label={t('profile.verified', 'Verified')}
                          title={t('profile.verified', 'Verified')}
                          className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-foreground text-background shadow-soft"
                        >
                          <Check size={10} aria-hidden />
                        </span>
                      ) : undefined
                    }
                  />
                }
                corner={
                  isAuthed ? (
                    <StartConversationButton
                      userId={profile.user_id}
                      userName={name}
                      iconOnly
                      disc
                    />
                  ) : undefined
                }
              >
                {isAuthed && profile.location && (
                  <DetailLine
                    icon={MapPin}
                    label={t('profile.location', 'Location')}
                    value={formatLocation(profile.location)}
                  />
                )}
                {isAuthed && profile.occupation && (
                  <DetailLine
                    icon={Briefcase}
                    label={t('settings.basicInfo.occupation', 'Occupation')}
                    value={profile.occupation}
                  />
                )}
                {(dating || profile.is_business) && (
                  <div className="flex flex-wrap items-center gap-1">
                    {dating && (
                      // The one tag that is a link. `rounded-badge` gives it the
                      // 24px inline-tag target (index.css) instead of the 44px
                      // control floor, so it sits level with the other tag.
                      <LocalizedLink
                        to={`/user/${profile.user_id}/dating`}
                        className={cn(
                          TAG,
                          'relative z-10 bg-foreground text-background no-underline hover:bg-foreground/90',
                        )}
                      >
                        <Heart size={10} aria-hidden />
                        {t('profile.tabs.dating', 'Dating')}
                      </LocalizedLink>
                    )}
                    {profile.is_business && (
                      <span className={cn(TAG, 'bg-surface-container')}>
                        <Briefcase size={10} aria-hidden />
                        {t('venues.detail.business', 'Business')}
                      </span>
                    )}
                  </div>
                )}
              </PersonTile>
            );
          })}
        </ul>
      )}

      {profiles && profiles.length === 0 && !isAuthed && !filters.searchQuery && (
        // Member profiles are readable by signed-in members only (RLS on
        // profiles: anon sees profile_visibility = 'public', and members choose
        // "community"). So an empty list here means "sign in to see them", not
        // "there are no members" — the old copy said the second.
        <section role="status" className="flex flex-col items-start gap-4 py-8">
          <div className="flex flex-col gap-2">
            <h2 className="text-xl font-semibold text-foreground">
              {t('pages.members.signedOutEmptyTitle', 'Sign in to see members')}
            </h2>
            <p className="max-w-reading text-muted-foreground">
              {t(
                'pages.members.signedOutEmptyBody',
                'Member profiles are visible once you sign in.',
              )}
            </p>
          </div>
          {onSignIn && <Button onClick={onSignIn}>{t('auth.signIn', 'Sign in')}</Button>}
        </section>
      )}

      {profiles && profiles.length === 0 && (isAuthed || !!filters.searchQuery) && (
        <section role="status" className="flex flex-col items-start gap-4 py-8">
          <div className="flex flex-col gap-2">
            <h2 className="text-xl font-semibold text-foreground">
              {t('memberList.none', 'No members found')}
            </h2>
            <p className="text-muted-foreground max-w-reading">
              {filters.searchQuery || activeFiltersCount > 0
                ? t('memberList.tryOther', 'Try adjusting your search terms or filters.')
                : t('memberList.noneYet', 'No member profiles to show yet.')}
            </p>
          </div>
          {(filters.searchQuery || activeFiltersCount > 0) && (
            <Button variant="soft" onClick={clearAllFilters} className="gap-2">
              <X size={16} />
              {t('pages.news.clearAllFilters', 'Clear all filters')}
            </Button>
          )}
        </section>
      )}
    </div>
  );
};
