import { useTranslation } from 'react-i18next';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { PersonCard } from '@/components/people/PersonCard';
import { useSharedInterests } from '@/hooks/useUserInterests';
import { useAuth } from '@/hooks/useAuth';
import { useProfile } from '@/hooks/useProfile';
import { useSimilarMembers } from '@/hooks/useSimilarMembers';
import { isShownInSimilar } from '@/lib/similarMembers';

/**
 * "Members with things in common" — ranked by the shared match engine, each
 * card carrying the named reasons from `similar_members`.
 *
 * `full` (on /meet) always renders: cards, or an empty state that says what
 * would fill it. `compact` (on the hub) renders only when there are people,
 * because the hub overview shows what needs you, not prompts.
 */
export function SimilarMembersRail({
  variant = 'full',
  limit,
}: {
  variant?: 'full' | 'compact';
  limit?: number;
}) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { profile } = useProfile();
  const max = limit ?? (variant === 'compact' ? 4 : 12);
  const { data = [], isLoading, isError } = useSimilarMembers({ limit: max });
  const { data: sharedById } = useSharedInterests(data.map((m) => m.userId));

  if (!user) return null;
  if (variant === 'compact' && (isLoading || isError || data.length === 0)) return null;

  const visible = isShownInSimilar(profile?.privacy_settings);
  const title = t('people.similar.title', 'Members with things in common');

  return (
    <section className="space-y-4" aria-labelledby={`similar-members-${variant}`}>
      <div className="flex items-baseline justify-between gap-4">
        <h2 id={`similar-members-${variant}`} className="text-title font-bold">
          {title}
        </h2>
        {variant === 'compact' ? (
          <LocalizedLink to="/meet" className="text-13 font-bold no-underline hover:underline">
            {t('meetConsolidation.discovery.seeAll', 'See all')}
          </LocalizedLink>
        ) : null}
      </div>

      {isLoading ? (
        <div
          role="status"
          aria-label={t('meetConsolidation.discovery.loading', 'Loading people')}
          className="flex gap-4 overflow-hidden"
        >
          {Array.from({ length: 3 }, (_, i) => (
            <PersonCard key={i} loading />
          ))}
        </div>
      ) : isError ? (
        <p className="text-sm text-muted-foreground">
          {t('people.similar.error', 'Could not load members right now.')}
        </p>
      ) : data.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {t('people.similar.empty', 'No members in common yet.')}{' '}
          <LocalizedLink to="/settings/profile">
            {t('people.similar.addInterests', 'Add your interests and languages')}
          </LocalizedLink>
        </p>
      ) : (
        <ul className="flex gap-4 overflow-x-auto pb-2">
          {data.map((m) => (
            <li key={m.userId} className="list-none">
              <PersonCard
                person={{
                  userId: m.userId,
                  displayName: m.displayName ?? m.username,
                  avatarUrl: m.avatarUrl,
                  reasons: m.reasons,
                  sharedInterests: sharedById?.get(m.userId) ?? null,
                }}
              />
            </li>
          ))}
        </ul>
      )}

      {variant === 'full' && profile && !visible ? (
        <p className="text-13 text-muted-foreground">
          {t(
            'people.similar.notShown',
            'Others cannot find you here while your profile is private.',
          )}{' '}
          <LocalizedLink to="/settings/privacy?field=show_in_similar">
            {t('people.similar.turnOn', 'Show me to members with things in common')}
          </LocalizedLink>
        </p>
      ) : null}
    </section>
  );
}
