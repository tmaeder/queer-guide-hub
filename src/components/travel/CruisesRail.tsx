import { packPhotoGrid } from '@/components/ui/photoGrid';
import { useTranslation } from 'react-i18next';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { CruiseCard } from '@/components/events/CruiseCard';
import { useCruiseList } from '@/hooks/useCruises';
import { EMPTY_CRUISE_FILTERS } from '@/lib/cruise';

/**
 * The next few queer sailings on /travel. Operators sell cruises next to
 * resorts, and people plan them like trips, so they are reachable from travel
 * as well as from events. The link to the full list is always shown.
 */
export function CruisesRail() {
  const { t } = useTranslation();
  const { data } = useCruiseList(EMPTY_CRUISE_FILTERS, 3);
  const items = (data?.items ?? []).slice(0, 3);

  return (
    <div className="flex flex-col gap-6">
      {items.length > 0 && (
        <ul ref={packPhotoGrid} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {items.map((c) => (
            <li key={c.event_id}>
              <CruiseCard cruise={c} />
            </li>
          ))}
        </ul>
      )}
      <LocalizedLink to="/events/cruises" className="text-15 font-bold">
        {t('pages.travel.cruises.all', 'All queer cruises')}
      </LocalizedLink>
    </div>
  );
}
