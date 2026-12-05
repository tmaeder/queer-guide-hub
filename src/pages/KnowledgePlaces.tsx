import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ArrowRight, ChevronRight, Search } from '@/components/icons';
import { getPlacePhotoBatch } from '@/hooks/useKnowledgePlacePhotos';
import { PlaceBento } from '@/components/knowledge/PlaceBento';
import { CountryCatalogue } from '@/components/knowledge/CountryCatalogue';
import { KnowledgeHeader } from '@/components/knowledge/KnowledgeHeader';
import { PageContainer, STICKY_UNDER_HEADER } from '@/components/layout/PageContainer';
import { DestinationPhoto } from '@/components/geo/DestinationPhoto';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Image } from '@/components/ui/Image';
import { ImageCredit } from '@/components/ui/ImageCredit';
import { Skeleton } from '@/components/ui/skeleton';
import {
  useKnowledgePlaces,
  useKnowledgeCountries,
  groupKnowledgePlaces,
  normalizePlaceName as normalize,
  type CountryGroup,
  type KnowledgePlace,
  type KnowledgePlacesData,
} from '@/hooks/useKnowledgePlaces';
import { useMeta } from '@/hooks/useMeta';
import { resolveEntityImage } from '@/lib/images/resolveEntityImage';
import { cn } from '@/lib/utils';

function PlaceLink({
  place,
  kind,
}: {
  place: KnowledgePlace;
  kind: 'country' | 'city' | 'village';
}) {
  return (
    <LocalizedLink
      className="inline-flex min-h-11 items-center py-2 no-underline hover:underline underline-offset-4"
      to={`/${kind === 'village' ? 'villages' : kind}/${encodeURIComponent(place.slug || place.id)}`}
    >
      {place.name}
    </LocalizedLink>
  );
}

function villageCount(group: CountryGroup) {
  return group.villages.length + group.cities.reduce((sum, city) => sum + city.villages.length, 0);
}

function MagazineFeature({ country, index }: { country: KnowledgePlace; index: number }) {
  const { t } = useTranslation();
  const photo = resolveEntityImage('country', country);
  const metadata = photo.metadata as
    | {
        alt?: string;
        attribution?: string;
        photographer?: string;
        license?: string;
        photographer_url?: string;
      }
    | undefined;
  const credit = metadata?.attribution || metadata?.photographer;
  const source = metadata?.photographer_url;
  const lead = index === 0;
  return (
    <article
      data-testid="places-feature"
      className={cn(
        'group relative flex min-w-0 flex-col overflow-hidden rounded-panel transition-transform duration-normal hover:-translate-y-0.5 motion-reduce:transform-none',
        lead ? 'bg-track-pink text-track-ring lg:col-span-7 lg:row-span-2' : 'lg:col-span-5',
        index === 1 && 'bg-track-ring text-white',
        index === 2 && 'bg-track-blue text-track-ring',
      )}
    >
      {photo.url && (
        <figure className="m-0 hidden has-[img]:block">
          <Image
            src={photo.url}
            alt={metadata?.alt || country.name}
            aspect="auto"
            frameClassName={
              lead ? 'aspect-[16/7] lg:aspect-[16/5]' : 'aspect-[16/7] lg:aspect-[16/3]'
            }
            objectPosition="50% 35%"
            rounded="none"
            referrerPolicy="no-referrer"
            priority={lead}
            collapseWhenMissing
            sizes={lead ? '(min-width: 1024px) 58vw, 92vw' : '(min-width: 1024px) 42vw, 92vw'}
            widths={[400, 800, 1200]}
          />
          {(credit || metadata?.license) && (
            <figcaption className="relative z-10 px-6 text-2xs md:px-8">
              {source && /^https:\/\//i.test(source) ? (
                <a
                  href={source}
                  className="inline-flex min-h-6 items-center underline underline-offset-2"
                >
                  <ImageCredit
                    attribution={credit}
                    license={metadata?.license}
                    className="text-current"
                  />
                </a>
              ) : (
                <ImageCredit
                  attribution={credit}
                  license={metadata?.license}
                  className="text-current"
                />
              )}
            </figcaption>
          )}
        </figure>
      )}
      <div
        className={cn(
          'flex-1',
          lead
            ? 'space-y-2 px-6 py-4 md:px-8'
            : 'flex flex-wrap items-center justify-between gap-4 px-6 py-2',
        )}
      >
        <h2
          className={cn(
            'm-0 min-w-0 break-words font-display leading-tight',
            lead ? 'text-display md:text-hero' : 'text-headline 2xl:text-display',
          )}
        >
          {country.name}
        </h2>
        <div className="space-y-2 text-13">
          <p>{t('knowledge.places.featureDescription', 'Cities and queer villages.')}</p>
          <span className="inline-flex min-h-11 items-center gap-4 font-bold underline underline-offset-4">
            {t('knowledge.places.countryGuide', 'Country guide')}
            <ArrowRight size={18} aria-hidden="true" />
          </span>
        </div>
      </div>
      <LocalizedLink
        to={`/country/${encodeURIComponent(country.slug || country.id)}`}
        aria-label={`${country.name}: ${t('knowledge.places.countryGuide', 'Country guide')}`}
        className="absolute inset-0 rounded-panel no-underline focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-current"
      />
    </article>
  );
}

