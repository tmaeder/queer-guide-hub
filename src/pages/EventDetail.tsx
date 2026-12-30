import { useCulturalContext } from '@/hooks/useCulturalGraph';
import { CulturalContextRail } from '@/components/cultural/CulturalContextRail';
import { TravelMeetLink } from '@/components/travel-meet/TravelMeetLink';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { useParams } from 'react-router';
import { useTrackView } from '@/hooks/useTrackView';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft } from '@/components/icons';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Image } from '@/components/ui/Image';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { ErrorBoundary } from '@/components/error/ErrorBoundary';
import { Skeleton } from '@/components/ui/skeleton';
import { GatedDetailFallback } from '@/components/safety/GatedDetailFallback';
import { EventMoreEvents } from '@/components/events/EventMoreEvents';
import { useBreadcrumbs } from '@/contexts/BreadcrumbContext';
import { useAuth } from '@/hooks/useAuth';
import { useTrackEvent } from '@/hooks/useTrackEvent';
import { useEntityTripStatus } from '@/hooks/useEntityTripStatus';
import { useLocalizedNavigate } from '@/hooks/useLocalizedNavigate';
import { useSlugRedirect } from '@/hooks/useSlugRedirect';
import { useDetailMeta } from '@/hooks/useDetailMeta';
import { descriptionSummary } from '@/lib/descriptionText';
import { isAgendaqIndexedSchedule } from '@/lib/agendaqSchedule';
import { hasProgrammeTimeSummary } from '@/lib/programmeTimeSummary';
import {
  eventBoundMachineDate,
  eventBoundSourcePrecision,
  eventMeetDates,
  isDateProjected,
} from '@/lib/event-time';
import { socialSameAs } from '@/lib/social/registry';
import { toast } from '@/hooks/use-toast';
import { eventDateAvailable, eventState, eventStatusLd } from '@/lib/eventStatus';
import { upsertEventAttendance } from '@/hooks/usePageFetchers';
import { resolveEntityImage } from '@/lib/images/resolveEntityImage';
import {
  type EventWithRelations,
  EventMasthead,
  eventStatusLabel,
  EventForYou,
  EventDecisionCard,
  EventAbout,
  hasEventAboutContent,
  hasEventWhereContent,
  EventWhoIsGoing,
  hasWhoIsGoingContent,
  isEventPast,
  EventDecisionSummary,
  EventWhere,
  fetchEvent,
  exportEventToCalendar,
  resolveEventCountry,
} from './EventDetail.parts';
import { PageContainer } from '@/components/layout/PageContainer';
import { SinglePage } from '@/components/transit/SinglePage';
import { ErrorState } from '@/components/ui/EmptyState';
import { ProgrammeCoverage } from '@/components/events/ProgrammeCoverage';
import { EventProgramme } from '@/components/events/EventProgramme';
import { useEventProgramme } from '@/hooks/useEventProgramme';
import { useTourDeparture } from '@/hooks/useTours';
import { EventTourDetails, EventTourPrice } from '@/components/events/EventTourDetails';
import { tourSchedule, tourDestinationLabel, type TourImageMetadata } from '@/lib/tours';
import { TourPhotoCredit } from '@/components/events/TourPhoto';
import { useCruiseSailing } from '@/hooks/useCruises';
import { CruiseOtherDepartures } from '@/components/events/CruiseOtherDepartures';
import { EventCruiseItinerary } from '@/components/events/EventCruiseItinerary';
import { programmeLd } from '@/lib/eventProgrammeLd';
import { ProvenanceLine } from '@/components/transit/ProvenanceLine';
import { SingleSectionList, SingleRouteRail } from '@/components/transit/SingleSections';
import { OnBluesky } from '@/components/social/OnBluesky';
import {
  singleSections,
  useSingleActiveSection,
  type SingleSectionDef,
} from '@/components/transit/singleSectionModel';
import { EntityTagGroups } from '@/components/tags/EntityTagGroups';
import SafetyAlertBanner from '@/components/country/SafetyAlertBanner';
import { EventObservanceChip } from '@/components/events/EventObservanceChip';
import { localizedField, type I18nMap } from '@/lib/localizeContent';
import { buildCfImageUrl } from '@/utils/cloudflareOptimizations';

