import { useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { MapPin } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { useAuth } from '@/hooks/useAuth';
import { peopleContextHref, readPeopleContext } from '@/lib/peopleContext';

/** The People page's actions, the same with Dating on or off: Live map, Connections. */
export function PeopleHeaderActions() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { search } = useLocation();
  const context = readPeopleContext(new URLSearchParams(search));
  return (
    <>
      <Button asChild variant="outline" size="sm">
        <LocalizedLink to={peopleContextHref('/meet/nearby', context)}>
          <MapPin size={16} aria-hidden />
          {t('meetCompany.map', 'Live map')}
        </LocalizedLink>
      </Button>
      {user && (
        <LocalizedLink to="/hub/friends" className="px-4 text-sm underline underline-offset-4">
          {t('meetConsolidation.nav.connections', 'Connections')}
        </LocalizedLink>
      )}
    </>
  );
}