function MagazineLoading() {
  return (
    <div aria-hidden="true" className="mb-10 space-y-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {[0, 1, 2].map((index) => (
          <div
            key={index}
            className={cn(
              'overflow-hidden rounded-panel bg-card',
              index === 0 ? 'lg:col-span-7 lg:row-span-2' : 'lg:col-span-5',
            )}
          >
            <Skeleton
              className={cn(
                'rounded-none',
                index === 0 ? 'aspect-[16/7] lg:aspect-[16/5]' : 'aspect-[16/7] lg:aspect-[16/3]',
              )}
            />
            <div className="h-6" />
            <div className={cn('space-y-2 px-6', index === 0 ? 'py-4 md:px-8' : 'py-2')}>
              <Skeleton className={index === 0 ? 'h-14 w-2/3 md:h-20' : 'h-14 w-2/3'} />
              <Skeleton className="h-4 w-1/2" />
              <div className="h-11" />
            </div>
          </div>
        ))}
      </div>
      <Skeleton className="h-40 rounded-panel md:h-20" />
    </div>
  );
}

function PlacesMagazine({
  data,
  citiesPending = false,
}: {
  data: KnowledgePlacesData;
  citiesPending?: boolean;
}) {
  const { t } = useTranslation();
  const countries = ['germany', 'mexico', 'switzerland']
    .map((slug) => data.countries.find((place) => place.slug === slug))
    .filter((place): place is KnowledgePlace => Boolean(place));
  const cities = [
    'berlin',
    'cologne',
    'hamburg',
    'mexico-city',
    'puerto-vallarta',
    'zurich',
    'geneva',
  ]
    .map((slug) => data.cities.find((place) => place.slug === slug))
    .filter((place): place is KnowledgePlace => Boolean(place));
  if (!countries.length) return null;
  return (
    <section
      aria-label={t('knowledge.places.featuredPlaces', 'Featured places')}
      className="mb-10 space-y-4"
    >
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {countries.map((country, index) => (
          <MagazineFeature key={country.id} country={country} index={index} />
        ))}
      </div>
      {(cities.length > 0 || citiesPending) && (
        <nav
          aria-label={t('knowledge.places.featuredCities', 'Featured cities')}
          className="flex flex-wrap items-center justify-between gap-x-8 gap-y-2 rounded-panel bg-track-yellow p-4 text-track-ring md:px-8"
        >
          <h2 className="m-0 font-display text-headline leading-tight">
            {t('knowledge.places.citiesCommunities', 'Cities, communities, queer villages')}
          </h2>
          {citiesPending ? (
            <Skeleton aria-hidden="true" className="h-11 w-1/3" />
          ) : (
            <ul className="m-0 flex list-none flex-wrap gap-x-6 gap-y-1 p-0 text-13 font-bold">
              {cities.map((city) => (
                <li key={city.id}>
                  <PlaceLink place={city} kind="city" />
                </li>
              ))}
            </ul>
          )}
        </nav>
      )}
    </section>
  );
}

