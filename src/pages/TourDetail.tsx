import { useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useTourDetail } from '@/hooks/useTours';
import { useTourPrice } from '@/hooks/useTourPrice';
import { useDetailMeta } from '@/hooks/useDetailMeta';
import { useBreadcrumbs } from '@/contexts/BreadcrumbContext';
import { SinglePage } from '@/components/transit/SinglePage';
import { PageContainer } from '@/components/layout/PageContainer';
import { TourPhoto } from '@/components/events/TourPhoto';
import { EventTourDetails } from '@/components/events/EventTourDetails';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { Button } from '@/components/ui/button';
import { ErrorState, EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/skeleton';
import { Compass } from '@/components/icons';
import { localizedField } from '@/lib/localizeContent';
import { tourSchedule, tourDestinationLabel, type TourDeparture } from '@/lib/tours';

function TourPage({ tour }: { tour: TourDeparture }) {
  const { t, i18n } = useTranslation();
  const { price } = useTourPrice(tour);
  const title = localizedField(tour.title, tour.title_i18n, i18n.language);
  const guide = tour.tour_type === 'travel_guide';
  const past =
    !!tour.starts_on && (tour.ends_on || tour.starts_on) < new Date().toISOString().slice(0, 10);
  const schedule =
    tourSchedule(tour, i18n.language || 'en') ??
    t(
      guide
        ? 'events.tour.guide'
        : tour.tour_type === 'day_tour' || tour.tour_type === 'private_trip'
          ? 'events.tour.onRequestSchedule'
          : 'events.tour.datesPending',
    );
  return (
    <SinglePage
      type="event"
      title={title}
      eyebrow={<LocalizedLink to="/events/tours">{t('events.tour.title')}</LocalizedLink>}
      lead={tour.source_name}
      status={
        past
          ? t('events.tour.completed')
          : !guide
            ? t(`events.tour.status.${tour.booking_status}`)
            : undefined
      }
      headerMedia={<TourPhoto tour={tour} />}
      summary={
        <div className="space-y-2">
          <p className="font-semibold">{schedule}</p>
          <p>
            {tour.destinations
              .map((value) => tourDestinationLabel(value, i18n.language || 'en', t))
              .join(' · ')}
          </p>
          {!past && !guide && (
            <p className="font-bold">
              {price ? t('events.tour.priceFrom', { price }) : t('events.tour.priceOnRequest')}
            </p>
          )}
        </div>
      }
      action={
        <Button asChild>
          <a href={tour.source_url} target="_blank" rel="noopener noreferrer">
            {t(
              guide
                ? 'events.tour.readGuide'
                : past
                  ? 'events.tour.source'
                  : 'events.tour.viewOperator',
            )}
          </a>
        </Button>
      }
      body={
        <section className="space-y-6">
          <h2 className="text-title font-bold">{t('events.tour.details')}</h2>
          <EventTourDetails tour={tour} bookingOpen={!past && !guide} />
          {tour.event_slug && (
            <Button asChild variant="outline">
              <LocalizedLink to={`/events/${tour.event_slug}`}>
                {t('events.tour.calendarEvent')}
              </LocalizedLink>
            </Button>
          )}
        </section>
      }
    />
  );
}

export default function TourDetail() {
  const { id } = useParams<{ id: string }>();
  const { t, i18n } = useTranslation();
  const query = useTourDetail(id);
  const tour = query.data;
  useBreadcrumbs(
    tour
      ? [
          { label: t('events.tour.title'), href: '/events/tours' },
          { label: localizedField(tour.title, tour.title_i18n, i18n.language) },
        ]
      : null,
  );
  useDetailMeta({
    status: query.isLoading ? 'loading' : tour ? 'ready' : 'notFound',
    title: tour
      ? localizedField(tour.title, tour.title_i18n, i18n.language)
      : t('events.tour.title'),
    description: tour
      ? localizedField(tour.description ?? tour.summary, tour.description_i18n, i18n.language)
      : undefined,
    canonicalPath: `/events/tours/${id}`,
    ogImage: tour?.image_url ?? undefined,
    notFoundTitle: t('events.tour.notFound'),
  });
  if (query.isLoading)
    return (
      <PageContainer>
        <Skeleton className="my-8 h-64" />
      </PageContainer>
    );
  if (query.isError)
    return (
      <PageContainer>
        <ErrorState onRetry={() => void query.refetch()} />
      </PageContainer>
    );
  if (!tour)
    return (
      <PageContainer>
        <EmptyState
          icon={Compass}
          title={t('events.tour.notFound')}
          description={t('events.tour.notFoundDescription')}
        >
          <Button asChild>
            <LocalizedLink to="/events/tours">{t('events.tour.all')}</LocalizedLink>
          </Button>
        </EmptyState>
      </PageContainer>
    );
  return <TourPage tour={tour} />;
}
