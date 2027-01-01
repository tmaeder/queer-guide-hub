import { useTranslation } from 'react-i18next';
import { useLocation, useParams } from 'react-router';
import { ExternalLink, MapPin, Accessibility } from '@/components/icons';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import {
  EntityDetailLayout,
  type EntityDetailBreadcrumb,
} from '@/components/entity/EntityDetailLayout';
import { landmarkKindLabel } from '@/lib/landmarkKinds';
import { LandmarkKindIcon } from '@/components/geo/LandmarkKindIcon';
import {
  useCityLandmarks,
  useGeoBreadcrumbs,
  useLandmarkNearbyVenues,
  useLandmarkPersonalities,
  usePlaceDetail,
} from '@/hooks/useGeoPlaces';
import { PageContainer } from '@/components/layout/PageContainer';
import { MapInset } from '@/components/transit/MapInset';
import { DestinationPhoto } from '@/components/geo/DestinationPhoto';
import { TagChipRow } from '@/components/tags/TagChipRow';
import { Image } from '@/components/ui/Image';
import { EntityMap } from '@/components/map/EntityMap';
import { mapUrl } from '@/lib/mapContext';
import { AdminEditButton } from '@/components/admin/AdminEditButton';
import { useDetailMeta } from '@/hooks/useDetailMeta';
import { useVenueCategoryLabel } from '@/lib/venueCategories';
import {
  formatLandmarkDate,
  hasCoordinates,
  landmarkGaps,
  landmarkIsUseful,
} from '@/lib/landmarkContent';

const CRUMB_HREF: Record<string, (slug: string) => string> = {
  country: (slug) => `/country/${slug}`,
  city: (slug) => `/city/${slug}`,
  village: (slug) => `/villages/${slug}`,
  landmark: (slug) => `/place/${slug}`,
};

/**
 * A landmark page: a memorial, monument, plaque or park. Single scroll — why it
 * matters, when it was put up (or taken down), how to get there, what is near.
 * There is no opening-hours/amenities frame: that is a venue's shape, and the
 * memorials that used to live as venues were moved here for exactly that
 * reason (migration 99991798799706).
 */
