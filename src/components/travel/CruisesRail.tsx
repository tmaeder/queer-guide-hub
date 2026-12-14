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
        <ul className="grid grid-cols-12 gap-6">
          {items.map((c) => (
            <li key={c.event_id} className="col-span-12 md:col-span-6 lg:col-span-4">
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
