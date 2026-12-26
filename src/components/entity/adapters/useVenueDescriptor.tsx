import { isValidImageUrl } from '@/lib/images/resolveEntityImage';
import { VenueRatingForm } from '@/components/venues/VenueRatingForm';
import { VenueStatusCheck } from '@/components/venues/VenueStatusCheck';
import { useEffect, useMemo, useState } from 'react';
import { OnBluesky } from '@/components/social/OnBluesky';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useToast } from '@/hooks/use-toast';
import { useLocalizedNavigate } from '@/hooks/useLocalizedNavigate';
import { useEntityTripStatus } from '@/hooks/useEntityTripStatus';
import { useVenueSocialSignals } from '@/hooks/useVenueSocialSignals';
import { useEventsQuery } from '@/hooks/useEvents';
import { useNearbyMapPoints } from '@/hooks/useNearbyMapPoints';
import { useVenueSafetyScore } from '@/hooks/useVenueSafetySignals';
import { FromTheGlossary } from '@/components/tags/FromTheGlossary';
import { EntityKindChips } from '@/components/entity/EntityKindChips';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import SafetyAlertBanner from '@/components/country/SafetyAlertBanner';
import { selectDiscoveryEvent } from '@/lib/discoveryEvent';
import { useVenueCategoryLabel } from '@/lib/venueCategories';
import {
  fetchVenue,
  VenueActions,
  VenueBodyLead,
  VenueCover,
  VenueFacts,
  VenueAbout,
  VenueRunBy,
  venueOrgAddsInfo,
  VenueAmenities,
  VenueWhatsOn,
  VenuePhotos,
  VenueTags,
  VenueGuides,
  VenueSignals,
  VenueReviews,
  hasUsableHours,
  formatHours,
  VenueLocationContact,
  VenueVisitSummary,
  isServiceVenue,
  buildVenueBreadcrumbs,
  type VenueReview,
  type VenueWithRelations,
  hasSocialLinks,
} from '@/pages/VenueDetail.parts';
import { buildVenueJsonLd, buildVenueMeta, venueAddressParts } from '@/pages/VenueDetail.meta';
import { hasStructuredAddress } from '@/lib/addressParts';
import { useAddressFormatter } from '@/hooks/useAddressFormatter';
import { venueClosureLabel } from '@/lib/venueClosureLabel';
import type {
  EntityDescriptor,
  EntityDescriptorResult,
} from '@/components/entity/entityDescriptor';

/**
 * Venue adapter: turns the raw venue query into a normalised `EntityDescriptor`.
 * Owns the add-to-trip dialog + check-in refresh state so the shell stays dumb.
 */
