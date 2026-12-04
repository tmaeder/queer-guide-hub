import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowRight } from '@/components/icons';
import { Button } from '@/components/ui/button';
import { Image } from '@/components/ui/Image';
import { ImageCredit } from '@/components/ui/ImageCredit';
import { Skeleton } from '@/components/ui/skeleton';
import { DeferredSection } from '@/components/home/DeferredSection';
import type { CountryGroup } from '@/hooks/useKnowledgePlaces';
import { resolveEntityImage } from '@/lib/images/resolveEntityImage';
import { cn } from '@/lib/utils';

const CHAPTER_ORDER = ['EU', 'NA', 'SA', 'AF', 'AS', 'OC', 'AN'];
const PREVIEWS: Record<string, string[]> = {
  EU: ['france', 'germany', 'spain', 'switzerland'],
  NA: ['canada', 'costa-rica', 'mexico', 'united-states'],
};
const CHAPTER_TONES = ['bg-track-blue', 'bg-track-yellow', 'bg-track-green', 'bg-track-pink'];

function CountryTile({
  group,
  onSelect,
}: {
  group: CountryGroup;
  onSelect: (value: string) => void;
}) {
  const { t } = useTranslation();
  const country = group.place;
  const name = country.name || t('knowledge.places.unassignedCountry', 'Country not recorded');
  const photo = resolveEntityImage('country', country);
  const metadata = photo.metadata as {
    alt?: string;
    attribution?: string;
    photographer?: string;
    license?: string;
    photographer_url?: string;
  } | null;
  const credit = metadata?.attribution || metadata?.photographer;
  const source = metadata?.photographer_url;
  const villages =
    group.villages.length + group.cities.reduce((sum, city) => sum + city.villages.length, 0);
  return (
    <article className="group flex min-w-0 flex-col" data-testid="country-tile">
      <figure className="group/country m-0 flex flex-1 flex-col">
        <div className="relative flex flex-1 flex-col overflow-hidden rounded-panel bg-card">
          {photo.url && (
            <DeferredSection
              rootMargin="200px 0px"
              fallback={
                <div aria-hidden="true">
                  <Skeleton className="aspect-video rounded-none" />
                </div>
              }
            >
              <div className="hidden has-[img]:block">
                <Image
                  src={photo.url}
                  alt={metadata?.alt || name}
                  aspect="auto"
                  frameClassName="aspect-video"
                  rounded="none"
                  referrerPolicy="no-referrer"
                  collapseWhenMissing
                  widths={[400, 800]}
                  sizes="(min-width: 1280px) 25vw, 46vw"
                />
              </div>
            </DeferredSection>
          )}
          <div className="flex flex-1 flex-col gap-2 p-4">
            <div className="flex items-start justify-between gap-2">
              <h4 className="m-0 min-w-0 break-words font-sans text-title font-bold leading-tight md:font-display md:text-headline md:font-normal">
                {name}
              </h4>
              <ArrowRight size={20} aria-hidden="true" className="mt-1 shrink-0" />
            </div>
            <p
              id={`country-counts-${country.id}`}
              className="m-0 flex flex-wrap gap-x-4 gap-y-1 text-13 text-muted-foreground"
            >
              <span>
                {t('knowledge.places.cityCount', {
                  count: group.cities.length,
                  defaultValue: 'Cities: {{count}}',
                })}
              </span>
              <span>
                {t('knowledge.places.villageCount', {
                  count: villages,
                  defaultValue: 'Villages: {{count}}',
                })}
              </span>
            </p>
          </div>
          <button
            type="button"
            aria-label={name}
            aria-describedby={`country-counts-${country.id}`}
            onClick={() => onSelect(country.slug || country.id)}
            className="absolute inset-0 min-h-11 rounded-panel focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-foreground"
          />
        </div>
        {photo.url && (credit || metadata?.license) && (
          <figcaption className="invisible px-2 py-1 text-2xs text-muted-foreground group-has-[img]/country:visible">
            {source && /^https:\/\//i.test(source) ? (
              <a
                href={source}
                className="inline-flex min-h-6 max-w-full items-center underline underline-offset-2"
              >
                <ImageCredit attribution={credit} license={metadata?.license} />
              </a>
            ) : (
              <ImageCredit attribution={credit} license={metadata?.license} />
            )}
          </figcaption>
        )}
      </figure>
    </article>
  );
}

