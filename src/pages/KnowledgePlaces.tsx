import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { ArrowRight, ChevronRight, Search } from '@/components/icons';
import { KnowledgeHeader } from '@/components/knowledge/KnowledgeHeader';
import { PageContainer, STICKY_UNDER_HEADER } from '@/components/layout/PageContainer';
import { DestinationPhoto } from '@/components/geo/DestinationPhoto';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  useKnowledgePlaces,
  type KnowledgePlace,
  type KnowledgePlacesData,
} from '@/hooks/useKnowledgePlaces';
import { useMeta } from '@/hooks/useMeta';
import { resolveEntityImage } from '@/lib/images/resolveEntityImage';
import { cn } from '@/lib/utils';

interface CityGroup {
  place: KnowledgePlace;
  villages: KnowledgePlace[];
}
interface CountryGroup {
  place: KnowledgePlace;
  cities: CityGroup[];
  villages: KnowledgePlace[];
}
const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLocaleLowerCase();

export function groupKnowledgePlaces(data: KnowledgePlacesData, query: string, locale: string) {
  const compare = (a: KnowledgePlace, b: KnowledgePlace) => a.name.localeCompare(b.name, locale);
  const countries = new Map<string, CountryGroup>(
    data.countries.map((place) => [place.id, { place, cities: [], villages: [] }]),
  );
  const cities = new Map<string, CityGroup>();
  const unknown: CountryGroup = {
    place: { id: 'unassigned', name: '', slug: '' },
    cities: [],
    villages: [],
  };
  for (const place of data.cities) {
    const city = { place, villages: [] };
    cities.set(place.id, city);
    (countries.get(place.country_id ?? '') ?? unknown).cities.push(city);
  }
  for (const village of data.villages) {
    const city = cities.get(village.city_id ?? '');
    if (city) city.villages.push(village);
    else (countries.get(village.country_id ?? '') ?? unknown).villages.push(village);
  }
  const needle = normalize(query.trim());
  const matches = (place: KnowledgePlace) => normalize(place.name).includes(needle);
  const groups = [...countries.values()].sort((a, b) => compare(a.place, b.place));
  if (unknown.cities.length || unknown.villages.length) groups.push(unknown);
  return groups
    .map((country) => {
      const countryMatches =
        !needle || (country.place.id !== 'unassigned' && matches(country.place));
      return {
        ...country,
        cities: country.cities
          .map((city) => ({
            ...city,
            villages: city.villages
              .filter((v) => countryMatches || matches(city.place) || matches(v))
              .sort(compare),
          }))
          .filter((city) => countryMatches || matches(city.place) || city.villages.length > 0)
          .sort((a, b) => compare(a.place, b.place)),
        villages: country.villages.filter((v) => countryMatches || matches(v)).sort(compare),
        matches: countryMatches,
      };
    })
    .filter((country) => country.matches || country.cities.length || country.villages.length);
}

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
          <div className="mb-6 flex flex-wrap items-baseline justify-between gap-4">
            <h3 id="atlas-villages-heading" className="font-display text-headline">
              {t('knowledge.places.queerVillages', 'Queer villages')}
            </h3>
            {villages.length > 6 && (
              <Button
                variant="ghost"
                onClick={() => setShowAllVillages(!showAllVillages)}
                aria-expanded={showAllVillages}
              >
                {showAllVillages
                  ? t('knowledge.places.showFewer', 'Show fewer')
                  : t('knowledge.places.allVillages', 'View all villages')}
              </Button>
            )}
          </div>
          <ul className="m-0 grid list-none gap-x-8 gap-y-4 p-0 sm:grid-cols-2 xl:grid-cols-3">
            {(showAllVillages ? villages : villages.slice(0, 6)).map(({ place, city }) => (
              <li key={place.id} className="min-w-0 rounded-element bg-muted/60 px-4 py-2">
                <div className="font-bold">
                  <PlaceLink place={place} kind="village" />
                </div>
                <p className="pb-2 text-13 text-muted-foreground">
                  {city?.name || t('knowledge.places.unassignedCity', 'City not recorded')}
                </p>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="atlas-cities-heading">
        <div className="mb-6 flex items-baseline justify-between gap-4">
          <h3 id="atlas-cities-heading" className="font-display text-headline">
            {t('knowledge.places.citiesAZ', 'Cities, A–Z')}
          </h3>
          <span className="text-13 tabular-nums text-muted-foreground">
            {group.cities.length.toLocaleString()}
          </span>
        </div>
        {group.cities.length > 0 ? (
          <>
            <ul className="m-0 grid list-none gap-x-8 gap-y-6 p-0 sm:grid-cols-2 xl:grid-cols-3">
              {group.cities.slice(0, cityLimit).map((city) => (
                <li key={city.place.id} className="min-w-0 py-2">
                  <h4 className="text-title font-bold leading-snug">
                    <PlaceLink place={city.place} kind="city" />
                  </h4>
                  {city.place.region_name && (
                    <p className="mt-0.5 text-13 text-muted-foreground">{city.place.region_name}</p>
                  )}
                  {city.villages.length > 0 && (
                    <ul className="m-0 mt-2 list-none p-0 text-13 text-muted-foreground">
                      {city.villages.map((village) => (
                        <li key={village.id}>
                          <PlaceLink place={village} kind="village" />
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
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
  const continentList = useRef<HTMLElement>(null);
  const query = params.get('q') ?? '';
  const places = useKnowledgePlaces();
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
  const selectCountry = (value: string) => {
    const next = new URLSearchParams(params);
    next.set('country', value);
    setParams(next);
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
          <div className="grid items-end gap-6 lg:grid-cols-2 lg:gap-12">
            <div>
              <h1 className="font-display text-headline leading-tight md:text-display">
                {t('knowledge.sections.places.label', 'Places')}
              </h1>
              <p className="mt-4 max-w-reading text-body-lg leading-relaxed text-muted-foreground">
                {description}
              </p>
            </div>
            <div>
              <label htmlFor="places-search" className="mb-2 block text-13 font-bold">
                {t('knowledge.places.search', 'Search countries, cities and villages')}
              </label>
              <div className="relative">
                <Search
                  aria-hidden="true"
                  size={20}
                  className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground"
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
            </div>
          </div>
        }
      />
      <PageContainer className="pt-6 md:pt-8">
        <div className="mb-8 space-y-4">
          <nav
            ref={continentList}
            aria-label={t('knowledge.places.continentFilter', 'Filter by continent')}
            className="flex gap-2 overflow-x-auto pb-2 sm:flex-wrap"
          >
            {[{ code: '', name: t('knowledge.places.world', 'World') }, ...continents].map(
              (item) => (
                <Button
                  key={item.code}
                  className="shrink-0"
                  variant={continent === (item.code || null) ? 'default' : 'ghost'}
                  aria-pressed={continent === (item.code || null)}
                  onClick={() => {
                    const next = new URLSearchParams(params);
                    if (item.code) next.set('continent', item.code);
                    else next.delete('continent');
                    next.delete('country');
                    setCountrySearch('');
                    setParams(next);
                  }}
                >
                  {item.code ? t(`knowledge.places.continents.${item.code}`, item.name) : item.name}
                </Button>
              ),
            )}
          </nav>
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
        ) : selected ? (
          <div className="grid items-start gap-8 lg:grid-cols-[17rem_minmax(0,1fr)] lg:gap-10">
            <aside
              className={cn(
                'hidden min-w-0 self-start rounded-container bg-card p-4 lg:sticky lg:block',
                STICKY_UNDER_HEADER,
              )}
              aria-label={t('knowledge.places.countryIndex', 'Country index')}
            >
              <h2 className="mb-4 px-2 text-title font-bold">
                {t('knowledge.places.countryIndex', 'Country index')}{' '}
                <span className="ml-2 text-13 font-normal tabular-nums text-muted-foreground">
                  {filteredGroups.length}
                </span>
              </h2>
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
              <div
                ref={countryList}
                className="relative max-h-[60dvh] overflow-y-auto overscroll-contain"
              >
                {visibleCountries.length ? (
                  <ul className="m-0 list-none space-y-0.5 p-0">
                    {visibleCountries.map((group) => (
                      <li key={group.place.id}>
                        <button
                          type="button"
                          onClick={() => selectCountry(group.place.slug || group.place.id)}
                          aria-current={selected.place.id === group.place.id ? 'true' : undefined}
                          className={cn(
                            'flex min-h-11 w-full items-center justify-between gap-4 rounded-element px-4 py-2 text-left text-13 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2',
                            selected.place.id === group.place.id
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
            <CountryAtlas key={`${selected.place.id}:${query}`} group={selected} query={query} />
          </div>
        ) : (
          <p className="py-8">{t('knowledge.places.empty', 'No places match your search.')}</p>
        )}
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
