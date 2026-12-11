import React from 'react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Avatar, AvatarImage, AvatarFallback } from '@/components/ui/avatar';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  MapPin,
  Users,
  X,
  Check,
  Briefcase,
  GraduationCap,
  Heart,
  ExternalLink,
  UserRound,
} from '@/components/icons';
import { StartConversationButton } from '@/components/messaging/StartConversationButton';
import { USER_MODE_LABELS } from '@/lib/userMode';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import type { Profile, UserFilters } from '@/hooks/useUserDirectoryQuery';
import { useDatingMarks } from '@/hooks/useIntimateProfile';
import { AvatarDecor } from '@/components/profile/AvatarDecor';
import { PersonTile } from '@/components/people/PersonTile';

/** A small sentence-case tag: Dating profile, Business, what they are here for. */
const TAG =
  'inline-flex min-h-6 items-center gap-1 rounded-badge px-2 py-0.5 text-xs font-semibold text-foreground';

/** Only http(s) links, shown by host ("example.com"), never as a bare "Website". */
function websiteLink(raw: string | null | undefined) {
  if (!raw) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    return { href: url.href, label: url.hostname.replace(/^www\./, '') };
  } catch {
    return null;
  }
}

interface UserDirectoryGridProps {
  profiles: Profile[] | undefined;
  filters: UserFilters;
  setFilters: React.Dispatch<React.SetStateAction<UserFilters>>;
  activeFiltersCount: number;
  isAuthed: boolean;
  clearAllFilters: () => void;
}

