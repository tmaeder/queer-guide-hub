import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { FactGrid, type Fact } from '@/components/transit/FactGrid';
import { WeatherForecast } from '@/components/weather/WeatherForecast';
import { GlossaryLinkedText } from '@/components/tags/GlossaryLinkedText';
import type { CityRelation } from './types';

export interface CityOverviewTabProps {
  city: CityRelation;
  /** False when the masthead lead already rendered `city.description` — the
   *  fallback on the 96.5% of cities without an `editorial_hook`. Rendering it
   *  here too printed the same paragraph twice on essentially every page. */
  showDescription?: boolean;
}

/**
 * "About the city" — the description plus the encyclopaedic facts the masthead
 * does not already carry.
 *
 * SIX blocks were deleted from this component in the subway rebuild, and the
 * reason is measurement, not taste. Against production `cities` (3,070 live
 * rows) these columns are populated at:
 *
 *   notable_landmarks 0.0%   demographics 0.0%   economy_sectors 0.0%
 *   best_time_to_visit 0.0%  local_customs 0.2%  climate_type 3.1%
 *
 * Each had a dedicated heading and chip cluster here, so on essentially every
 * city page they rendered nothing while the code implied a section existed.
 * Spec rule 2: "a module with no data does not render. No empty shells, no
 * coming soon, no zero states pretending to be content." Restore a block here
 * only when its column is actually filled — not because the field exists.
 *
 * `cost_of_living` is the one jsonb kept, and it renders EVERY key including
 * `scope` ("Country-level estimate, not city-specific"). That string is the
 * honesty guard: the value is derived from the country's GDP per capita, not
 * from city data, and cherry-picking `.band` would silently upgrade a
 * country-level estimate into a claim about this city.
 */
export function CityOverviewTab({ city, showDescription = true }: CityOverviewTabProps) {
  const { t } = useTranslation();

  const facts: Fact[] = [];
  // One Status line, ranked. A city-state (Berlin, Hamburg, Vienna) is both a
  // national and a regional capital; naming only the higher rank is not a loss,
  // because the regional half is carried by the "Capital of" row below.
  const civicStatus = city.is_capital
    ? t('cities.detail.about.capital', 'Capital city')
    : city.is_regional_capital
      ? t('cities.detail.about.regionalCapital', 'Regional capital')
      : city.is_major_city
        ? t('cities.detail.about.majorCity', 'Major city')
        : null;
  if (civicStatus)
    facts.push({ label: t('cities.detail.about.status', 'Status'), value: civicStatus });
  // The unit this city is the capital OF, which is the evidence for the flag.
  // Not the same field as Region: `region_name` is half-empty across the corpus
  // and on many capitals holds a numeric FIPS code rather than a name.
  if (city.is_regional_capital && city.capital_of_region)
    facts.push({
      label: t('cities.detail.about.capitalOfRegion', 'Capital of'),
      value: city.capital_of_region,
    });
  if (city.region_name)
    facts.push({ label: t('cities.detail.about.region', 'Region'), value: city.region_name });
  // Timezone is NOT repeated here — the head fact strip (`CityAtAGlance`)
  // already carries it, and a headline fact lives once.
  if (city.area_km2)
    facts.push({ label: t('cities.detail.about.area', 'Area'), value: `${city.area_km2} km²` });
  if (city.elevation_m)
    facts.push({
      label: t('cities.detail.about.elevation', 'Elevation'),
      value: `${city.elevation_m} m`,
    });
  if (city.postal_codes?.length)
    facts.push({
      label: t('cities.detail.about.postalCodes', 'Postal codes'),
      value: city.postal_codes.slice(0, 4).join(', '),
    });

  const costOfLiving: [string, unknown][] = city.cost_of_living
    ? Object.entries(city.cost_of_living)
    : [];
  const sisterCities: string[] = city.sister_cities ?? [];
  const rawSources: unknown =
    city.description === city.field_provenance?.description?.value
      ? city.field_provenance?.description?.source_urls
      : [];
  const sources = (Array.isArray(rawSources) ? rawSources : [])
    .filter(
      (url): url is string =>
        typeof url === 'string' && url.startsWith('https://') && URL.canParse(url),
    )
    .slice(0, 4);

  return (
    /* `gap-6`, not `gap-8`: this stack is a handful of short blocks (facts,
       cost of living, two chip lists, weather), so at 32px the gaps alone came
       to more height than any single block inside it. */
    <div className="flex flex-col gap-6">
      {showDescription && city.description && (
        <p className="max-w-reading text-body-lg leading-relaxed">
          <GlossaryLinkedText text={city.description} />
        </p>
      )}

      {sources.length > 0 && (
        <div className="text-sm text-muted-foreground">
          <h3 className="font-bold">
            {t('cities.detail.about.introductionSources', 'Introduction sources')}
          </h3>
          <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-2">
            {sources.map((url) => (
              <li key={url}>
                <a
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline underline-offset-4"
                >
                  {new URL(url).hostname}
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}

      <FactGrid facts={facts} variant="strip" />

      {costOfLiving.length > 0 && (
        <div>
          <h3 className="text-title font-bold">
            {t('cities.detail.about.costOfLiving', 'Cost of living')}
          </h3>
          <dl className="mt-2 bg-muted rounded-element">
            {costOfLiving.map(([key, value]) => (
              <div
                key={key}
                className="flex flex-wrap items-baseline justify-between gap-4 border-b border-border-hairline px-4 py-2 last:border-b-0"
              >
                <dt className="text-13 capitalize text-muted-foreground">
                  {key.replace(/_/g, ' ')}
                </dt>
                <dd className="m-0 text-13 font-bold">{String(value)}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}

      <ChipList
        heading={t('cities.detail.about.sisterCities', 'Sister cities')}
        items={sisterCities}
      />

      {typeof city.latitude === 'number' && typeof city.longitude === 'number' && (
        <WeatherForecast latitude={city.latitude} longitude={city.longitude} cityName={city.name} />
      )}
    </div>
  );
}

function ChipList({ heading, items }: { heading: string; items: string[] }): ReactNode {
  if (!items.length) return null;
  return (
    <div>
      <h3 className="text-title font-bold">{heading}</h3>
      <ul className="mt-2 flex list-none flex-wrap gap-2 p-0">
        {items.map((item) => (
          <li key={item} className="bg-muted rounded-element px-2 py-1 text-13 font-bold">
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}