export default function EventDetail() {
  const { slug } = useParams<{ slug: string }>();
  const { t, i18n } = useTranslation();
  const navigate = useLocalizedNavigate();
  const { user } = useAuth();
  const [userAttendance, setUserAttendance] = useState<string | null>(null);
  const [showEventTz, setShowEventTz] = useState(true);
  const venueRef = useRef<HTMLDivElement>(null);

  const { track } = useTrackEvent();

  const {
    data: event,
    isLoading,
    error,
    refetch,
  } = useQuery<EventWithRelations | null>({
    queryKey: ['event-detail', slug, user?.id ?? null],
    enabled: Boolean(slug),
    staleTime: 60_000,
    queryFn: () => fetchEvent(slug!, user?.id),
  });

  // Merged-duplicate slug redirect: a dropped event's old slug points via
  // event_slug_redirects to its canonical survivor. Client-side fallback for
  // in-app navigation (the edge middleware handles the SEO-correct 301).
  const redirectEventSlug = useSlugRedirect(
    { redirectTable: 'event_slug_redirects', redirectIdColumn: 'event_id', entityTable: 'events' },
    !isLoading && !event ? (slug ?? null) : null,
  );
  useEffect(() => {
    if (redirectEventSlug) navigate(`/events/${redirectEventSlug}`, { replace: true });
  }, [redirectEventSlug, navigate]);

  const { data: tripStatus } = useEntityTripStatus('event', event?.id);
  const { data: culturalContext = [] } = useCulturalContext('event', event?.id);
  useTrackView({
    type: 'event',
    slug: event?.slug,
    title: event?.title,
    city: event?.cities?.name ?? event?.city,
    country: event?.countries?.name ?? event?.country,
  });

  const cityForMeta = event?.cities?.name ?? event?.city ?? null;

  // The programme is loaded for BOTH shapes: on an umbrella it is the day-part
  // list, on a child it is the siblings, because `event_programme` resolves either
  // id to the same root. Only the section's heading differs.
  //
  // It sits ABOVE useDetailMeta because the JSON-LD needs it — the subEvent /
  // superEvent relation is built from exactly this data, so declaring it costs no
  // extra query.
  const {
    data: programme,
    isLoading: programmeLoading,
    isError: programmeError,
    refetch: retryProgramme,
  } = useEventProgramme(event?.id, !!event);
  // Only `cruise` events can carry a sailing, so no other event page pays for
  // the request. A cruise event with no cruise_sailings row (boat parties, and
  // the mislabelled rows the type still holds) renders no itinerary section.
  const { data: cruiseSailing } = useCruiseSailing(event?.id, event?.event_type === 'cruise');
  const { data: tourDeparture } = useTourDeparture(event?.id);
  const eventOgImage =
    (event ? resolveEntityImage('event', event).url : undefined) || tourDeparture?.image_url;
  const cruisePhoto = (event?.field_provenance as { cruise_photo?: TourImageMetadata } | null)
    ?.cruise_photo;
  const coverCredit =
    tourDeparture?.image_url === eventOgImage
      ? tourDeparture?.image_metadata
      : event?.images?.[0] === eventOgImage
        ? cruisePhoto
        : undefined;
  const programmeChildren = programme?.children ?? [];
  const isProgrammeChild = !!event?.parent_event_id;
  const siblings = isProgrammeChild
    ? programmeChildren.filter((c) => c.id !== event?.id)
    : programmeChildren;

  useDetailMeta({
    // `error` and "resolved with no event" both mean this URL has nothing to
    // show — a dead/mistyped slug must not publish a self-referential
    // canonical with no robots tag (the indexable-soft-404 shape).
    status: isLoading ? 'loading' : error || !event ? 'notFound' : 'ready',
    notFoundTitle: t('pages.eventDetail.notFoundTitle', 'Event not found'),
    title: tourDeparture
      ? localizedField(tourDeparture.title, tourDeparture.title_i18n, i18n.language)
      : (event?.title ?? undefined),
    description: event
      ? descriptionSummary(event.description).slice(0, 160) ||
        `Queer Guide event${cityForMeta ? ` in ${cityForMeta}` : ''}.`
      : undefined,
    canonicalPath: event ? `/events/${event.slug}` : undefined,
    ogImage: eventOgImage || undefined,
    ogType: 'event',
    // A projected date is not exact and an indexed AgendaQ schedule is not a
    // separately addressable occurrence. Both omit Event JSON-LD, like the edge.
    jsonLd:
      event && !isDateProjected(event) && !isAgendaqIndexedSchedule(event)
        ? {
            '@context': 'https://schema.org',
            '@type': 'Event',
            name: event.title,
            startDate: eventBoundMachineDate(event, 'start_date'),
            endDate: eventBoundMachineDate(event, 'end_date'),
            eventStatus: eventStatusLd(eventState(event)),
            location: event.venues
              ? {
                  '@type': 'Place',
                  name: event.venues.name,
                  address: [event.venues.address, event.venues.city, event.venues.country]
                    .filter(Boolean)
                    .join(', '),
                }
              : cityForMeta
                ? { '@type': 'Place', name: cityForMeta }
                : undefined,
            image: eventOgImage || undefined,
            description: descriptionSummary(event.description) || undefined,
            sameAs: socialSameAs(event.social_links).length
              ? socialSameAs(event.social_links)
              : undefined,
            ...programmeLd(event.id, programme?.umbrella, programmeChildren),
          }
        : undefined,
  });

  // Re-sync the RSVP from fetched data whenever the event or user changes,
  // during render rather than in an effect (no stale-RSVP frame).
  const [rsvpSyncedFrom, setRsvpSyncedFrom] = useState<{
    event: typeof event;
    user: typeof user;
  }>();
  if (rsvpSyncedFrom?.event !== event || rsvpSyncedFrom?.user !== user) {
    setRsvpSyncedFrom({ event, user });
    setUserAttendance(user && event ? (event.user_attendance ?? null) : null);
  }

  // One page_view per event id; the title is read at fire time, not a trigger.
  const trackPageView = useEffectEvent((id: string) => {
    track({
      eventType: 'page_view',
      entityType: 'event',
      entityId: id,
      metadata: { title: event?.title },
    });
  });
  const eventId = event?.id;
  useEffect(() => {
    if (eventId) trackPageView(eventId);
  }, [eventId]);

  useEffect(() => {
    if (error) {
      toast({
        title: t('common.error', 'Error'),
        description: t('pages.eventDetail.loadFailed', 'Failed to load event details.'),
        variant: 'destructive',
      });
    }
  }, [error, t]);

  const cityName = event?.cities?.name ?? event?.city ?? null;
  // Use the event's explicit country. A namesake city can be thousands of
  // kilometres away; its country must not silently replace the event's location.
  const effectiveCountry = resolveEventCountry(event);
  const originalCountryName = effectiveCountry?.name ?? event?.country ?? null;
  const countryName =
    tourDeparture && originalCountryName
      ? tourDestinationLabel(originalCountryName, i18n.language || 'en', t)
      : originalCountryName;
  const cityLink = event?.cities?.id ? `/city/${event.cities.slug || event.cities.id}` : null;
  const countryLink = effectiveCountry?.id
    ? `/country/${effectiveCountry.slug || effectiveCountry.id}`
    : null;

  useBreadcrumbs(
    event
      ? [
          { label: t('breadcrumb.events', 'Events'), href: '/events' },
          ...(countryName ? [{ label: countryName, href: countryLink ?? undefined }] : []),
          ...(cityName ? [{ label: cityName, href: cityLink ?? undefined }] : []),
          {
            label: tourDeparture
              ? localizedField(tourDeparture.title, tourDeparture.title_i18n, i18n.language)
              : localizedField(event.title, event.title_i18n as I18nMap, i18n.language),
          },
        ]
      : null,
  );

  const handleAttendanceUpdate = async (status: 'going' | 'interested' | 'not_going') => {
    if (!user || !event) {
      toast({
        title: t('pages.eventDetail.authRequired', 'Authentication required'),
        description: t(
          'pages.eventDetail.signInAttendance',
          'Please sign in to update your attendance',
        ),
        variant: 'destructive',
      });
      return;
    }
    try {
      const { error: upsertError } = await upsertEventAttendance({
        event_id: event.id,
        user_id: user.id,
        status,
      });
      if (upsertError) throw upsertError;
      setUserAttendance(status);
      toast({
        title:
          status === 'not_going'
            ? t('pages.eventDetail.rsvpCleared', 'RSVP cleared')
            : t('pages.eventDetail.attendanceUpdated', 'Attendance updated'),
        description:
          status === 'not_going'
            ? t('pages.eventDetail.rsvpClearedDesc', 'You are no longer marked for this event.')
            : `You're now marked as ${status.replace('_', ' ')} for this event`,
      });
      await refetch();
    } catch (e) {
      console.error('Error updating attendance:', e);
      toast({
        title: t('common.error', 'Error'),
        description: t('pages.eventDetail.attendanceFailed', 'Failed to update attendance'),
        variant: 'destructive',
      });
    }
  };

  const handleExportToCalendar = async () => {
    if (!event) return;
    try {
      await exportEventToCalendar(event);
      toast({
        title: t('pages.eventDetail.exportSuccess', 'Calendar export successful'),
        description: t(
          'pages.eventDetail.exportSuccessDesc',
          'Event has been exported to your calendar',
        ),
      });
    } catch (e) {
      console.error('Error exporting calendar:', e);
      toast({
        title: t('pages.eventDetail.exportFailed', 'Export failed'),
        description: t('pages.eventDetail.exportFailedDesc', 'Failed to export event to calendar'),
        variant: 'destructive',
      });
    }
  };

  // ---- render states -------------------------------------------------

  // One definition, shared with the masthead's "Ended" chip — two copies of
  // "has it happened yet" is how a page says Ended in one place and offers
  // tickets in another.
  const isPast = event ? isEventPast(event) : false;

  // Spec module order for `event`: 01 fact strip, 03 occurrences, 04 access,
  // 08 nested entity, 15 stat line.
  //
  // Module 03 (occurrence board) is the OWNER module for this type and is NOT
  // rendered: `event_occurrences` is an empty table. It was specced in
  // 20260429130000, given an expansion function, and never populated — 0 rows
  // against 39,899 events. `is_recurring` is true on 1,098 of them, but a
  // recurrence PATTERN is not a list of dates, and inventing occurrences from
  // an RRULE at render time would put times on screen that nothing has
  // validated. Rule 2: a module with no data does not render.
  //
  // Module 15 (stat line) is absent for the same reason: `max_attendees` is set
  // on 14 rows of 39,899, and `event_attendees` is aggregate-only behind an RPC.
  const aboutSection = event
    ? {
        id: 'about',
        title: t('events.detail.section.about', 'About'),
        content:
          hasEventAboutContent(event) && !(tourDeparture && event.data_source === 'trips-tours') ? (
            <EventAbout event={event} onContentUpdated={refetch} />
          ) : null,
      }
    : null;
  const programmeSection = {
    // Renders only when the umbrella actually has children (or the child
    // has siblings) — `singleSections` drops a section with null content,
    // which is the house rule "a module with no data does not render".
    id: 'programme',
    title: isProgrammeChild
      ? t('events.detail.section.programmeSiblings', 'Rest of the programme')
      : t('events.detail.section.programme', 'Programme'),
    content:
      siblings.length > 0 || (!isProgrammeChild && !!event?.festivals?.id) ? (
        <>
          {programmeLoading ? (
            <p role="status">{t('festivals.programmeLoading', 'Loading programme…')}</p>
          ) : programmeError ? (
            <ErrorState
              title={t('festivals.programmeError', 'Programme could not load.')}
              onRetry={() => void retryProgramme()}
            />
          ) : (
            event?.festivals?.id && (
              <ProgrammeCoverage eventId={event.id} count={programmeChildren.length} />
            )
          )}

          {!programmeLoading && !programmeError && siblings.length > 0 && (
            <EventProgramme
              entries={siblings}
              timeZone={event?.timezone}
              calendar={
                programme?.umbrella
                  ? {
                      umbrella: programme.umbrella,
                      children: programmeChildren,
                      location: [programme.umbrella.city, programme.umbrella.country]
                        .filter(Boolean)
                        .join(', '),
                    }
                  : undefined
              }
            />
          )}
        </>
      ) : null,
  };
  // On a festival's own page the programme IS the page, so it leads; on a child
  // page the event itself leads and its siblings follow.
  const leadSections =
    aboutSection && !isProgrammeChild && siblings.length > 0
      ? [programmeSection, aboutSection]
      : aboutSection
        ? [aboutSection, programmeSection]
        : [];
  const sections: SingleSectionDef[] = event
    ? singleSections([
        ...leadSections,
        {
          id: 'tour',
          title: t('events.tour.details'),
          content: tourDeparture ? (
            <EventTourDetails
              tour={tourDeparture}
              bookingOpen={!isPast && eventDateAvailable(event)}
            />
          ) : null,
        },
        {
          id: 'itinerary',
          title: t('events.detail.section.itinerary', 'Itinerary'),
          content: cruiseSailing ? (
            <EventCruiseItinerary
              sailing={cruiseSailing}
              bookingOpen={!isPast && eventDateAvailable(event)}
            />
          ) : null,
        },
        {
          id: 'other-dates',
          title: t('events.detail.section.otherDates', 'Other dates'),
          content:
            cruiseSailing && (cruiseSailing.other_departures?.length ?? 0) > 0 ? (
              <CruiseOtherDepartures departures={cruiseSailing.other_departures ?? []} />
            ) : null,
        },
        {
          id: 'where',
          title: t('events.detail.section.where', 'Getting there'),
          content: hasEventWhereContent(event, cruiseSailing) ? (
            <EventWhere
              event={event}
              sailing={cruiseSailing}
              venueRef={venueRef}
              onOrganizerClick={(organizer) =>
                // `org=` filters by organizer id; this is a free-text name, so it goes
                // through search. `?organizer=` was parsed by nothing.
                navigate(`/events?q=${encodeURIComponent(organizer)}`)
              }
            />
          ) : null,
        },
        {
          // Guarded, like every other section on every other single. Without
          // this the section rendered its heading and nothing under it for any
          // signed-out reader on a past event — 99.2% of the corpus. It was
          // invisible to `e2e/singles.spec.ts` because the component ALSO
          // rendered its own "Who's going" h2 and that guard strips only the
          // first heading before checking for a body; both halves are fixed.
          id: 'going',
          title: t('events.detail.section.going', "Who's going"),
          content: hasWhoIsGoingContent(event, isPast, Boolean(user)) ? (
            <EventWhoIsGoing event={event} user={user} isPast={isPast} />
          ) : null,
        },
      ])
    : [];

  // Built above the early returns so the hook order is stable and the route
  // rail's stations come from the same filtered array the body renders.
  const { activeId, select } = useSingleActiveSection(sections);

  if (error) {
    return (
      <PageContainer data-testid="event-detail-error">
        <Alert variant="destructive">
          <AlertTitle>Failed to load</AlertTitle>
          <AlertDescription>{(error as Error).message || 'Something went wrong.'}</AlertDescription>
        </Alert>
      </PageContainer>
    );
  }

  if (isLoading) {
    return (
      <PageContainer data-testid="event-detail-loading">
        <Skeleton variant="rectangular" height={380} className="mb-6 rounded-container" />
        <Skeleton variant="rectangular" height={28} style={{ width: '50%' }} className="mb-6" />
        <div className="grid grid-cols-1 gap-8 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <Skeleton variant="rectangular" height={320} className="rounded-container" />
          <Skeleton variant="rectangular" height={280} className="rounded-container" />
        </div>
      </PageContainer>
    );
  }

  if (!event) {
    const eventNotFound = (
      <PageContainer className="text-center">
        <h2 className="mb-4 text-2xl font-bold">Event Not Found</h2>
        <p className="mb-6 text-muted-foreground">The event you're looking for doesn't exist.</p>
        {/* asChild, not a Link wrapping a Button — that nests a <button>
            inside an <a>, which is invalid HTML. */}
        <Button asChild>
          <LocalizedLink to="/events" className="no-underline">
            <ArrowLeft size={16} className="mr-2" />
            Back to Events
          </LocalizedLink>
        </Button>
      </PageContainer>
    );
    return <GatedDetailFallback entityType="event" slug={slug} notFound={eventNotFound} />;
  }

  const decisionCard = (
    <EventDecisionCard
      event={event}
      user={user}
      isPast={isPast}
      userAttendance={userAttendance}
      onAttendanceUpdate={handleAttendanceUpdate}
      onExportToCalendar={handleExportToCalendar}
    />
  );

  return (
    <>
      <SinglePage
        type="event"
        density="compact"
        layout="experience"
        headerMedia={
          eventOgImage && (
            /* A poster is rarely the box's shape. The same image, blurred and
                 cropped to fill, is the ground the contained poster sits on —
                 no small poster floating in an empty grey box. */
            <div
              data-testid="event-cover"
              className="relative isolate max-w-reading overflow-hidden rounded-container bg-surface-container"
            >
              <div
                aria-hidden="true"
                className="absolute inset-0 -z-10 scale-125 bg-cover bg-center opacity-90 blur-2xl"
                style={{
                  backgroundImage: `url(${JSON.stringify(buildCfImageUrl(eventOgImage, { width: 80, quality: 50 }))})`,
                }}
              />
              <Image
                src={eventOgImage}
                alt={event.title}
                heightPx={360}
                imageRole="cover"
                fit="contain"
                rounded="none"
                frameClassName="bg-transparent"
                className="p-0"
              />
              {coverCredit && <TourPhotoCredit metadata={coverCredit} className="bg-card p-4" />}
            </div>
          )
        }
        eyebrow={[
          t('events.detail.eyebrow', 'Event'),
          event.event_type && event.event_type !== 'other'
            ? t(`eventTypes.${event.event_type}`, event.event_type.replace(/_/g, ' '))
            : null,
          cityName,
        ]
          .filter(Boolean)
          .join(' · ')}
        title={
          tourDeparture
            ? localizedField(tourDeparture.title, tourDeparture.title_i18n, i18n.language)
            : localizedField(event.title, event.title_i18n as I18nMap, i18n.language)
        }
        status={eventStatusLabel(event)}
        tags={
          <EventMasthead
            event={event}
            cityName={cityName}
            countryName={countryName}
            cityLink={cityLink}
            countryLink={countryLink}
          />
        }
        // Decision summary: date, time, timezone, entry, address and the
        // primary action in one block, before anything social or decorative.
        // It wraps the action on purpose (facts and verb are one card), so it
        // stays in the action slot rather than SinglePage's `summary`.
        action={
          <EventDecisionSummary
            event={event}
            isPast={isPast}
            showEventTz={showEventTz}
            setShowEventTz={setShowEventTz}
            action={decisionCard}
            programmeTime={
              !programmeLoading &&
              !programmeError &&
              !isAgendaqIndexedSchedule(event) &&
              hasProgrammeTimeSummary(event, programme?.umbrella?.id, programmeChildren)
            }
            timeOverride={
              tourDeparture && (event.event_type === 'tour' || event.event_type === 'retreat')
                ? (tourSchedule(tourDeparture, i18n.language || 'en') ?? undefined)
                : undefined
            }
            priceOverride={
              tourDeparture && (event.event_type === 'tour' || event.event_type === 'retreat') ? (
                isPast || !eventDateAvailable(event) ? null : (
                  <EventTourPrice tour={tourDeparture} />
                )
              ) : undefined
            }
          />
        }
        body={
          <>
            <EventObservanceChip eventId={event.id} />
            {/* Country links and safety information use the same resolved country. */}
            {effectiveCountry?.lgbti_criminalization && (
              <SafetyAlertBanner
                criminalization={effectiveCountry.lgbti_criminalization as Record<string, unknown>}
                countryName={effectiveCountry.name}
              />
            )}
            {event.tags && event.tags.length > 0 && (
              <EntityTagGroups type="event" id={event.id} fallbackTags={event.tags} />
            )}
            <ErrorBoundary section="event-for-you" fallback={null}>
              <EventForYou
                event={event}
                isInTrip={tripStatus?.isInTrip}
                tripCount={tripStatus?.count}
              />
            </ErrorBoundary>
            {!isPast && eventDateAvailable(event) && event.city_id && (
              <TravelMeetLink
                context={{
                  eventId: event.id,
                  cityId: event.city_id,
                  ...eventMeetDates(event),
                }}
                countryIds={effectiveCountry?.id ? [effectiveCountry.id] : []}
                label={t('travelMeet.eventLink', 'Want someone to go with?')}
              />
            )}
            <SingleRouteRail
              sections={sections}
              activeId={activeId}
              onNavigate={select}
              orientation="horizontal"
              appearance="stations"
              track="blue"
              label={t('events.detail.sections', 'Sections')}
            />
            <div
              className={`grid items-start gap-6 ${sections.length > 1 ? 'lg:grid-cols-2' : ''} [&>#programme]:lg:col-span-2 [&>#itinerary]:lg:col-span-2`}
            >
              <SingleSectionList sections={sections} />
              <CulturalContextRail context={culturalContext} />
            </div>
          </>
        }
        footer={
          <div className="flex flex-col gap-6 pb-4">
            <ProvenanceLine
              compact
              addedAt={event.created_at}
              checkedAt={event.last_verified_at ?? null}
              correctHref="/contact"
            />
            <ErrorBoundary section="event-more-events" fallback={null}>
              <EventMoreEvents
                eventId={event.id}
                city={cityName}
                limit={3}
                compact
                current={{
                  title: event.title,
                  start_date: event.start_date,
                  end_date: event.end_date,
                  timezone: event.timezone,
                  date_status: event.date_status,
                  start_date_precision: eventBoundSourcePrecision(event, 'start_date'),
                  end_date_precision: eventBoundSourcePrecision(event, 'end_date'),
                }}
              />
            </ErrorBoundary>
            <ErrorBoundary section="event-on-bluesky" fallback={null}>
              <OnBluesky
                entityType="event"
                entityId={event.id}
                gated={Boolean((event as { safety_gated?: boolean }).safety_gated)}
              />
            </ErrorBoundary>
          </div>
        }
      />
    </>
  );
}
