import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { KnowledgeHeader } from '@/components/knowledge/KnowledgeHeader';
import { PageContainer } from '@/components/layout/PageContainer';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  useKnowledgePlaces,
  type KnowledgePlace,
  type KnowledgePlacesData,
} from '@/hooks/useKnowledgePlaces';
import { useMeta } from '@/hooks/useMeta';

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
      className="inline-flex min-h-11 items-center py-2 underline underline-offset-4"
      to={`/${kind === 'village' ? 'villages' : kind}/${encodeURIComponent(place.slug || place.id)}`}
    >
      {place.name}
    </LocalizedLink>
  );
}

function CountryPlaces({ group, searching }: { group: CountryGroup; searching: boolean }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [limit, setLimit] = useState(100);
  const villageCount =
    group.villages.length + group.cities.reduce((sum, city) => sum + city.villages.length, 0);
  return (
    <section className="border-b border-border-hairline py-4">
      <div className="flex flex-wrap items-center justify-between gap-x-6">
        <h3 className="text-title font-bold">
          {group.place.id === 'unassigned' ? (
            t('knowledge.places.unassignedCountry', 'Country not recorded')
          ) : (
            <PlaceLink place={group.place} kind="country" />
          )}
        </h3>
        <p className="text-13 text-muted-foreground">
          {t('knowledge.places.cityCount', {
            count: group.cities.length,
            defaultValue: '{{count}} cities',
          })}{' '}
          ·{' '}
          {t('knowledge.places.villageCount', {
            count: villageCount,
            defaultValue: '{{count}} villages',
          })}
        </p>
      </div>
      {(group.cities.length > 0 || group.villages.length > 0) && (
        <details open={searching || open} onToggle={(event) => setOpen(event.currentTarget.open)}>
          <summary className="min-h-11 cursor-pointer py-4 text-13 font-bold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">
            {t('knowledge.places.browseCountry', 'Browse cities and villages')}
          </summary>
          {(searching || open) && (
            <div className="pl-4 md:pl-8">
              <ul className="m-0 list-none divide-y divide-border-hairline p-0">
                {group.cities.slice(0, limit).map((city) => (
                  <li key={city.place.id} className="py-2">
                    <h4 className="font-bold">
                      <PlaceLink place={city.place} kind="city" />
                    </h4>
                    {city.villages.length > 0 && (
                      <ul className="m-0 list-none p-0 pl-4 text-body text-muted-foreground">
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
              {group.cities.length > limit && (
                <Button variant="outline" className="my-4" onClick={() => setLimit(limit + 100)}>
                  {t('knowledge.places.showMore', 'Show more cities')}
                </Button>
              )}
              {group.villages.length > 0 && (
                <div className="py-4">
                  <h4 className="font-bold">
                    {t('knowledge.places.unassignedCity', 'City not recorded')}
                  </h4>
                  <ul className="m-0 list-none p-0">
                    {group.villages.map((village) => (
                      <li key={village.id}>
                        <PlaceLink place={village} kind="village" />
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </details>
      )}
    </section>
  );
}

export default function KnowledgePlaces() {
  const { t, i18n } = useTranslation();
  const [params, setParams] = useSearchParams();
  const query = params.get('q') ?? '';
  const places = useKnowledgePlaces();
  const groups = useMemo(
    () => (places.data ? groupKnowledgePlaces(places.data, query, i18n.language) : []),
    [places.data, query, i18n.language],
  );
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
        title={t('knowledge.sections.places.label', 'Places')}
        lede={description}
      />
      <PageContainer>
        <label htmlFor="places-search" className="mb-2 block font-bold">
          {t('knowledge.places.search', 'Search countries, cities and villages')}
        </label>
        <Input
          id="places-search"
          type="search"
          className="max-w-reading"
          value={query}
          onChange={(event) => {
            const next = new URLSearchParams(params);
            if (event.target.value) next.set('q', event.target.value);
            else next.delete('q');
            setParams(next, { replace: true });
          }}
        />
        <p className="mt-4 max-w-reading text-body text-muted-foreground">
          {t(
            'knowledge.places.scope',
            'Places recorded in Queer Guide. Villages include queer neighborhoods and districts.',
          )}
        </p>
        {places.isPending ? (
          <p role="status" className="mt-8">
            {t('common.loading', 'Loading…')}
          </p>
        ) : places.isError ? (
          <div role="alert" className="mt-8 space-y-4">
            <p>{t('knowledge.places.error', 'Places could not be loaded.')}</p>
            <Button variant="outline" onClick={() => void places.refetch()}>
              {t('common.retry', 'Try again')}
            </Button>
          </div>
        ) : (
          <>
            <h2 className="mt-8 text-headline font-bold">
              {t('knowledge.places.directory', 'Geographic directory')}
            </h2>
            <p role="status" className="mt-4 text-body text-muted-foreground">
              {t('knowledge.places.countryCount', {
                count: groups.filter((g) => g.place.id !== 'unassigned').length,
                defaultValue: '{{count}} countries',
              })}{' '}
              ·{' '}
              {t('knowledge.places.cityCount', {
                count: groups.reduce((sum, g) => sum + g.cities.length, 0),
                defaultValue: '{{count}} cities',
              })}{' '}
              ·{' '}
              {t('knowledge.places.villageCount', {
                count: groups.reduce(
                  (sum, g) =>
                    sum + g.villages.length + g.cities.reduce((n, c) => n + c.villages.length, 0),
                  0,
                ),
                defaultValue: '{{count}} villages',
              })}
            </p>
            {groups.length ? (
              <div className="mt-6">
                {groups.map((group) => (
                  <CountryPlaces
                    key={`${group.place.id}:${query}`}
                    group={group}
                    searching={Boolean(query.trim())}
                  />
                ))}
              </div>
            ) : (
              <p className="mt-8">{t('knowledge.places.empty', 'No places match your search.')}</p>
            )}
          </>
        )}
      </PageContainer>
    </>
  );
}
