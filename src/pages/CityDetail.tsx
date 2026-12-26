import { Heart } from '@/components/icons';
import { DestinationPhoto } from '@/components/geo/DestinationPhoto';
import { useState, useEffect, useMemo } from 'react';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { useParams } from 'react-router';
import { useTrackView } from '@/hooks/useTrackView';
import { resolveEntityImage } from '@/lib/images/resolveEntityImage';
import { useTranslation } from 'react-i18next';
import { useToast } from '@/hooks/use-toast';
import { useFavorites } from '@/hooks/useFavorites';
import { useCityImages } from '@/hooks/useCityImages';
import { useNewsArticles } from '@/hooks/useNews';
import { useVenuesQuery } from '@/hooks/useVenues';
import { useEventsQuery } from '@/hooks/useEvents';
import { useOptimizedCountry, useOptimizedCity } from '@/hooks/usePlaces';
import { useQueerVillages } from '@/hooks/useQueerVillages';
import { useNearestAirport } from '@/hooks/useNearestAirport';
import { readCityAirports, resolveCityAirports } from './city-detail/cityAirports';
import { useTrackEvent } from '@/hooks/useTrackEvent';
import { useBreadcrumbs } from '@/contexts/BreadcrumbContext';
import { MarketplaceForCity } from '@/components/marketplace/MarketplaceForCity';
import { CityLocalSupporterCaption } from '@/components/marketplace/CityLocalSupporterCaption';
import { GuidesRail } from '@/components/guides/GuidesRail';
import { PeopleHereRail } from '@/components/people/PeopleHereRail';
import { SimilarCities } from '@/components/personalization/SimilarCities';
import { TripCoveringBanner } from '@/components/trips/TripCoveringBanner';
import { PlanTripFromHereButton } from '@/components/trips/PlanTripFromHereButton';
import { SinglePage } from '@/components/transit/SinglePage';
import { ProvenanceLine } from '@/components/transit/ProvenanceLine';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { SeeAllLink } from '@/components/ui/SectionHeader';
import { PageContainer } from '@/components/layout/PageContainer';
import { GeoSafetyBanner, GeoSafetyVerdict } from '@/components/geo/GeoSafetyBlock';
import { GeoSectionList, GeoRouteRail } from '@/components/geo/GeoSections';
import {
  geoSections,
  useGeoActiveSection,
  type GeoSection,
} from '@/components/geo/geoSectionModel';
import { PersonalitiesForEntity } from '@/components/discovery/PersonalitiesForEntity';
import { NearbyTriptych } from '@/components/discovery/NearbyTriptych';
import { CityLandmarksRail } from '@/components/geo/CityLandmarksRail';
import { CityActions } from './city-detail/CityActions';
import { CityAtAGlance } from './city-detail/CityAtAGlance';
import { CityOverviewTab } from './city-detail/CityOverviewTab';
import { CityRightsTab } from './city-detail/CityRightsTab';
import { CityVenuesTab, CityDistricts, CityEventsTab } from './city-detail/CityVenuesTab.parts';
import { CityTravelTab } from './city-detail/CityTravelTab';
import { CityNewsTab } from './city-detail/CityNewsTab';
import { CityMapTab } from './city-detail/CityMapTab';
import { GlossaryLinkedText } from '@/components/tags/GlossaryLinkedText';
import { LocationActionMenu, LocationExploreMore } from '@/components/geo/LocationDetail';
import { hasAnyCriminalizationSignal } from '@/utils/equalityScore';
import { cityIntroduction, plainDescription } from './city-detail/cityIntroduction';
import { localizedField, type I18nMap } from '@/lib/localizeContent';