export const UserDirectoryGrid = ({
  profiles,
  filters,
  setFilters,
  activeFiltersCount,
  isAuthed,
  clearAllFilters,
}: UserDirectoryGridProps) => {
  const hasProfiles = !!profiles && profiles.length > 0;
  const { data: datingIds } = useDatingMarks(
    isAuthed ? (profiles ?? []).map((p) => p.user_id) : [],
  );

  return (
    <div className="flex flex-col gap-6">
      {hasProfiles && (
        <div className="flex items-center justify-between p-4 bg-muted rounded-element">
          <div className="flex items-center gap-2">
            <Users size={18} />
            <span className="font-medium">
              {profiles.length} {profiles.length === 1 ? 'member' : 'members'}
            </span>
            {activeFiltersCount > 0 && (
              <Badge variant="outline" className="text-xs">
                Filtered
              </Badge>
            )}
          </div>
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
              <SelectItem value="match">Best match</SelectItem>
              <SelectItem value="newest">Newest members</SelectItem>
              <SelectItem value="oldest">Oldest members</SelectItem>
              <SelectItem value="alphabetical">Alphabetical</SelectItem>
            </SelectContent>
          </Select>
        </div>
      )}

      {hasProfiles && (
        <ul className="m-0 grid list-none grid-cols-1 gap-4 p-0 md:grid-cols-2 xl:grid-cols-3">
          {profiles.map((profile) => {
            const joined = profile.created_at ? new Date(profile.created_at) : null;
            const joinedLabel =
              joined && !Number.isNaN(joined.getTime())
                ? `Joined ${joined.toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}`
                : null;
            const mode = typeof profile.user_mode === 'string' ? profile.user_mode : null;
            const modeLabel = mode ? (USER_MODE_LABELS[mode] ?? null) : null;
            const dating = !!datingIds?.has(profile.user_id);
            const website = websiteLink(profile.website);

            const name = profile.display_name || 'Anonymous member';
            // Short line under the name: how to address them, then age. Kept
            // short so it does not truncate on a phone.
            const meta = isAuthed
              ? [profile.pronouns, profile.age_range].filter(Boolean).join(' · ')
              : '';
            const facts = isAuthed
              ? ([
                  profile.location && { icon: MapPin, label: profile.location },
                  profile.occupation && { icon: Briefcase, label: profile.occupation },
                  profile.education && { icon: GraduationCap, label: profile.education },
                  profile.gender_identity && { icon: UserRound, label: profile.gender_identity },
                ].filter(Boolean) as { icon: typeof MapPin; label: string }[])
              : [];
            const hasTags = dating || profile.is_business || !!modeLabel;

            return (
              <PersonTile
                key={profile.user_id}
                layout="row"
                name={name}
                href={`/user/${profile.user_id}`}
                meta={meta || null}
                media={
                  <>
                    <AvatarDecor userId={profile.user_id} size={56}>
                      <Avatar className="h-14 w-14">
                        <AvatarImage src={profile.avatar_url || undefined} alt="" />
                        <AvatarFallback className="bg-surface-container text-lg font-semibold text-muted-foreground">
                          {name.charAt(0).toUpperCase()}
                        </AvatarFallback>
                      </Avatar>
                    </AvatarDecor>
                    {profile.verified_identity && (
                      <span
                        aria-label="Verified"
                        title="Verified"
                        className="absolute -bottom-0.5 -right-0.5 inline-flex h-5 w-5 items-center justify-center rounded-full border-2 border-card bg-foreground text-background"
                      >
                        <Check size={10} />
                      </span>
                    )}
                  </>
                }
                corner={
                  isAuthed ? (
                    <StartConversationButton
                      userId={profile.user_id}
                      userName={name}
                      variant="soft"
                      iconOnly
                    />
                  ) : undefined
                }
              >
                {isAuthed && profile.bio && (
                  <p className="m-0 line-clamp-2 text-sm leading-relaxed text-muted-foreground">
                    {profile.bio}
                  </p>
                )}

                {facts.length > 0 && (
                  <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-13 text-muted-foreground">
                    {facts.map(({ icon: Icon, label }) => (
                      <li
                        key={label}
                        className="inline-flex min-w-0 max-w-full items-center gap-1.5"
                      >
                        <Icon size={14} className="shrink-0" aria-hidden />
                        <span className="truncate">{label}</span>
                      </li>
                    ))}
                  </ul>
                )}

                {hasTags && (
                  <div className="flex flex-wrap items-center gap-2">
                    {dating && (
                      // The one tag that is a link. `rounded-badge` gives it the
                      // 24px inline-tag target (index.css) instead of the 44px
                      // control floor, so it sits level with the other tags.
                      <LocalizedLink
                        to={`/user/${profile.user_id}/dating`}
                        className={cn(
                          TAG,
                          'relative z-10 bg-foreground text-background no-underline hover:bg-foreground/90',
                        )}
                      >
                        <Heart size={12} aria-hidden />
                        Dating profile
                      </LocalizedLink>
                    )}
                    {profile.is_business && (
                      <span className={cn(TAG, 'bg-surface-container')}>
                        <Briefcase size={12} aria-hidden />
                        Business
                      </span>
                    )}
                    {modeLabel && (
                      <span className={cn(TAG, 'bg-surface-container')}>{modeLabel}</span>
                    )}
                  </div>
                )}

                {(joinedLabel || website) && (
                  <div className="mt-auto flex items-center justify-between gap-4 pt-2 text-xs text-muted-foreground">
                    <span>{joinedLabel}</span>
                    {website && (
                      <a
                        href={website.href}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="relative z-10 inline-flex min-w-0 items-center gap-1 rounded-badge font-medium text-foreground no-underline hover:underline"
                      >
                        <span className="truncate">{website.label}</span>
                        <ExternalLink size={12} className="shrink-0" aria-hidden />
                        <span className="sr-only">(opens in a new tab)</span>
                      </a>
                    )}
                  </div>
                )}
              </PersonTile>
            );
          })}
        </ul>
      )}

      {profiles && profiles.length === 0 && (
        <section role="status" className="flex flex-col items-start gap-4 py-8">
          <div className="flex flex-col gap-2">
            <h2 className="text-xl font-semibold text-foreground">No members found</h2>
            <p className="text-muted-foreground max-w-reading">
              {filters.searchQuery || activeFiltersCount > 0
                ? 'Try adjusting your search terms or filters.'
                : 'No public profiles yet. Sign in and complete your profile to be the first.'}
            </p>
          </div>
          {(filters.searchQuery || activeFiltersCount > 0) && (
            <Button variant="soft" onClick={clearAllFilters} className="gap-2">
              <X size={16} />
              Clear all filters
            </Button>
          )}
        </section>
      )}
    </div>
  );
};
