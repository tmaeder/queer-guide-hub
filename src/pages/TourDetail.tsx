import { useLocation, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useTourDetail } from '@/hooks/useTours';
import { useTourPrice } from '@/hooks/useTourPrice';
import { useDetailMeta } from '@/hooks/useDetailMeta';
import { useBreadcrumbs } from '@/contexts/BreadcrumbContext';
import { PageContainer } from '@/components/layout/PageContainer';
import { TourPhoto } from '@/components/events/TourPhoto';
import { EventTourDetails } from '@/components/events/EventTourDetails';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { Button } from '@/components/ui/button';
import { ErrorState, EmptyState } from '@/components/ui/EmptyState';
import { Skeleton } from '@/components/ui/skeleton';
import { Compass, ArrowLeft, ArrowUpRight, Calendar, MapPin, Clock } from '@/components/icons';
import { localizedField } from '@/lib/localizeContent';
import {
  tourSchedule,
  tourDestinationLabel,
  tourSection,
  tourSectionPath,
  type TourDeparture,
  type TourSection,
} from '@/lib/tours';

/** Catalogue title and "all" label for the section a departure belongs to. */
function useSectionCopy(section: TourSection) {
  const { t } = useTranslation();
  return section === 'retreats'
    ? { title: t('events.retreat.title'), all: t('events.retreat.all') }
    : { title: t('events.tour.title'), all: t('events.tour.all') };
}

function TourPage({ tour }: { tour: TourDeparture }) {
  const { t, i18n } = useTranslation();
  const { price } = useTourPrice(tour);
  const section = tourSection(tour);
  const copy = useSectionCopy(section);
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
    <PageContainer className="pb-16">
      <LocalizedLink
        to={tourSectionPath(section)}
        className="mb-8 inline-flex min-h-11 items-center gap-2 text-sm font-semibold no-underline hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden />
        {copy.all}
      </LocalizedLink>
      <header className="grid items-center gap-8 lg:grid-cols-2 lg:gap-12">
        <div className="overflow-hidden rounded-container bg-card pb-4">
          <TourPhoto tour={tour} />
        </div>
        <div className="space-y-6">
          <div className="flex flex-wrap items-center gap-2 text-13 font-semibold">
            <span className="rounded-element bg-card px-4 py-2">
              {t(`events.tour.type.${tour.tour_type}`)}
            </span>
            <span className="text-muted-foreground">{tour.source_name}</span>
          </div>
          <h1 className="font-display text-4xl leading-tight tracking-tight text-balance md:text-6xl">
            {title}
          </h1>
          <dl className="space-y-4 border-t border-border-hairline pt-6">
            <div className="flex items-start gap-4">
              <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
              <div>
                <dt className="text-13 text-muted-foreground">{t('events.tour.destinations')}</dt>
                <dd className="mt-1 font-semibold">
                  {tour.destinations
                    .map((value) => tourDestinationLabel(value, i18n.language || 'en', t))
                    .join(' · ')}
                </dd>
              </div>
            </div>
            <div className="flex items-start gap-4">
              <Calendar className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
              <div>
                <dt className="text-13 text-muted-foreground">{t('events.tour.packageDates')}</dt>
                <dd className="mt-1 font-semibold">{schedule}</dd>
              </div>
            </div>
            {!!tour.duration_days && (
              <div className="flex items-start gap-4">
                <Clock className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
                <div>
                  <dt className="text-13 text-muted-foreground">{t('events.tour.length')}</dt>
                  <dd className="mt-1 font-semibold">
                    {t('events.tour.days', { count: tour.duration_days })}
                  </dd>
                </div>
              </div>
            )}
          </dl>
        </div>
      </header>
      <div className="mt-10 grid items-start gap-8 lg:grid-cols-[minmax(0,1fr)_22rem] lg:gap-12">
        <aside
          className="space-y-6 rounded-container bg-card p-6 lg:col-start-2 lg:row-start-1 lg:sticky lg:top-[calc(var(--header-pinned-bottom)+1rem)]"
          aria-label={t('events.tour.booking')}
        >
          <div className="space-y-2">
            <p className="text-13 font-semibold text-muted-foreground">{tour.source_name}</p>
            <p className="text-2xl font-bold tracking-tight">
              {past
                ? t('events.tour.completed')
                : guide
                  ? t('events.tour.readGuide')
                  : price
                    ? t('events.tour.priceFrom', { price })
                    : t('events.tour.priceOnRequest')}
            </p>
            {!past && !guide && (
              <p className="text-sm text-muted-foreground">
                {t(`events.tour.status.${tour.booking_status}`)}
              </p>
            )}
          </div>
          <Button asChild className="w-full">
            <a href={tour.source_url} target="_blank" rel="noopener noreferrer">
              {t(
                guide
                  ? 'events.tour.readGuide'
                  : past
                    ? 'events.tour.source'
                    : 'events.tour.viewOperator',
              )}
              <ArrowUpRight className="h-4 w-4" aria-hidden />
            </a>
          </Button>
          <p className="text-13 leading-relaxed text-muted-foreground">
            {t('events.tour.checkOperator')}
          </p>
        </aside>
        <section className="min-w-0 space-y-6 lg:col-start-1 lg:row-start-1">
          <h2 className="font-display text-3xl tracking-tight">{t('events.tour.details')}</h2>
          <EventTourDetails tour={tour} bookingOpen={!past && !guide} presentation="editorial" />
          {tour.event_slug && (
            <Button asChild variant="outline">
              <LocalizedLink to={`/events/${tour.event_slug}`}>
                {t('events.tour.calendarEvent')}
              </LocalizedLink>
            </Button>
          )}
        </section>
      </div>
    </PageContainer>
  );
}

export default function TourDetail() {
  const { id } = useParams<{ id: string }>();
  const { t, i18n } = useTranslation();
  const { pathname } = useLocation();
  const query = useTourDetail(id);
  const tour = query.data;
  // Before the row loads (and when it is missing) the URL says which section
  // the visitor came from; once loaded, the departure's own type decides.
  const section: TourSection = tour
    ? tourSection(tour)
    : pathname.includes('/events/retreats/')
      ? 'retreats'
      : 'tours';
  const copy = useSectionCopy(section);
  const base = tourSectionPath(section);
  useBreadcrumbs(
    tour
      ? [
          { label: copy.title, href: base },
          { label: localizedField(tour.title, tour.title_i18n, i18n.language) },
        ]
      : null,
  );
  useDetailMeta({
    status: query.isLoading ? 'loading' : tour ? 'ready' : 'notFound',
    title: tour ? localizedField(tour.title, tour.title_i18n, i18n.language) : copy.title,
    description: tour
      ? localizedField(tour.description ?? tour.summary, tour.description_i18n, i18n.language)
      : undefined,
    canonicalPath: `${base}/${id}`,
    ogImage: tour?.image_url ?? undefined,
    notFoundTitle: t('events.tour.notFound'),
  });
  if (query.isLoading)
    return (
      <PageContainer>
        <div className="grid gap-8 lg:grid-cols-2" aria-busy="true">
          <Skeleton className="aspect-video rounded-container" />
          <div className="space-y-6">
            <Skeleton className="h-8 w-1/3" />
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-8 w-2/3" />
          </div>
        </div>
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
            <LocalizedLink to={base}>{copy.all}</LocalizedLink>
          </Button>
        </EmptyState>
      </PageContainer>
    );
  return <TourPage tour={tour} />;
}