export default function CityDetail() {
  const { t, i18n } = useTranslation();
  const { slug } = useParams<{ slug: string }>();
  const { toast } = useToast();
  const { toggleFavorite, isFavorited } = useFavorites('city');
  const { fetchCityImage } = useCityImages();
  const { city, loading, refetch: refetchCity } = useOptimizedCity(slug ?? '');
  const cityPhoto = resolveEntityImage('city', city);
  useTrackView({
    type: 'city',
    slug: city?.slug,
    title: city?.name,
    image: cityPhoto.url ?? undefined,
    country: city?.countries?.name,
  });
  // Sync fast path mirroring fetchCityImage's short-circuit (curated wins,
  // then unflagged image_url) so the photo inset exists in the FIRST render for
  // every backfilled city instead of waiting on a JS round-trip. The async
  // edge/Pexels path below only runs on a true miss.
  const syncImageUrl = cityPhoto.url;
  const [fetchedImage, setFetchedImage] = useState<{
    cityId: string;
    url: string;
    metadata?: unknown;
  }>();
  const currentFallback =
    !city?.image_flagged && fetchedImage?.cityId === city?.id ? fetchedImage : undefined;
  const { track } = useTrackEvent();

  useEffect(() => {
    if (city?.id) {
      track({
        eventType: 'page_view',
        entityType: 'city',
        entityId: city.id,
        metadata: { name: city.name },
      });
    }
  }, [city?.id, city?.name, track]);

  // Placeholder ("tmp-") cities are auto-created ingest stubs, excluded from maps,
  // listings, and search. Keep the page reachable (e.g. personality-birthplace links)
  // but mark it noindex so it never enters search results.
  const isPlaceholderCity =
    !!city && (city.slug?.startsWith('tmp-') || city.seo_indexable === false);
  useEffect(() => {
    if (!isPlaceholderCity) return;
    let el = document.querySelector('meta[name="robots"]') as HTMLMetaElement | null;
    const hadTag = !!el;
    const prev = el?.getAttribute('content') ?? null;
    if (!el) {
      el = document.createElement('meta');
      el.setAttribute('name', 'robots');
      document.head.appendChild(el);
    }
    el.setAttribute('content', 'noindex,nofollow');
    return () => {
      if (!hadTag) document.querySelector('meta[name="robots"]')?.remove();
      else if (prev !== null) el?.setAttribute('content', prev);
    };
  }, [isPlaceholderCity]);

  // "Does this city have an airport?" is answered by `local_airport_codes`,
  // not by `airport_codes` — the latter is the union of local and merely-nearby,
  // so gating on it published Gatwick as Brighton's own airport. See
  // `cityAirports.ts` and migration 20260929100300.
  const { localIata, dbNearestIata } = readCityAirports(city);
  const { nearestAirport: hookNearestAirport } = useNearestAirport({
    latitude: city?.latitude ?? null,
    longitude: city?.longitude ?? null,
    // The hook reads the ungated `airports` table, so it is only consulted for
    // cities the linker resolved neither a local nor a nearby airport for.
    hasAirport: localIata != null || dbNearestIata != null,
  });
  const { bookingIata: effectiveIata } = resolveCityAirports(
    city,
    hookNearestAirport,
    city?.major_airport_code,
  );

  // Before the city resolves, an unfiltered request would fill the local guide
  // and map with global venues, so the query stays idle until then.
  const { venues, loading: venuesLoading } = useVenuesQuery(
    city?.id
      ? {
          cityId: city.id,
          city: city.name,
          countryId: city.country_id ?? city.countries?.id,
          railQuality: true,
        }
      : null,
  );
  // Idle until the city resolves, so no unscoped feed fires first.
  const { events } = useEventsQuery(
    city?.id
      ? {
          cityId: city.id,
          city: city.name,
          countryId: city.country_id ?? city.countries?.id,
        }
      : null,
  );
  const { articles } = useNewsArticles(
    city?.id
      ? {
          cityIds: [city.id],
          countryIds: city.countries?.id ? [city.countries.id] : undefined,
        }
      : null,
  );
  const { country: fullCountry, loading: countryLoading } = useOptimizedCountry(
    // Fall back to the raw FK so rights still resolve when the embed is absent.
    city?.countries?.slug || city?.countries?.id || city?.country_id || '',
  );
  const { villages, loading: villagesLoading } = useQueerVillages({ cityId: city?.id ?? null });

  useEffect(() => {
    if (!city || syncImageUrl || city.image_flagged) return;
    let current = true;
    void (async () => {
      try {
        const result = await fetchCityImage(city.id, city.name, city.countries?.name || '', {
          existing: {
            image_url: city.image_url,
            curated_image_url: city.curated_image_url,
            image_flagged: city.image_flagged,
          },
        });
        if (!current) return;
        if (result?.image_url) {
          setFetchedImage({
            cityId: city.id,
            url: result.image_url,
            metadata: result.image_metadata,
          });
          return;
        }
      } catch {
        // The opening still works with its safety verdict and any local listings.
      }
    })();
    return () => {
      current = false;
    };
  }, [city, syncImageUrl, fetchCityImage]);

  const breadcrumbs = useMemo(
    () =>
      city
        ? [
            { label: t('breadcrumb.places', 'Places'), href: '/places' },
            ...(city.countries
              ? [
                  {
                    label: city.countries.name,
                    href: `/country/${city.countries.slug || city.countries.id}`,
                  },
                ]
              : []),
            { label: city.name },
          ]
        : null,
    [city, t],
  );
  useBreadcrumbs(breadcrumbs);

  const seeAll = (href: string) => (
    <SeeAllLink to={href} label={t('cities.detail.seeAll', 'See all')} />
  );
  // A translated description replaces the English one. The editorial hook has
  // no translations, so it steps aside rather than leading in English.
  const localized = city
    ? localizedField(city.description, city.description_i18n as I18nMap, i18n.language)
    : null;
  const description = plainDescription(localized);
  const hook = city && localized === city.description ? city.editorial_hook : null;
  const introduction = cityIntroduction(description, hook, i18n.language);

  // Spec module order for `city`: 01 fact strip, 03 occurrences, 05 stop list,
  // 15 stat line, 16 map inset (the OWNER module). Sections are built
  // unconditionally so the route rail's stations and the rendered list come
  // from one array, and so the hook below never sits behind an early return.
  const sections: GeoSection[] = city
    ? geoSections([
        {
          id: 'venues',
          title: t('cities.detail.section.venues', 'Where to go'),
          // Say why these come first: the list is not a ranking of quality.
          note: t(
            'cities.detail.section.venuesNote',
            'Places with a photo are shown first. Filter by type to narrow the list.',
          ),
          content: venuesLoading ? (
            <TrackLoader label={t('cities.detail.loadingVenues', 'Loading venues')} />
          ) : venues.length > 0 ? (
            <>
              <CityVenuesTab key={city.id} venues={venues} />
              <div className="mt-6">{seeAll(`/venues?city=${encodeURIComponent(city.name)}`)}</div>
            </>
          ) : null,
        },
        {
          id: 'districts',
          title: t('cities.detail.section.districts', 'Queer districts'),
          note: t(
            'cities.detail.section.districtsNote',
            'Walkable clusters of bars, cafés and community spaces.',
          ),
          content:
            !villagesLoading && villages.length > 0 ? <CityDistricts villages={villages} /> : null,
        },
        {
          id: 'events',
          title: t('cities.detail.section.events', 'Upcoming events'),
          content:
            events.length > 0 ? (
              <>
                <CityEventsTab key={city.id} events={events} timeZone={city.timezone} />
                <div className="mt-6">
                  {seeAll(`/events?city=${encodeURIComponent(city.name)}`)}
                </div>
              </>
            ) : null,
        },
        {
          id: 'overview',
          title: t('cities.detail.section.overview', 'About {{city}}', { city: city.name }),
          presentation: 'disclosure',
          disclosureLabel: t('cities.detail.disclosure.overview', 'Read about {{city}}', {
            city: city.name,
          }),
          content: (
            <div className="flex flex-col gap-6">
              {hook && introduction.lead !== hook.trim() && hook !== description && (
                <p className="max-w-reading text-body-lg leading-relaxed">
                  <GlossaryLinkedText text={hook} />
                </p>
              )}
              <CityOverviewTab
                city={{ ...city, description }}
                showDescription={introduction.showDescription}
              />
            </div>
          ),
        },
        {
          id: 'travel',
          title: t('cities.detail.section.travel', 'Getting there'),
          presentation: 'disclosure',
          disclosureLabel: t('cities.detail.disclosure.travel', 'Show airports and transport'),
          content: <CityTravelTab city={city} effectiveIata={effectiveIata} />,
        },
        {
          id: 'rights',
          title: t('cities.detail.section.rights', 'Safety & rights'),
          note: t(
            'cities.detail.section.rightsNoteScoped',
            'National laws and local guidance for {{city}}.',
            { city: city.name },
          ),
          presentation: 'disclosure',
          disclosureLabel: t('cities.detail.disclosure.rights', 'Show laws and local guidance'),
          defaultOpen: hasAnyCriminalizationSignal(city.countries?.lgbti_criminalization),
          content: (
            <CityRightsTab city={city} fullCountry={fullCountry} countryLoading={countryLoading} />
          ),
        },
        {
          id: 'news',
          title: t('cities.detail.section.news', 'In the news'),
          variant: 'compact',
          presentation: 'disclosure',
          disclosureLabel: t('cities.detail.disclosure.news', 'Show {{count}} news stories', {
            count: articles.length,
          }),
          content:
            articles.length > 0 ? (
              <CityNewsTab
                articles={articles}
                locale={i18n.language}
                openLabel={t('cities.detail.openEvent', 'Open')}
              />
            ) : null,
        },
      ])
    : [];

  const { activeId, select } = useGeoActiveSection(sections);

  const handleFavoriteToggle = async () => {
    if (!city) return;
    const wasFavorited = isFavorited(city.id);
    try {
      await toggleFavorite(city.id);
      toast({
        title: wasFavorited
          ? t('favorites.removedTitle', 'Removed from favorites')
          : t('favorites.addedTitle', 'Added to favorites'),
        description: wasFavorited
          ? t('favorites.removedDescription', '{{name}} removed from your favorites', {
              name: city.name,
            })
          : t('favorites.addedDescription', '{{name}} added to your favorites', {
              name: city.name,
            }),
      });
    } catch {
      toast({
        title: t('common.error', 'Error'),
        description: t('favorites.updateFailed', 'Failed to update favorites'),
        variant: 'destructive',
      });
    }
  };

  if (loading) {
    return (
      <PageContainer>
        <TrackLoader label={t('city.loadingDetails', 'Loading city details')} />
      </PageContainer>
    );
  }

  if (!city) {
    return (
      <PageContainer>
        <h1 className="font-display text-display leading-none">
          {t('city.notFoundTitle', 'City not found')}
        </h1>
        <p className="mt-4 max-w-reading text-body-lg text-muted-foreground">
          {t('city.notFoundDescription', "The city you're looking for doesn't exist.")}
        </p>
        <LocalizedLink
          to="/places"
          className="mt-6 inline-flex items-center gap-2 px-4 py-2 text-13 font-bold no-underline transition-colors hover:bg-foreground hover:text-background"
        >
          {t('city.backToPlaces', 'All places')}
        </LocalizedLink>
      </PageContainer>
    );
  }

  const planGeo = city.countries?.id
    ? {
        cityId: city.id,
        cityName: city.name,
        countryId: city.countries.id,
        countryName: city.countries.name ?? '',
        countryCode: city.countries.code ?? null,
        timezone: city.timezone ?? null,
      }
    : null;

  const eyebrowParts = [t('cities.detail.eyebrow', 'City')];
  if (city.countries?.name) eyebrowParts.push(city.countries.name);
  const criminalization = city.countries?.lgbti_criminalization as
    Record<string, unknown> | null | undefined;
  const safetyFirst = !city.countries || hasAnyCriminalizationSignal(criminalization);
  const safetyBanner = (
    <GeoSafetyBanner
      criminalization={criminalization}
      countryName={city.countries?.name}
      cityId={city.id}
      compactNotice
    />
  );

  return (
    <>
      <SinglePage
        type="city"
        layout="destination"
        density="dense"
        eyebrow={eyebrowParts.join(' · ')}
        title={localizedField(
          city.name,
          (city as { name_i18n?: unknown }).name_i18n as I18nMap,
          i18n.language,
        )}
        lead={introduction.lead ? <GlossaryLinkedText text={introduction.lead} /> : undefined}
        headerMedia={
          syncImageUrl || currentFallback?.url ? (
            <DestinationPhoto
              bento
              collapseWhenMissing
              src={syncImageUrl || currentFallback?.url}
              name={city.name}
              metadata={syncImageUrl ? cityPhoto.metadata : currentFallback?.metadata}
            />
          ) : undefined
        }
        action={
          <>
            <PlanTripFromHereButton
              initialGeo={planGeo}
              label={t('cities.detail.planTrip', 'Plan a trip to {{city}}', { city: city.name })}
            />
            {/* Save lives with the other actions. It used to be the last
                element of the page, below ten footer rails — a core action a
                reader had to scroll the entire single to find. */}
            <button
              type="button"
              onClick={handleFavoriteToggle}
              aria-pressed={isFavorited(city.id)}
              aria-label={
                isFavorited(city.id)
                  ? t('cities.detail.favorited', 'Saved to favorites')
                  : t('cities.detail.favorite', 'Save to favorites')
              }
              title={
                isFavorited(city.id)
                  ? t('cities.detail.favorited', 'Saved to favorites')
                  : t('cities.detail.favorite', 'Save to favorites')
              }
              className="inline-flex size-11 items-center justify-center rounded-element transition-colors hover:bg-surface-container active:translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Heart
                className={`h-5 w-5 ${isFavorited(city.id) ? 'fill-current' : ''}`}
                aria-hidden="true"
              />
            </button>
            <LocationActionMenu label={t('common.moreActions', 'More actions')}>
              <CityActions city={city} refetchCity={refetchCity} t={t} />
            </LocationActionMenu>
          </>
        }
        body={
          <>
            {safetyFirst && safetyBanner}
            <TripCoveringBanner
              target={{ type: 'city', cityId: city.id, countryId: city.countries?.id ?? null }}
            />
            {!safetyFirst && safetyBanner}
            <GeoRouteRail
              sections={sections}
              activeId={activeId}
              onNavigate={select}
              orientation="horizontal"
              track="green"
              label={t('cities.detail.sections', 'Sections')}
            />
            <section aria-label="Overview" className="grid min-w-0 gap-4">
              <GeoSafetyVerdict
                countryId={city.countries?.id}
                equalityScore={city.countries?.equality_score}
                className="flex min-h-11 flex-wrap items-center justify-between gap-4 px-4 py-2 [&>div]:mb-0"
              />
              <div
                className={
                  typeof city.latitude === 'number' && typeof city.longitude === 'number'
                    ? 'grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:gap-4'
                    : 'grid gap-4'
                }
              >
                <CityMapTab
                  city={city}
                  venues={venues.slice(0, 12)}
                  caption={
                    city.region_name === city.name ? undefined : (city.region_name ?? undefined)
                  }
                  openLabel={t('cities.detail.openMap', 'Open the full map')}
                />
                <CityAtAGlance city={city} />
              </div>
            </section>
            <GeoSectionList sections={sections} />
          </>
        }
        footer={
          <div className="flex flex-col gap-4">
            {/* Rails live here, not in `sections`: each self-hides from inside
                its own body, which the section filter cannot see, so a station
                would point at nothing.

                Curated down from ten stacked rails to seven, in a fixed
                narrative order — in this city (landmarks, people from here,
                guides, shops), then the community, then onward travel. Two
                rails were cut as duplicates, not casualties: `TrendingStrip`
                re-surfaces the same venues and events the body sections just
                showed, and `SimilarItems` filtered to cities answered the
                question `SimilarCities` already answers with equality-aware
                ranking. One question, one module. */}
            <LocationExploreMore
              title={t('cities.detail.exploreMore', 'More in and around {{city}}', {
                city: city.name,
              })}
              groups={[
                {
                  id: 'city-culture',
                  title: t('cities.detail.exploreCulture', 'People, landmarks and guides'),
                  summary: t(
                    'cities.detail.exploreCultureNote',
                    'Stories and local context for a deeper visit.',
                  ),
                  content: (
                    <div className="flex flex-col gap-4">
                      <CityLandmarksRail cityId={city.id} />
                      <PersonalitiesForEntity
                        cityId={city.id}
                        countryId={city.countries?.id ?? null}
                      />
                      <GuidesRail filters={{ cityId: city.id }} />
                    </div>
                  ),
                },
                {
                  id: 'city-community',
                  title: t('cities.detail.exploreCommunity', 'Community and local supporters'),
                  summary: t(
                    'cities.detail.exploreCommunityNote',
                    'Meet people and support queer-owned work.',
                  ),
                  content: (
                    <div className="flex flex-col gap-4">
                      <MarketplaceForCity cityName={city.name} cityId={city.id} />
                      <CityLocalSupporterCaption cityId={city.id} />
                      <PeopleHereRail
                        mode="locals"
                        cityId={city.id}
                        title={t('city.localsToMeet', {
                          defaultValue: 'Locals and travellers to meet in {{city}}',
                          city: city.name,
                        })}
                        seeAllHref="/people/members"
                      />
                    </div>
                  ),
                },
                {
                  id: 'city-nearby',
                  title: t('cities.detail.exploreNearby', 'Nearby and similar destinations'),
                  summary: t(
                    'cities.detail.exploreNearbyNote',
                    'Continue from here without repeating the main guide.',
                  ),
                  content: (
                    <div className="flex flex-col gap-4">
                      <NearbyTriptych
                        cityId={city.id}
                        latitude={city.latitude != null ? Number(city.latitude) : null}
                        longitude={city.longitude != null ? Number(city.longitude) : null}
                      />
                      <SimilarCities
                        cityName={city.name}
                        cityId={city.id}
                        countryId={city.country_id}
                        equalityScore={city.countries?.equality_score}
                        latitude={city.latitude}
                      />
                    </div>
                  ),
                },
              ]}
            />
            <ProvenanceLine
              addedAt={city.created_at}
              checkedAt={city.last_verified_at ?? null}
              correctHref="/contact"
            />
            <nav
              aria-label={t('common.keepGoing', 'Keep going')}
              className="flex flex-wrap gap-x-6 gap-y-2"
            >
              <LocalizedLink
                to="/cities"
                className="rounded-element py-2 text-13 font-bold underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {t('cities.detail.endOfLine.allCities', 'All cities')}
              </LocalizedLink>
              {city.countries && (
                <LocalizedLink
                  to={`/country/${city.countries.slug || city.countries.id}`}
                  className="rounded-element py-2 text-13 font-bold underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {t('cities.detail.endOfLine.country', 'More in {{country}}', {
                    country: city.countries.name,
                  })}
                </LocalizedLink>
              )}
            </nav>
          </div>
        }
      />
    </>
  );
}