export default function PlaceDetail() {
  const { t, i18n } = useTranslation();
  const { slug } = useParams<{ slug: string }>();
  const { pathname, search } = useLocation();

  const { data: place, isLoading, error } = usePlaceDetail(slug);
  const { data: crumbData } = useGeoBreadcrumbs(place?.id);
  const lat = place?.latitude != null ? Number(place.latitude) : null;
  const lng = place?.longitude != null ? Number(place.longitude) : null;
  const { data: nearby } = useLandmarkNearbyVenues(lat, lng);
  const { data: people } = useLandmarkPersonalities(place?.id);
  const { data: cityLandmarks } = useCityLandmarks(place?.city_id ?? undefined);

  const profile = place?.geo_landmark_profiles;
  const kind = profile?.landmark_kind ?? 'landmark';
  const kindLabel = landmarkKindLabel(kind, t);
  const ancestors = (crumbData ?? []).filter(
    (c) => c.slug && c.id !== place?.id && CRUMB_HREF[c.type],
  );
  const cityCrumb = ancestors.find((c) => c.type === 'city');
  const villageCrumb = ancestors.find((c) => c.type === 'village');

  useDetailMeta({
    status: isLoading ? 'loading' : place ? 'ready' : 'notFound',
    notFoundTitle: t('geo.place.notFoundTitle', 'Place not found'),
    title: place ? `${place.name}${cityCrumb ? `, ${cityCrumb.name}` : ''} — ${kindLabel}` : '',
    description:
      place?.description ??
      (place
        ? `${place.name}: ${kindLabel}${cityCrumb ? ` in ${cityCrumb.name}` : ''}.`
        : undefined),
    ogImage: place?.image_url ?? undefined,
    // Same bar as the edge renderer: no description and no location is a
    // thin page, kept out of the index.
    noIndex: place
      ? !landmarkIsUseful({ ...place, address: place.geo_landmark_profiles?.address })
      : undefined,
  });

  if (!isLoading && !error && !place) {
    return (
      <div className="min-h-screen bg-background">
        <PageContainer className="text-center">
          <h1 className="mb-4 text-title font-bold">
            {t('geo.place.notFoundTitle', 'Place not found')}
          </h1>
          <p className="mb-2 text-muted-foreground">
            {t('geo.place.notFoundDescription', "The place you're looking for doesn't exist.")}
          </p>
          <p className="mb-6 text-13 text-muted-foreground">
            {t(
              'geo.place.gatedHint',
              'Places in high-risk regions are only visible to signed-in members.',
            )}
          </p>
          <LocalizedLink to="/places" className="font-medium" style={{ color: 'inherit' }}>
            {t('city.backToPlaces', '← Back to Places')}
          </LocalizedLink>
        </PageContainer>
      </div>
    );
  }

  const breadcrumbs: EntityDetailBreadcrumb[] = [
    { label: t('breadcrumb.places', 'Places'), href: '/places' },
    ...ancestors.map((c) => ({ label: c.name, href: CRUMB_HREF[c.type](c.slug!) })),
    ...(place ? [{ label: place.name }] : []),
  ];

  const content = place
    ? {
        description: place.description,
        latitude: place.latitude,
        longitude: place.longitude,
        address: profile?.address,
      }
    : null;
  const useful = content ? landmarkIsUseful(content) : true;
  const gaps = content ? landmarkGaps(content) : [];
  const located = content ? hasCoordinates(content) : false;

  const opened = formatLandmarkDate(
    profile?.opened_on,
    profile?.opened_on_precision,
    i18n.language,
  );
  const closed = formatLandmarkDate(
    profile?.closed_on,
    profile?.closed_on_precision,
    i18n.language,
  );
  const gone = profile?.closure_status === 'demolished' || profile?.closure_status === 'relocated';
  const otherLandmarks = (cityLandmarks ?? []).filter((l) => l.id !== place?.id).slice(0, 6);

  const hasPhoto = Boolean(place?.image_url);

  const hero = place ? (
    <header
      className={
        hasPhoto
          ? 'grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-center'
          : 'flex flex-col'
      }
    >
      <div className="flex min-w-0 flex-col gap-4">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-2xs uppercase tracking-wide text-muted-foreground">
          <LandmarkKindIcon kind={kind} className="h-4 w-4" />
          <span>{kindLabel}</span>
          {(villageCrumb || cityCrumb) && (
            <>
              <span aria-hidden="true">·</span>
              {[villageCrumb, cityCrumb]
                .filter((c): c is NonNullable<typeof c> => Boolean(c))
                .map((c, i) => (
                  <span key={c.id}>
                    {i > 0 && ', '}
                    <LocalizedLink to={CRUMB_HREF[c.type](c.slug!)} className="underline-offset-4">
                      {c.name}
                    </LocalizedLink>
                  </span>
                ))}
            </>
          )}
        </p>
        <div className="flex flex-wrap items-start gap-4">
          <h1 className="min-w-0 flex-1 break-words font-display text-headline leading-tight md:text-display">
            {place.name}
          </h1>
          {/* No currentData: this page loads only the fields it renders,
              so the edit sheet loads the full record itself. */}
          <AdminEditButton
            contentType="landmarks"
            contentId={place.id}
            contentName={place.name}
            onSaved={() => window.location.reload()}
            exportable
          />
        </div>
        {place.description && (
          <p className="max-w-reading text-body-lg leading-relaxed">{place.description}</p>
        )}
        {people && people.length > 0 && (
          <div className="flex flex-col gap-2">
            <p className="text-2xs uppercase tracking-wide text-muted-foreground">
              {t('geo.place.remembers', 'Remembers')}
            </p>
            <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
              {people.map((p) => (
                <li key={p.id}>
                  <LocalizedLink
                    to={`/personalities/${p.slug}`}
                    className="inline-flex min-h-11 items-center rounded-element bg-card px-4 font-bold no-underline shadow-soft hover:bg-accent"
                  >
                    {p.name}
                  </LocalizedLink>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      {/* Same frame and credit as city and village pages: a Commons photo
          without its licence line is a licence breach. */}
      {hasPhoto && (
        <DestinationPhoto src={place.image_url} name={place.name} metadata={place.image_metadata} />
      )}
    </header>
  ) : null;

  const hasFacts = Boolean(
    opened || closed || profile?.address || profile?.website || profile?.accessibility_notes,
  );

  // The practical facts sit beside the story: when it was put up, where it
  // is, how to get there. One card, so the main column can be read on its own.
  const facts =
    place && (hasFacts || located) ? (
      <section
        aria-labelledby="place-visiting"
        className="flex flex-col gap-4 rounded-container bg-card p-6 shadow-soft"
      >
        <h2 id="place-visiting" className="text-title font-bold">
          {t('geo.place.visiting', 'Visiting')}
        </h2>
        {gone && (
          <p className="text-15">
            {t(
              'geo.place.goneNotice',
              'The original site is no longer there. The location below is where it stood.',
            )}
          </p>
        )}
        {hasFacts && (
          <dl className="flex flex-col gap-4">
            {opened && (
              <div>
                <dt className="text-2xs uppercase tracking-wide text-muted-foreground">
                  {t('geo.place.opened', 'Unveiled')}
                </dt>
                <dd className="text-15 font-bold">{opened}</dd>
              </div>
            )}
            {closed && (
              <div>
                <dt className="text-2xs uppercase tracking-wide text-muted-foreground">
                  {gone ? t('geo.place.removed', 'Removed') : t('geo.place.closed', 'Closed')}
                </dt>
                <dd className="text-15 font-bold">{closed}</dd>
              </div>
            )}
            {profile?.address && (
              <div className="flex items-start gap-2">
                <MapPin className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <dt className="text-2xs uppercase tracking-wide text-muted-foreground">
                    {t('geo.place.address', 'Address')}
                  </dt>
                  <dd className="text-15">{profile.address}</dd>
                </div>
              </div>
            )}
            {profile?.website && (
              <div className="flex items-start gap-2">
                <ExternalLink className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <dt className="text-2xs uppercase tracking-wide text-muted-foreground">
                    {t('geo.place.website', 'Website')}
                  </dt>
                  <dd className="break-words text-15">
                    <a href={profile.website} target="_blank" rel="noopener noreferrer">
                      {profile.website.replace(/^https?:\/\//, '').replace(/\/$/, '')}
                    </a>
                  </dd>
                </div>
              </div>
            )}
            {profile?.accessibility_notes && (
              <div className="flex items-start gap-2">
                <Accessibility className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <div>
                  <dt className="text-2xs uppercase tracking-wide text-muted-foreground">
                    {t('geo.place.accessibility', 'Accessibility')}
                  </dt>
                  <dd className="text-15">{profile.accessibility_notes}</dd>
                </div>
              </div>
            )}
          </dl>
        )}
        {/* EntityMap, not MapShell: the command bar is positioned for a
            full-bleed canvas and overflows a detail column. */}
        {located && lat != null && lng != null && (
          <MapInset>
            <EntityMap
              center={[lng, lat]}
              zoom={16}
              height={240}
              markers={[
                {
                  id: place.id,
                  lat,
                  lng,
                  name: place.name ?? 'Place',
                  // No entityType/entityId: PlaceMarkEntity cannot carry a
                  // landmark without widening that CHECK.
                  type: 'neighbourhoods',
                  primary: true,
                },
              ]}
            />
            <LocalizedLink
              to={mapUrl({ center: [lng, lat], zoom: 16, back: `${pathname}${search}` })}
              className="mt-2 inline-block text-15 underline"
            >
              {t('geo.place.openMap', 'Open on map')}
            </LocalizedLink>
          </MapInset>
        )}
      </section>
    ) : null;

  // A name and a badge is not a page. Say so, point to the district/city that
  // does have content, and offer the correction route.
  const incomplete =
    place && !useful ? (
      <section
        aria-labelledby="place-incomplete"
        className="flex max-w-reading flex-col gap-4 rounded-container bg-surface-container p-6"
      >
        <h2 id="place-incomplete" className="text-title font-bold">
          {t('geo.place.incomplete.title', 'This entry is incomplete')}
        </h2>
        <p className="text-15">
          {gaps.includes('significance') && gaps.includes('location')
            ? t(
                'geo.place.incomplete.both',
                'We do not have a description, address or map location for {{name}} yet.',
                { name: place.name },
              )
            : gaps.includes('significance')
              ? t(
                  'geo.place.incomplete.significance',
                  'We do not have a description for {{name}} yet.',
                  {
                    name: place.name,
                  },
                )
              : t(
                  'geo.place.incomplete.location',
                  'We do not have an address or map location for {{name}} yet.',
                  { name: place.name },
                )}
        </p>
        <p className="text-15">
          {t('geo.place.incomplete.help', 'Know this place?')}{' '}
          <LocalizedLink to="/contact" className="font-bold underline underline-offset-4">
            {t('geo.place.incomplete.correct', 'Send a correction or details')}
          </LocalizedLink>
        </p>
      </section>
    ) : null;

  const paragraphs = (profile?.long_description ?? '')
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  const sources = (profile?.sources ?? []).filter(
    (src) => src?.title && /^https:\/\//.test(src.url ?? ''),
  );
  const tags = profile?.tags ?? [];

  const aboutSection =
    paragraphs.length > 0 || sources.length > 0 || tags.length > 0 ? (
      <section
        aria-labelledby={paragraphs.length > 0 ? 'place-about' : undefined}
        className="flex flex-col gap-4"
      >
        {paragraphs.length > 0 && (
          <>
            <h2 id="place-about" className="text-title font-bold">
              {t('geo.place.about', 'About')}
            </h2>
            <div className="flex max-w-reading flex-col gap-4 text-body-lg leading-relaxed">
              {paragraphs.map((text, i) => (
                <p key={i}>{text}</p>
              ))}
            </div>
          </>
        )}
        {tags.length > 0 && <TagChipRow tags={tags} more="expand" />}
        {sources.length > 0 && (
          <div className="flex flex-col gap-2">
            <h3 className="text-2xs uppercase tracking-wide text-muted-foreground">
              {t('geo.place.sources', 'Sources')}
            </h3>
            <ul className="m-0 flex list-none flex-col gap-1 p-0 text-15">
              {sources.map((src) => (
                <li key={src.url}>
                  <a href={src.url} target="_blank" rel="noopener noreferrer">
                    {src.title}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    ) : null;

  const nearbySection =
    nearby && nearby.length > 0 ? (
      <section aria-labelledby="place-nearby" className="flex flex-col gap-4">
        <h2 id="place-nearby" className="text-title font-bold">
          {t('geo.place.nearby', 'Nearby')}
        </h2>
        <ul className="m-0 grid list-none grid-cols-1 gap-2 p-0 sm:grid-cols-2">
          {nearby.map((v) => (
            <NearbyVenueItem key={v.id} {...v} />
          ))}
        </ul>
      </section>
    ) : null;

  const moreHere =
    otherLandmarks.length > 0 ? (
      <section aria-labelledby="place-more" className="mt-12 flex flex-col gap-4">
        <h2 id="place-more" className="text-title font-bold">
          {cityCrumb
            ? t('geo.place.moreIn', 'More landmarks in {{city}}', { city: cityCrumb.name })
            : t('geo.place.more', 'More landmarks')}
        </h2>
        <ul className="m-0 grid list-none grid-cols-1 gap-4 p-0 sm:grid-cols-2 lg:grid-cols-3">
          {otherLandmarks.map((lm) => {
            const k = lm.geo_landmark_profiles?.landmark_kind ?? 'landmark';
            return (
              <li key={lm.id}>
                <LocalizedLink
                  to={`/place/${lm.slug ?? lm.id}`}
                  className="group flex items-start gap-4 rounded-element p-4 no-underline transition-colors hover:bg-accent"
                >
                  {lm.image_url ? (
                    <Image
                      src={lm.image_url}
                      alt=""
                      className="size-16 shrink-0 object-cover"
                      rounded="element"
                      widths={[128]}
                      sizes="64px"
                    />
                  ) : (
                    <LandmarkKindIcon kind={k} className="mt-0.5 h-5 w-5 shrink-0" />
                  )}
                  <span className="min-w-0">
                    <span className="block font-bold group-hover:underline">{lm.name}</span>
                    <span className="block text-13 text-muted-foreground">
                      {landmarkKindLabel(k, t)}
                    </span>
                  </span>
                </LocalizedLink>
              </li>
            );
          })}
        </ul>
      </section>
    ) : null;

  const body =
    incomplete || aboutSection || nearbySection ? (
      <div className="flex flex-col gap-12">
        {incomplete}
        {aboutSection}
        {nearbySection}
      </div>
    ) : null;

  return (
    <EntityDetailLayout
      loading={isLoading}
      error={error as Error | null}
      breadcrumbs={breadcrumbs}
      hero={hero}
      sidebar={facts}
      tabs={
        body ? [{ id: 'overview', label: t('geo.place.overview', 'Overview'), content: body }] : []
      }
      related={moreHere}
      entityType="landmark"
      entityId={place?.id}
    />
  );
}

function NearbyVenueItem({
  name,
  slug,
  category,
  distanceM,
}: {
  name: string;
  slug: string;
  category: string | null;
  distanceM: number;
}) {
  const { t } = useTranslation();
  const categoryLabel = useVenueCategoryLabel(category);
  const distance =
    distanceM < 1000
      ? t('geo.place.distanceM', '{{n}} m', { n: Math.max(10, Math.round(distanceM / 10) * 10) })
      : t('geo.place.distanceKm', '{{n}} km', { n: (distanceM / 1000).toFixed(1) });
  return (
    <li>
      <LocalizedLink
        to={`/venues/${encodeURIComponent(slug)}`}
        className="flex min-h-11 items-baseline justify-between gap-4 rounded-element px-2 py-2 no-underline hover:bg-accent"
      >
        <span className="min-w-0">
          <span className="block truncate font-bold">{name}</span>
          {category && <span className="block text-13 text-muted-foreground">{categoryLabel}</span>}
        </span>
        <span className="shrink-0 text-13 tabular-nums text-muted-foreground">{distance}</span>
      </LocalizedLink>
    </li>
  );
}
