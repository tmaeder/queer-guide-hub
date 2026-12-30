import { packPhotoGrid } from '@/components/ui/photoGrid';
import { useTranslation } from 'react-i18next';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { TourCard } from '@/components/events/TourCard';
import { useTourList } from '@/hooks/useTours';
import { EMPTY_TOUR_FILTERS } from '@/lib/tours';

/** The next three retreats on /travel, linking to /events/retreats. */
export function RetreatsRail() {
  const { t } = useTranslation();
  const { data } = useTourList(EMPTY_TOUR_FILTERS, 3, 'retreats');
  return (
    <div className="space-y-6">
      {!!data?.items.length && (
        <ul ref={packPhotoGrid} className="grid gap-6 md:grid-cols-3">
          {data.items.map((retreat) => (
            <li key={retreat.id}>
              <TourCard tour={retreat} risks={data.destination_risks} />
            </li>
          ))}
        </ul>
      )}
      <LocalizedLink to="/events/retreats" className="text-15 font-bold">
        {t('events.retreat.all')}
      </LocalizedLink>
    </div>
  );
}
