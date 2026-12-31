import { packPhotoGrid } from '@/components/ui/photoGrid';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/hooks/useAuth';
import { defaultUserFilters, useUserDirectoryQuery } from '@/hooks/useUserDirectoryQuery';
import { useLocalizedLocations } from '@/hooks/useLocalizedLocations';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { PersonPhoto, PersonTile } from '@/components/people/PersonTile';

const SHOWN = 6;

/**
 * Members matching the query, for signed-in visitors only. Reuses the
 * /meet/members directory query, so profile_visibility (RLS) and the minimal
 * card for private members behave exactly as they do there.
 */
export function MemberMatches({ query }: { query: string }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const q = query.trim();
  const enabled = !!user && q.length >= 2;
  const { data } = useUserDirectoryQuery({
    filters: { ...defaultUserFilters, searchQuery: q },
    enabled,
  });
  const members = (data ?? []).filter((p) => p.user_id !== user?.id);
  const formatLocation = useLocalizedLocations(members.slice(0, SHOWN).map((p) => p.location));
  if (!enabled || members.length === 0) return null;

  return (
    <section aria-labelledby="search-members" className="mb-8">
      <div className="mb-4 flex items-baseline justify-between gap-4">
        <h2 id="search-members" className="text-headline font-display">
          {t('search.members', 'Members')}{' '}
          <span className="text-15 tabular-nums text-muted-foreground">{members.length}</span>
        </h2>
        <LocalizedLink
          to={`/search?q=${encodeURIComponent(q)}&scope=members`}
          className="text-15 font-bold underline underline-offset-4"
        >
          {t('search.seeAllMembers', 'See all members')}
        </LocalizedLink>
      </div>
      <ul ref={packPhotoGrid} className="grid grid-cols-3 gap-4 sm:grid-cols-6">
        {members.slice(0, SHOWN).map((p) => {
          const name = p.display_name || t('search.member', 'Member');
          return (
            <PersonTile
              key={p.user_id}
              layout="photo"
              name={name}
              href={`/user/${p.user_id}`}
              meta={formatLocation(p.location) || null}
              media={<PersonPhoto name={name} src={p.avatar_url} decorUserId={p.user_id} />}
            />
          );
        })}
      </ul>
    </section>
  );
}
