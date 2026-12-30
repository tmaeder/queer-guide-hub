import { packPhotoGrid } from '@/components/ui/photoGrid';
import { useTranslation } from 'react-i18next';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { TourCard } from '@/components/events/TourCard';
import { useTourList } from '@/hooks/useTours';
import { EMPTY_TOUR_FILTERS } from '@/lib/tours';

export function ToursRail() {
  const { t } = useTranslation();
  const { data } = useTourList({ ...EMPTY_TOUR_FILTERS, type: 'group_trip' }, 3);
  return (
    <div className="space-y-6">
      {!!data?.items.length && (
        <ul ref={packPhotoGrid} className="grid gap-6 md:grid-cols-3">
          {data.items.map((tour) => (
            <li key={tour.id}>
              <TourCard tour={tour} risks={data.destination_risks} />
            </li>
          ))}
        </ul>
      )}
      <LocalizedLink to="/events/tours" className="text-15 font-bold">
        {t('events.tour.all')}
      </LocalizedLink>
    </div>
  );
}
