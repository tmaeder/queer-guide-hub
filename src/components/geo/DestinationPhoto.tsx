import { cn } from '@/lib/utils';
import { Image } from '@/components/ui/Image';
import { ImageCredit } from '@/components/ui/ImageCredit';
import { DESTINATION_PHOTO_SIZES, DESTINATION_PHOTO_WIDTHS } from './destinationPhotoImage';

export function DestinationPhoto({
  src,
  name,
  metadata,
  collapseWhenMissing = false,
  bento = false,
}: {
  src: string | null | undefined;
  name: string;
  metadata?: unknown;
  collapseWhenMissing?: boolean;
  bento?: boolean;
}) {
  if (!src) return null;

  const details = metadata as
    | {
        alt?: string;
        attribution?: string;
        photographer?: string;
        license?: string;
        photographer_url?: string;
      }
    | null
    | undefined;
  const credit = details?.attribution || details?.photographer;
  const source = details?.photographer_url;
  const attribution = <ImageCredit attribution={credit} license={details?.license} />;

  return (
    <figure
      className={cn(
        'm-0 min-w-0',
        bento &&
          'relative flex h-full flex-col overflow-hidden rounded-panel bg-card text-card-foreground',
        collapseWhenMissing && 'not-has-[img]:hidden',
      )}
      data-testid="destination-title-photo"
    >
      <div
        className={
          bento ? 'flex min-h-0 flex-1 flex-col overflow-hidden' : 'overflow-hidden rounded-panel'
        }
      >
        <Image
          src={src}
          collapseWhenMissing={collapseWhenMissing}
          alt={details?.alt || name}
          aspect="card"
          frameClassName={bento ? 'lg:aspect-auto lg:min-h-80 lg:flex-1' : undefined}
          className={bento ? 'lg:absolute lg:inset-0' : undefined}
          rounded="none"
          priority
          // The edge preloads this exact request (functions/_lib/heroPreload.ts);
          // both read these two values so the preload is the image, not a twin.
          sizes={DESTINATION_PHOTO_SIZES}
          widths={DESTINATION_PHOTO_WIDTHS}
        />
      </div>
      {(credit || details?.license) && (
        <figcaption
          className={cn(
            'text-2xs',
            bento
              ? 'absolute inset-x-4 bottom-4 w-fit rounded-badge bg-card px-2 py-1 text-card-foreground [&_span]:text-inherit'
              : 'mt-2 text-muted-foreground',
          )}
        >
          {typeof source === 'string' && /^https:\/\//i.test(source) ? (
            <a href={source} className="underline underline-offset-2">
              {attribution}
            </a>
          ) : (
            attribution
          )}
        </figcaption>
      )}
    </figure>
  );
}
