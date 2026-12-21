import { useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Heart } from '@/components/icons';
import { FilterTrigger } from '@/components/people/FilterMenu';
import { useAuth } from '@/hooks/useAuth';
import { useLocalizedNavigate } from '@/hooks/useLocalizedNavigate';
import { peopleContextHref, readPeopleContext } from '@/lib/peopleContext';

/**
 * Dating as a filter on the People list (docs/plans/2026-12-11-meet-people-dating-merge-design.md).
 *
 * It looks like the other filters and sits first in the row, but it switches
 * the LIST, not a column: on, the page shows the strict mutual dating list
 * (18+, both people meet each other's requirements, noindex); off, the public
 * member directory. The two are separate queries at separate URLs
 * (/meet/dating, /meet/members) and dating never falls back to the directory.
 * Explicit city/trip context travels with it; filters do not, because the two
 * lists have different vocabularies.
 *
 * Signed-out visitors cannot use dating, so they never see it.
 */
export function DatingToggle({
  on,
  onToggle,
}: {
  on: boolean;
  /** Switch in place (e.g. /search ?dating=1) instead of navigating to /meet. */
  onToggle?: () => void;
}) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { search } = useLocation();
  const navigate = useLocalizedNavigate();
  if (!user) return null;
  const context = readPeopleContext(new URLSearchParams(search));
  const label = t('meetPeople.datingFilter', 'Dating');
  return (
    <FilterTrigger
      label={label}
      icon={Heart}
      count={on ? 1 : 0}
      summary={label}
      chevron={false}
      aria-pressed={on}
      onClick={() =>
        onToggle
          ? onToggle()
          : navigate(peopleContextHref(on ? '/meet/members' : '/meet/dating', context))
      }
    />
  );
}