export function useVenueDescriptor(slug: string | undefined): EntityDescriptorResult {
  const navigate = useLocalizedNavigate();
  const { t } = useTranslation();
  const { toast } = useToast();
  const [openedAt] = useState(Date.now);

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['venue-detail', slug],
    enabled: Boolean(slug),
    staleTime: 60_000,
    queryFn: async () => {
      const result = await fetchVenue(slug!);
      if (result.redirectTo) navigate(result.redirectTo, { replace: true });
      return result;
    },
  });

  const venue: VenueWithRelations | null = data?.venue ?? null;
  const categoryLabel = useVenueCategoryLabel(venue?.category);
  const { events: venueEvents } = useEventsQuery(venue ? { venueIds: [venue.id] } : null);
  const reviews: VenueReview[] = useMemo(() => data?.reviews ?? [], [data]);
  const notFound = data?.notFound ?? false;
  const averageRating = useMemo(
    () => (reviews.length ? reviews.reduce((s, r) => s + r.rating, 0) / reviews.length : 0),
    [reviews],
  );

  // Called for the fetch, not the value: these warm the react-query cache so the
  // trip-status and social-signal children read it instead of refetching. The
  // descriptor below never reads either one, so they are deliberately not bound
  // and not listed as memo dependencies — listing them recomputed the whole
  // descriptor every time a signal refreshed.
  useEntityTripStatus('venue', venue?.id);
  useVenueSocialSignals(venue?.id ? [venue.id] : []);
  // Read, not just warmed: the `signals` section needs to know whether there
  // is anything to show BEFORE it renders a heading. A component that decides
  // that inside its own body is invisible to the section filter — the trap the
  // `access` section already documents.
  const { data: safetyScore } = useVenueSafetyScore(venue?.id);
  const hasSafetySignals = (safetyScore ?? []).some((r) => r.n_responses >= 3 && r.score !== null);
  // A service venue's map is for directions; nearby bars and events there are
  // discovery that interrupts someone looking for help.
  const withNearby = venue ? !isServiceVenue(venue) : false;
  const nearbyPoints = useNearbyMapPoints({
    lat: withNearby && typeof venue?.latitude === 'number' ? venue.latitude : null,
    lng: withNearby && typeof venue?.longitude === 'number' ? venue.longitude : null,
    excludeType: 'venue',
    excludeId: venue?.id ?? null,
  });

  useEffect(() => {
    if (error) {
      toast({
        title: t('common.error', 'Error'),
        description: t('pages.venueDetail.loadFailed', 'Failed to load venue details.'),
        variant: 'destructive',
      });
    }
  }, [error, t, toast]);

  // Country address templates, loaded only for a venue with a structured
  // street; until then the JSON-LD carries the free-text address.
  const addressParts = venue ? venueAddressParts(venue) : null;
  const addressFormat = useAddressFormatter(
    addressParts ? hasStructuredAddress(addressParts) : false,
  );
  const formattedStreetLine =
    addressFormat && addressParts ? addressFormat.formatStreetLine(addressParts) : undefined;

  const descriptor: EntityDescriptor | null = useMemo(() => {
    if (!venue) return null;

    const cityName = venue.cities?.name ?? null;
    const citySlug = venue.cities?.slug || venue.cities?.id || null;
    const countryName = venue.countries?.name ?? null;
    const closure = venueClosureLabel(venue);
    const isClosed = closure !== null;

    const lat = typeof venue.latitude === 'number' ? venue.latitude : null;
    const lng = typeof venue.longitude === 'number' ? venue.longitude : null;

    const handleShare = async () => {
      const shareUrl = window.location.href;
      if (navigator.share) {
        try {
          await navigator.share({ title: venue.name, url: shareUrl });
        } catch {
          /* user cancelled */
        }
      } else {
        await navigator.clipboard.writeText(shareUrl);
        toast({
          title: t('pages.venueDetail.linkCopied', 'Link copied'),
          description: t('pages.venueDetail.linkCopiedDesc', 'Venue link copied to clipboard'),
        });
      }
    };

    const meta = buildVenueMeta(venue);
    const jsonLd = buildVenueJsonLd(
      venue,
      {
        ratingValue: averageRating,
        ratingCount: reviews.length,
      },
      formattedStreetLine,
    );

    const hasLocation = Boolean(
      venue.address ||
      venue.phone ||
      venue.email ||
      venue.website ||
      venue.instagram ||
      hasSocialLinks(venue.social_links) ||
      (lat !== null && lng !== null),
    );
    const hasHours = !isClosed && hasUsableHours(venue.hours);
    const nextEvent = isClosed ? undefined : selectDiscoveryEvent(venueEvents, openedAt);
    const opening = (
      <VenueBodyLead
        venue={venue}
        showMedia={false}
        hasLocation={hasLocation}
        hasHours={hasHours}
        nextEvent={nextEvent}
      >
        {venue.description && <VenueAbout venue={venue} onContentUpdated={refetch} />}
      </VenueBodyLead>
    );

    return {
      source: 'venue',
      id: venue.id,
      slug: venue.slug ?? venue.id,
      title: venue.name,
      // `EntitySingle` builds the masthead from `single`; `hero` is only read
      // by the legacy scroll shell, which venue no longer uses.
      hero: null,
      // Start with the venue's story. The section list only exposes stops with data.
      sections: [
        {
          id: 'about',
          title: t('venues.detail.section.about', 'About'),
          when: Boolean(venue.description),
          render: () => opening,
        },
        {
          id: 'location',
          title: t('venues.detail.section.location', 'Location & contact'),
          when: hasLocation,
          render: () => (
            <VenueLocationContact
              venue={venue}
              onContentUpdated={refetch}
              nearbyPoints={nearbyPoints}
            />
          ),
        },
        {
          id: 'hours',
          title: t('venues.detail.section.hours', 'Opening hours'),
          when: hasUsableHours(venue.hours),
          render: () => formatHours(venue.hours, venue.timezone ?? venue.cities?.timezone),
        },
        {
          // `when` is REQUIRED here, not optional tidiness. `VenueAmenities`
          // returns null from its own body, and the section filter cannot see
          // that — so this rendered an "Access" heading with ZERO content on
          // every venue with no amenities, which is 91% of them (and 99.97%
          // for accessibility specifically). Shipped, caught on prod.
          id: 'access',
          title: t('venues.detail.section.access', 'Access'),
          when:
            (venue.amenities?.length ?? 0) > 0 ||
            (venue.accessibility_attributes?.length ?? 0) > 0 ||
            Boolean(venue.accessibility_notes),
          render: () => <VenueAmenities venue={venue} />,
        },
        {
          id: 'whatson',
          title: t('venues.detail.section.upcomingEvents', 'Upcoming events'),
          when: venueEvents.length > 0,
          render: () => <VenueWhatsOn venue={venue} venueEvents={venueEvents} />,
        },
        {
          id: 'runby',
          title: t('venues.detail.runBy', 'Run by'),
          when: venueOrgAddsInfo(venue),
          render: () => <VenueRunBy venue={venue} t={t} />,
        },
        {
          // `when`, like `access` above and for the same reason. This section
          // had NO guard, so on every venue with fewer than three responses
          // per question it rendered a full heading plus "No signals yet. Be
          // the first to share what this place was like" and a footnote about
          // 90-day half-life decay — a zero state pretending to be content, on
          // the large majority of 25,186 live venues. The signed-in prompt to
          // add one is not lost: `VenueActions` carries the check-in verb in
          // the masthead, which is where an action belongs.
          id: 'signals',
          title: t('venues.detail.section.signals', 'Visitor signals'),
          when: hasSafetySignals,
          render: () => <VenueSignals venue={venue} />,
        },
        {
          id: 'reviews',
          title: t('venues.detail.section.reviews', 'Reviews'),
          render: () => (
            <>
              <VenueRatingForm
                key={venue.id}
                venueId={venue.id}
                onSaved={() => {
                  void refetch();
                }}
              />
              <VenueReviews reviews={reviews} averageRating={averageRating} />
            </>
          ),
        },
        {
          id: 'photos',
          title: t('venues.detail.section.photos', 'Photos'),
          when: (venue.images?.length ?? 0) > 0,
          render: () => <VenuePhotos venue={venue} onContentUpdated={refetch} />,
        },
      ],
      single: {
        layout: 'experience',
        headerMedia: venue.images?.some(isValidImageUrl) ? <VenueCover venue={venue} /> : undefined,
        // The city is a link: the eyebrow is where the page first says where
        // the venue is.
        eyebrow: (
          <>
            {venue.category ? categoryLabel : t('venues.detail.eyebrow', 'Venue')}
            {cityName && (
              <>
                {' · '}
                {citySlug ? (
                  <LocalizedLink
                    to={`/city/${citySlug}`}
                    className="underline-offset-4 hover:underline"
                  >
                    {cityName}
                  </LocalizedLink>
                ) : (
                  cityName
                )}
              </>
            )}
          </>
        ),
        // Identity facts and tags sit directly under the masthead, not after
        // every section — they are what a reader checks first.
        tags: (
          <div className="flex flex-col gap-4">
            <EntityKindChips
              kinds={[
                { kind: 'venue' },
                ...(venue.organizations
                  ? [
                      {
                        kind: 'organization' as const,
                        // Describes only when the organisation page adds nothing.
                        href: venueOrgAddsInfo(venue)
                          ? `/organizations/${venue.organizations.slug}`
                          : undefined,
                      },
                    ]
                  : []),
              ]}
              roles={venue.organizations?.roles ?? []}
            />
            <VenueFacts venue={venue} t={t} />
            <VenueTags venue={venue} onContentUpdated={refetch} />
          </div>
        ),
        density: 'compact',
        openingSectionId: 'about',
        status:
          closure === 'temporarily_closed'
            ? t('venues.detail.temporarilyClosed', 'Temporarily closed')
            : closure === 'presumed_closed'
              ? t('venues.detail.presumedClosed', 'Presumed closed')
              : closure
                ? t('venues.detail.closed', 'Permanently closed')
                : undefined,
        track: 'pink',
        bodyLead: (
          <>
            <SafetyAlertBanner
              criminalization={venue.countries?.lgbti_criminalization}
              countryName={countryName ?? ''}
            />
            {closure === 'presumed_closed' && (
              <VenueStatusCheck key={venue.id} venueId={venue.id} />
            )}
            {!venue.description && opening}
          </>
        ),
        bodyTail: (
          <div className="flex flex-col gap-4">
            <VenueGuides venue={venue} />
            <OnBluesky entityType="venue" entityId={venue.id} gated={Boolean(venue.safety_gated)} />
            <FromTheGlossary tags={venue.tags} />
          </div>
        ),
        summary: <VenueVisitSummary venue={venue} />,
        action: <VenueActions venue={venue} onShare={handleShare} t={t} />,
        rail: null,
      },
      sidebar: null,
      related: {
        type: 'venue',
        id: venue.id,
        title: t('pages.entityDetail.moreVenues', 'More venues'),
      },
      // No fixed mobile bar: it sat on top of the site's bottom dock with no
      // safe-area padding, and both of its actions (add to trip, save) are
      // already in the masthead action row.
      mobileBar: null,
      overlays: null,
      breadcrumbs: buildVenueBreadcrumbs(venue, t) ?? [],
      meta: { ...meta, jsonLd },
      personalization: {
        entityType: 'venue',
        entityId: venue.id,
        tags: (venue.tags ?? []).filter(Boolean),
        lat,
        lng,
        countryId: venue.country_id ?? null,
        countryName,
        criminalization: venue.countries?.lgbti_criminalization ?? null,
      },
      trackView: {
        type: 'venue',
        slug: venue.slug,
        title: venue.name,
        image: venue.images?.[0] ?? venue.logo_url ?? undefined,
        city: cityName ?? undefined,
        country: countryName ?? undefined,
      },
    };
  }, [
    venue,
    venueEvents,
    categoryLabel,
    openedAt,
    reviews,
    averageRating,
    nearbyPoints,
    // Unlike the warmed-only hooks above, this one is READ (the `signals`
    // section's `when`), so it has to be a dependency — otherwise the section
    // stays hidden when the score resolves after the first render.
    hasSafetySignals,
    formattedStreetLine,
    refetch,
    toast,
    t,
  ]);

  return {
    descriptor,
    isLoading,
    error: error instanceof Error ? error : null,
    notFound,
    refetch,
  };
}