function CountryAtlas({ group, query }: { group: CountryGroup; query: string }) {
  const { t } = useTranslation();
  const [cityLimit, setCityLimit] = useState(36);
  const [showAllVillages, setShowAllVillages] = useState(false);
  const countryName =
    group.place.name || t('knowledge.places.unassignedCountry', 'Country not recorded');
  const photo = resolveEntityImage('country', group.place);
  const villages = [
    ...group.villages.map((place) => ({ place, city: null })),
    ...group.cities.flatMap((city) => city.villages.map((place) => ({ place, city: city.place }))),
  ];
  const villagePhotoIds = villages.map(({ place }) => place.id);
  const cityPhotoIds = group.cities.map(({ place }) => place.id);
  return (
    <section aria-labelledby="atlas-country-heading" className="min-w-0 space-y-10">
      <div
        className={cn(
          'grid gap-8 rounded-container bg-card p-6 md:p-8',
          photo.url && 'has-[img]:xl:grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)] xl:items-center',
        )}
      >
        <div className="min-w-0">
          <nav
            aria-label={t('knowledge.places.breadcrumb', 'Place hierarchy')}
            className="mb-4 flex flex-wrap items-center gap-2 text-13 text-muted-foreground"
          >
            <LocalizedLink
              to="/knowledge/places"
              className="inline-flex min-h-11 items-center underline underline-offset-4"
            >
              {t('knowledge.places.world', 'World')}
            </LocalizedLink>
            {group.place.continents && (
              <>
                <ChevronRight aria-hidden="true" size={14} />
                <LocalizedLink
                  to={`/knowledge/places?${new URLSearchParams({ continent: group.place.continents.code })}`}
                  className="inline-flex min-h-11 items-center underline underline-offset-4"
                >
                  {t(
                    `knowledge.places.continents.${group.place.continents.code}`,
                    group.place.continents.name,
                  )}
                </LocalizedLink>
              </>
            )}
            <ChevronRight aria-hidden="true" size={14} />
            <span aria-current="page">{countryName}</span>
          </nav>
          <h2
            id="atlas-country-heading"
            className="break-words font-display text-headline leading-tight md:text-display"
          >
            {countryName}
          </h2>
          <p className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-13 text-muted-foreground">
            <span>
              {t('knowledge.places.cityCount', {
                count: group.cities.length,
                defaultValue: 'Cities: {{count}}',
              })}
            </span>
            <span>
              {t('knowledge.places.villageCount', {
                count: villageCount(group),
                defaultValue: 'Villages: {{count}}',
              })}
            </span>
          </p>
          {query && (
            <p className="mt-4 text-body">
              {t('knowledge.places.resultsFor', { query, defaultValue: 'Results for “{{query}}”' })}
            </p>
          )}
          {group.place.id !== 'unassigned' && (
            <LocalizedLink
              to={`/country/${encodeURIComponent(group.place.slug || group.place.id)}`}
              className="mt-6 inline-flex min-h-11 items-center gap-4 text-13 font-bold underline underline-offset-4"
            >
              {t('knowledge.places.countryGuide', 'Country guide')}
              <ArrowRight size={16} aria-hidden="true" />
            </LocalizedLink>
          )}
        </div>
        {photo.url && (
          <DestinationPhoto
            src={photo.url}
            name={countryName}
            metadata={photo.metadata}
            collapseWhenMissing
          />
        )}
      </div>

      {villages.length > 0 && (
        <section aria-labelledby="atlas-villages-heading">
          <div className="mb-6 flex flex-wrap items-center gap-4">
            <h3 id="atlas-villages-heading" className="font-display text-headline">
              {t('knowledge.places.queerVillages', 'Queer villages')}
            </h3>
            <span className="text-13 text-muted-foreground">
              {villages.length.toLocaleString()}
            </span>
            <span aria-hidden="true" className="h-px min-w-4 flex-1 bg-track-pink" />
            {villages.length > 6 && (
              <Button
                variant="ghost"
                onClick={() => setShowAllVillages(!showAllVillages)}
                aria-expanded={showAllVillages}
                aria-controls="atlas-village-grid"
              >
                {showAllVillages
                  ? t('knowledge.places.showFewer', 'Show fewer')
                  : t('knowledge.places.allVillages', 'View all villages')}
              </Button>
            )}
          </div>
          <ul
            id="atlas-village-grid"
            className="m-0 grid list-none grid-cols-2 gap-4 p-0 xl:grid-cols-4"
          >
            {(showAllVillages ? villages : villages.slice(0, 6)).map(({ place, city }, index) => (
              <PlaceBento
                key={place.id}
                place={place}
                kind="village"
                index={index}
                parent={city?.name || t('knowledge.places.unassignedCity', 'City not recorded')}
                photoIds={getPlacePhotoBatch(villagePhotoIds, index)}
              />
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="atlas-cities-heading">
        <div className="mb-6 flex flex-wrap items-center gap-4">
          <h3 id="atlas-cities-heading" className="font-display text-headline">
            {t('knowledge.places.citiesAZ', 'Cities, A–Z')}
          </h3>
          <span aria-hidden="true" className="h-px min-w-4 flex-1 bg-track-yellow" />
          <span className="text-13 tabular-nums text-muted-foreground">
            {group.cities.length.toLocaleString()}
          </span>
        </div>
        {group.cities.length > 0 ? (
          <>
            <ul className="m-0 grid list-none grid-cols-2 gap-4 p-0 xl:grid-cols-3">
              {group.cities.slice(0, cityLimit).map((city, index) => (
                <PlaceBento
                  key={city.place.id}
                  place={city.place}
                  kind="city"
                  index={index}
                  parent={city.place.region_name}
                  villages={city.villages}
                  photoIds={getPlacePhotoBatch(cityPhotoIds, index)}
                />
              ))}
            </ul>
            {group.cities.length > cityLimit && (
              <Button
                variant="outline"
                className="mt-8"
                onClick={() => setCityLimit(cityLimit + 36)}
              >
                {t('knowledge.places.showMore', 'Show more cities')}
                <span className="ml-2 text-muted-foreground">
                  {cityLimit.toLocaleString()} / {group.cities.length.toLocaleString()}
                </span>
              </Button>
            )}
          </>
        ) : (
          <p className="text-body text-muted-foreground">
            {t('knowledge.places.noCities', 'No cities recorded for this country yet.')}
          </p>
        )}
      </section>
    </section>
  );
}

export default function KnowledgePlaces() {
  const { t, i18n } = useTranslation();
  const language = i18n.language;
  const [params, setParams] = useSearchParams();
  const [countrySearch, setCountrySearch] = useState('');
  const countryList = useRef<HTMLDivElement>(null);
  const directoryHeading = useRef<HTMLHeadingElement>(null);
  const continentList = useRef<HTMLElement>(null);
  const query = params.get('q') ?? '';
  const places = useKnowledgePlaces();
  const countryPreview = useKnowledgeCountries();
  const groups = useMemo(
    () => (places.data ? groupKnowledgePlaces(places.data, query, language) : []),
    [places.data, query, language],
  );
  const continents = useMemo(() => {
    const entries = new Map<string, { code: string; name: string }>();
    for (const place of places.data?.countries ?? [])
      if (place.continents) entries.set(place.continents.code, place.continents);
    return [...entries.values()].sort((a, b) => a.name.localeCompare(b.name, language));
  }, [places.data, language]);
  const continent = continents.some((item) => item.code === params.get('continent'))
    ? params.get('continent')
    : null;
  const filteredGroups = groups.filter(
    (group) => !continent || group.place.continents?.code === continent,
  );
  const selected =
    filteredGroups.find(
      (group) => (group.place.slug || group.place.id) === params.get('country'),
    ) ??
    (query.trim()
      ? filteredGroups[0]
      : [...filteredGroups].sort((a, b) => villageCount(b) - villageCount(a))[0]);
  const visibleCountries = filteredGroups.filter((group) =>
    normalize(
      group.place.name || t('knowledge.places.unassignedCountry', 'Country not recorded'),
    ).includes(normalize(countrySearch.trim())),
  );
  const countryName = (place: KnowledgePlace) =>
    place.name || t('knowledge.places.unassignedCountry', 'Country not recorded');
  useEffect(() => {
    const list = countryList.current;
    const active = list?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!list || !active) return;
    if (
      active.offsetTop < list.scrollTop ||
      active.offsetTop + active.offsetHeight > list.scrollTop + list.clientHeight
    )
      list.scrollTop = active.offsetTop;
  }, [selected?.place.id, countrySearch]);
  useEffect(() => {
    const list = continentList.current;
    if (!list) return;
    const revealActive = () => {
      const active = list.querySelector<HTMLElement>('[aria-pressed="true"]');
      if (!active) return;
      const bounds = list.getBoundingClientRect();
      const item = active.getBoundingClientRect();
      if (item.right > bounds.right - 4) list.scrollLeft += item.right - bounds.right + 4;
      else if (item.left < bounds.left + 4) list.scrollLeft -= bounds.left + 4 - item.left;
    };
    revealActive();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(revealActive);
    observer.observe(list);
    return () => observer.disconnect();
  }, [continent, continents.length]);
  const showCountryDetails = Boolean(query.trim() || params.get('country'));
  const showMagazine = !showCountryDetails && !continent;
  const magazineData =
    places.data ??
    (countryPreview.data
      ? { countries: countryPreview.data, cities: [], villages: [] }
      : undefined);
  const focusDirectory = () => {
    requestAnimationFrame(() => {
      directoryHeading.current?.focus({ preventScroll: true });
      directoryHeading.current?.scrollIntoView?.({ block: 'start' });
    });
  };
  const selectCountry = (value: string) => {
    const next = new URLSearchParams(params);
    next.set('country', value);
    setParams(next);
    focusDirectory();
  };
  const description = t(
    'knowledge.sections.places.description',
    'Countries, cities and queer villages, organized by location.',
  );
  useMeta({
    title: t('knowledge.sections.places.label', 'Places'),
    description,
    canonicalPath: '/knowledge/places',
  });
  return (
    <>
      <KnowledgeHeader
        section="places"
        intro={
          <div className="grid items-start gap-4 lg:grid-cols-2">
            <div className="knowledge-overview-tile flex min-w-0 flex-wrap items-end gap-x-6 gap-y-4 rounded-panel bg-track-pink p-4 text-track-ring md:p-8">
              <h1 className="font-display text-headline leading-tight sm:text-display md:text-hero">
                {t('knowledge.sections.places.label', 'Places')}
              </h1>
              <p className="max-w-reading flex-1 basis-64 pb-1 text-body leading-relaxed">
                {description}
              </p>
            </div>
            <div className="knowledge-section-search knowledge-overview-tile min-w-0 rounded-panel bg-track-blue p-4 text-track-ring md:p-8">
              <label htmlFor="places-search" className="mb-2 block text-13 font-bold">
                {t('knowledge.places.search', 'Search countries, cities and villages')}
              </label>
              <div className="flex flex-wrap items-center gap-4">
                <div className="relative min-w-0 flex-1 basis-64">
                  <Search
                    aria-hidden="true"
                    size={20}
                    className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-track-ring"
                  />
                  <Input
                    id="places-search"
                    type="search"
                    className="min-h-12 pl-12"
                    value={query}
                    onChange={(event) => {
                      const next = new URLSearchParams(params);
                      if (event.target.value) next.set('q', event.target.value);
                      else next.delete('q');
                      next.delete('country');
                      next.delete('continent');
                      setCountrySearch('');
                      setParams(next, { replace: true });
                    }}
                  />
                </div>
                <a
                  href="#places-directory"
                  className="inline-flex min-h-11 items-center gap-4 text-13 font-bold underline underline-offset-4"
                >
                  {t('knowledge.places.browseAll', 'Browse all places')}
                  <ArrowRight size={18} aria-hidden="true" />
                </a>
              </div>
            </div>
          </div>
        }
      />
      <PageContainer className="pt-4 md:pt-4">
        {showMagazine && !magazineData && places.isPending && <MagazineLoading />}
        {showMagazine && magazineData && (
          <PlacesMagazine data={magazineData} citiesPending={places.isPending} />
        )}
        <section aria-labelledby="places-directory" className="min-w-0">
          <div className="mb-8 grid items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <div className="min-w-0 space-y-4">
              <h2 className="font-display text-headline md:text-display">
                {t('knowledge.places.browseContinent', 'Browse by continent')}
              </h2>
              <nav
                ref={continentList}
                aria-label={t('knowledge.places.continentFilter', 'Filter by continent')}
                className="flex gap-2 overflow-x-auto pb-2 sm:flex-wrap"
              >
                {[{ code: '', name: t('knowledge.places.world', 'World') }, ...continents].map(
                  (item) => (
                    <Button
                      key={item.code}
                      className={cn(
                        'shrink-0',
                        continent !== (item.code || null) &&
                          'bg-track-green text-track-ring hover:bg-track-green/80',
                      )}
                      variant={continent === (item.code || null) ? 'default' : 'ghost'}
                      aria-pressed={continent === (item.code || null)}
                      onClick={() => {
                        const next = new URLSearchParams(params);
                        if (item.code) next.set('continent', item.code);
                        else next.delete('continent');
                        next.delete('country');
                        setCountrySearch('');
                        setParams(next);
                        focusDirectory();
                      }}
                    >
                      {item.code
                        ? t(`knowledge.places.continents.${item.code}`, item.name)
                        : item.name}
                    </Button>
                  ),
                )}
              </nav>
            </div>
            <div className="min-w-0 space-y-2 rounded-panel bg-card p-4">
              <h2
                id="places-directory"
                ref={directoryHeading}
                tabIndex={-1}
                className="scroll-mt-32 font-display text-headline outline-none"
              >
                {t('knowledge.places.directory', 'Complete directory')}
              </h2>
              {!places.isPending && !places.isError && (
                <p
                  role="status"
                  className="flex flex-wrap gap-x-4 gap-y-2 text-13 text-muted-foreground"
                >
                  <span>
                    {t('knowledge.places.countryCount', {
                      count: filteredGroups.filter((g) => g.place.id !== 'unassigned').length,
                      defaultValue: 'Countries: {{count}}',
                    })}
                  </span>
                  <span>
                    {t('knowledge.places.cityCount', {
                      count: filteredGroups.reduce((sum, g) => sum + g.cities.length, 0),
                      defaultValue: 'Cities: {{count}}',
                    })}
                  </span>
                  <span>
                    {t('knowledge.places.villageCount', {
                      count: filteredGroups.reduce((sum, g) => sum + villageCount(g), 0),
                      defaultValue: 'Villages: {{count}}',
                    })}
                  </span>
                </p>
              )}
              {!showCountryDetails && (
                <div>
                  <label htmlFor="directory-country-search" className="sr-only">
                    {t('knowledge.places.filterCountries', 'Filter countries')}
                  </label>
                  <Input
                    id="directory-country-search"
                    type="search"
                    value={countrySearch}
                    onChange={(event) => setCountrySearch(event.target.value)}
                    placeholder={t('knowledge.places.filterCountries', 'Filter countries')}
                  />
                </div>
              )}
            </div>
          </div>
          {places.isPending ? (
            <p role="status" className="py-8">
              {t('common.loading', 'Loading…')}
            </p>
          ) : places.isError ? (
            <div role="alert" className="space-y-4 py-8">
              <p>{t('knowledge.places.error', 'Places could not be loaded.')}</p>
              <Button variant="outline" onClick={() => void places.refetch()}>
                {t('common.retry', 'Try again')}
              </Button>
            </div>
          ) : selected && !showCountryDetails ? (
            <CountryCatalogue
              key={continent || 'world'}
              groups={visibleCountries}
              searching={Boolean(countrySearch.trim())}
              onSelect={selectCountry}
            />
          ) : selected ? (
            <div
              className={cn(
                'grid items-start gap-8',
                showCountryDetails && 'lg:grid-cols-[17rem_minmax(0,1fr)] lg:gap-10',
              )}
            >
              <aside
                className={cn(
                  'min-w-0 self-start rounded-panel bg-card p-4 md:p-6',
                  showCountryDetails && ['hidden lg:sticky lg:block', STICKY_UNDER_HEADER],
                )}
                aria-label={t('knowledge.places.countryIndex', 'Country index')}
              >
                <h3 className="mb-4 px-2 text-title font-bold">
                  {t('knowledge.places.countryIndex', 'Country index')}{' '}
                  <span className="ml-2 text-13 font-normal tabular-nums text-muted-foreground">
                    {filteredGroups.length}
                  </span>
                </h3>
                {showCountryDetails && (
                  <>
                    <label htmlFor="atlas-country-search" className="sr-only">
                      {t('knowledge.places.filterCountries', 'Filter countries')}
                    </label>
                    <Input
                      id="atlas-country-search"
                      type="search"
                      value={countrySearch}
                      onChange={(event) => setCountrySearch(event.target.value)}
                      placeholder={t('knowledge.places.filterCountries', 'Filter countries')}
                      className="mb-4"
                    />
                  </>
                )}
                <div
                  ref={countryList}
                  className={cn(
                    'relative',
                    showCountryDetails && 'max-h-[60dvh] overflow-y-auto overscroll-contain',
                  )}
                >
                  {visibleCountries.length ? (
                    <ul
                      className={cn(
                        'm-0 list-none p-0',
                        showCountryDetails
                          ? 'space-y-0.5'
                          : 'grid gap-x-8 gap-y-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4',
                      )}
                    >
                      {visibleCountries.map((group) => (
                        <li key={group.place.id}>
                          <button
                            type="button"
                            onClick={() => selectCountry(group.place.slug || group.place.id)}
                            aria-current={
                              showCountryDetails && selected.place.id === group.place.id
                                ? 'true'
                                : undefined
                            }
                            className={cn(
                              'flex min-h-11 w-full items-center justify-between gap-4 rounded-element px-4 py-2 text-left text-13 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2',
                              showCountryDetails && selected.place.id === group.place.id
                                ? 'bg-foreground font-bold text-background'
                                : 'hover:bg-muted',
                            )}
                          >
                            <span className="min-w-0 break-words">{countryName(group.place)}</span>
                            <ChevronRight aria-hidden="true" size={16} className="shrink-0" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="px-2 py-4 text-13 text-muted-foreground">
                      {t('knowledge.places.empty', 'No places match your search.')}
                    </p>
                  )}
                </div>
              </aside>
              {showCountryDetails && (
                <div className="lg:hidden">
                  <label htmlFor="atlas-country-select" className="mb-2 block text-13 font-bold">
                    {t('knowledge.places.chooseCountry', 'Choose a country')}
                  </label>
                  <select
                    id="atlas-country-select"
                    value={selected.place.slug || selected.place.id}
                    onChange={(event) => selectCountry(event.target.value)}
                    className="min-h-12 w-full rounded-element border border-input bg-card px-4 text-body focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
                  >
                    {filteredGroups.map((group) => (
                      <option key={group.place.id} value={group.place.slug || group.place.id}>
                        {countryName(group.place)}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {showCountryDetails && (
                <CountryAtlas
                  key={`${selected.place.id}:${query}`}
                  group={selected}
                  query={query}
                />
              )}
            </div>
          ) : (
            <p className="py-8">{t('knowledge.places.empty', 'No places match your search.')}</p>
          )}
        </section>
        <p className="mt-12 max-w-reading text-13 leading-relaxed text-muted-foreground">
          {t(
            'knowledge.places.scope',
            'Places recorded in Queer Guide. Villages include queer neighborhoods and districts.',
          )}
        </p>
      </PageContainer>
    </>
  );
}
