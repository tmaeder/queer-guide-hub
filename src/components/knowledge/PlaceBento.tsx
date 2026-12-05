import { useTranslation } from 'react-i18next';
import { ArrowRight } from '@/components/icons';
import { DeferredSection } from '@/components/home/DeferredSection';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { Image } from '@/components/ui/Image';
import { ImageCredit } from '@/components/ui/ImageCredit';
import { Skeleton } from '@/components/ui/skeleton';
import { useKnowledgePlacePhotos } from '@/hooks/useKnowledgePlacePhotos';
import type { KnowledgePlace } from '@/hooks/useKnowledgePlaces';
import { resolveEntityImage } from '@/lib/images/resolveEntityImage';
import { cn } from '@/lib/utils';

function PlacePhoto({
  place,
  kind,
  ids,
  lead,
}: {
  place: KnowledgePlace;
  kind: 'city' | 'village';
  ids: string[];
  lead: boolean;
}) {
  const photos = useKnowledgePlacePhotos(kind === 'city' ? 'cities' : 'queer_villages', ids);
  if (photos.isPending) return <Skeleton className="aspect-[16/7] rounded-none" />;
  const photo = resolveEntityImage(
    'city',
    photos.data?.find((row) => row.id === place.id),
  );
  if (!photo.url) return null;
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
  return (
    <figure
      className={cn(
        'group/photo m-0 hidden has-[img]:block',
        lead && 'xl:flex-1 xl:flex-col xl:has-[img]:flex',
      )}
    >
      <Image
        src={photo.url}
        alt={metadata?.alt || place.name}
        aspect="auto"
        frameClassName={
          lead ? 'aspect-[16/7] xl:aspect-auto xl:min-h-40 xl:flex-1' : 'aspect-[16/7]'
        }
        className={lead ? 'xl:absolute xl:inset-0' : undefined}
        rounded="none"
        collapseWhenMissing
        referrerPolicy="no-referrer"
        widths={[400, 800]}
        sizes={lead ? '(min-width: 1280px) 38vw, 92vw' : '(min-width: 1280px) 25vw, 46vw'}
      />
      {(credit || metadata?.license) && (
        <figcaption className="relative z-10 px-4 py-1 text-2xs">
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
  );
}

export function PlaceBento({
  place,
  kind,
  parent,
  index,
  photoIds = [],
  villages = [],
}: {
  place: KnowledgePlace;
  kind: 'city' | 'village';
  parent?: string | null;
  index: number;
  photoIds?: string[];
  villages?: KnowledgePlace[];
}) {
  const { t } = useTranslation();
  const lead = kind === 'village' && index === 0;
  return (
    <li
      data-testid={`${kind}-bento`}
      className={cn(
        'relative flex min-w-0 flex-col overflow-hidden rounded-panel bg-card',
        kind === 'village' &&
          index === 0 &&
          'col-span-2 bg-track-pink text-track-ring xl:has-[img]:row-span-3 xl:has-[[data-slot=skeleton]]:row-span-3',
        kind === 'village' && index === 1 && 'bg-track-ring text-white',
        kind === 'village' && index === 2 && 'bg-track-blue text-track-ring',
        kind === 'village' && index === 5 && 'col-span-2',
      )}
    >
      {photoIds.includes(place.id) && (
        <DeferredSection
          rootMargin="200px 0px"
          fallback={<Skeleton className="aspect-[16/7] rounded-none" />}
        >
          <PlacePhoto place={place} kind={kind} ids={photoIds} lead={lead} />
        </DeferredSection>
      )}
      <div className={cn('flex flex-1 flex-col gap-2 p-4', lead && 'flex-none p-6')}>
        <h4
          className={cn(
            'm-0 min-w-0 break-words leading-tight',
            kind === 'village' && lead
              ? 'font-display text-headline'
              : kind === 'village'
                ? 'font-sans text-title font-bold md:font-display md:text-headline md:font-normal'
                : 'font-sans text-title font-bold',
            lead && 'md:text-display',
          )}
        >
          {place.name}
        </h4>
        <div className="flex items-end justify-between gap-4">
          {parent ? <p className="m-0 min-w-0 break-words text-13">{parent}</p> : <span />}
          <ArrowRight size={20} aria-hidden="true" className="shrink-0" />
        </div>
        {villages.length > 0 && (
          <ul
            aria-label={t('knowledge.places.queerVillages', 'Queer villages')}
            className="relative z-10 m-0 mt-2 flex list-none flex-wrap gap-x-4 p-0 text-13"
          >
            {villages.map((village) => (
              <li key={village.id}>
                <LocalizedLink
                  to={`/villages/${encodeURIComponent(village.slug || village.id)}`}
                  className="inline-flex min-h-11 items-center underline underline-offset-4"
                >
                  {village.name}
                </LocalizedLink>
              </li>
            ))}
          </ul>
        )}
      </div>
      <LocalizedLink
        to={`/${kind === 'village' ? 'villages' : 'city'}/${encodeURIComponent(place.slug || place.id)}`}
        aria-label={place.name}
        className="absolute inset-0 rounded-panel no-underline focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-current"
      />
    </li>
  );
}
