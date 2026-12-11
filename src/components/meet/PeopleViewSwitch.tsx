import { useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { peopleContextHref, readPeopleContext } from '@/lib/peopleContext';
import { useAuth } from '@/hooks/useAuth';
import { cn } from '@/lib/utils';

export type PeopleView = 'everyone' | 'dating';

const VIEWS: { id: PeopleView; path: string; labelKey: string; fallback: string }[] = [
  {
    id: 'everyone',
    path: '/meet/members',
    labelKey: 'meetPeople.views.everyone',
    fallback: 'Everyone',
  },
  { id: 'dating', path: '/meet/dating', labelKey: 'meetPeople.views.dating', fallback: 'Dating' },
];

/**
 * The two views of the People page. They are two URLs with two separate
 * queries: the member directory is public, dating discovery is the strict
 * mutual 18+ list and never falls back to the directory
 * (docs/plans/2026-12-11-meet-people-dating-merge-design.md). So this is
 * navigation (links with aria-current), not tabs over shared data.
 *
 * Signed-out visitors cannot use Dating, so they see no switch at all.
 */
export function PeopleViewSwitch({ view }: { view: PeopleView }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { search } = useLocation();
  if (!user) return null;
  const context = readPeopleContext(new URLSearchParams(search));

  return (
    <nav aria-label={t('meetPeople.views.label', 'People view')} data-people-view-switch="">
      <ul className="m-0 inline-flex list-none gap-1 rounded-element bg-surface-container p-1">
        {VIEWS.map((v) => {
          const current = v.id === view;
          return (
            <li key={v.id}>
              <LocalizedLink
                to={peopleContextHref(v.path, context)}
                aria-current={current ? 'page' : undefined}
                className={cn(
                  'inline-flex min-h-9 items-center rounded-badge px-4 text-13 font-semibold no-underline transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  current
                    ? 'bg-background text-foreground'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {t(v.labelKey, v.fallback)}
              </LocalizedLink>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