export function CountryCatalogue({
  groups,
  searching,
  onSelect,
}: {
  groups: CountryGroup[];
  searching: boolean;
  onSelect: (value: string) => void;
}) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState<string[]>([]);
  const chapters = new Map<string, { name: string; countries: CountryGroup[] }>();
  for (const group of groups) {
    const code = group.place.continents?.code || 'other';
    if (!chapters.has(code))
      chapters.set(code, { name: group.place.continents?.name || '', countries: [] });
    chapters.get(code)!.countries.push(group);
  }
  const ordered = [...chapters].sort(([a], [b]) => {
    const rank = (code: string) => {
      const index = CHAPTER_ORDER.indexOf(code);
      return index < 0 ? CHAPTER_ORDER.length : index;
    };
    return rank(a) - rank(b);
  });
  return (
    <aside
      aria-label={t('knowledge.places.countryIndex', 'Country index')}
      className="min-w-0 space-y-8"
    >
      <div className="flex flex-wrap items-baseline gap-4">
        <h2 className="m-0 font-display text-headline md:text-display">
          {t('knowledge.places.countryIndex', 'Country index')}
        </h2>
        <span aria-live="polite" className="text-13 text-muted-foreground">
          {t('knowledge.places.countryCount', {
            count: groups.filter((group) => group.place.id !== 'unassigned').length,
            defaultValue: 'Countries: {{count}}',
          })}
        </span>
      </div>
      {ordered.map(([code, chapter], index) => {
        const isExpanded = searching || expanded.includes(code);
        const preferred = (PREVIEWS[code] || []).flatMap((slug) =>
          chapter.countries.filter((group) => group.place.slug === slug),
        );
        const previews = [...new Set([...preferred, ...chapter.countries])].slice(0, 4);
        const countries = isExpanded ? chapter.countries : previews;
        const heading =
          code === 'other'
            ? t('knowledge.places.otherPlaces', 'Other places')
            : t(`knowledge.places.continents.${code}`, chapter.name);
        const listId = `country-chapter-list-${code}`;
        return (
          <section key={code} aria-labelledby={`country-chapter-${code}`} className="space-y-4">
            <div className="flex flex-wrap items-center gap-4">
              <h3
                id={`country-chapter-${code}`}
                className={cn(
                  'm-0 rounded-panel px-4 py-2 font-display text-headline leading-tight text-track-ring',
                  CHAPTER_TONES[index % CHAPTER_TONES.length],
                )}
              >
                {heading}
              </h3>
              <span className="text-13 text-muted-foreground">
                {t('knowledge.places.countryCount', {
                  count: chapter.countries.length,
                  defaultValue: 'Countries: {{count}}',
                })}
              </span>
              <span
                aria-hidden="true"
                className={cn(
                  'hidden h-px flex-1 sm:block',
                  CHAPTER_TONES[index % CHAPTER_TONES.length],
                )}
              />
              {!searching && chapter.countries.length > 4 && (
                <Button
                  variant="ghost"
                  className="gap-4 underline underline-offset-4"
                  aria-expanded={isExpanded}
                  aria-controls={listId}
                  onClick={() =>
                    setExpanded((previous) =>
                      isExpanded ? previous.filter((value) => value !== code) : [...previous, code],
                    )
                  }
                >
                  {isExpanded
                    ? t('knowledge.places.showFewer', 'Show fewer')
                    : t('knowledge.places.showAllCountries', {
                        count: chapter.countries.length,
                        defaultValue: 'Show all {{count}} countries',
                      })}
                  <ArrowRight size={18} aria-hidden="true" />
                </Button>
              )}
            </div>
            <div id={listId} className="grid grid-cols-2 gap-4 xl:grid-cols-4">
              {countries.map((group) => (
                <CountryTile key={group.place.id} group={group} onSelect={onSelect} />
              ))}
            </div>
          </section>
        );
      })}
      {!groups.length && <p>{t('knowledge.places.empty', 'No places match your search.')}</p>}
    </aside>
  );
}
