import { useTranslation } from 'react-i18next';
import { Image } from '@/components/ui/Image';
import { Compass } from '@/components/icons';
import { cn } from '@/lib/utils';
import { tourDestinationLabel, type TourDeparture, type TourImageMetadata } from '@/lib/tours';
import { localizedField } from '@/lib/localizeContent';

export function TourPhotoCredit({
  metadata,
  className,
}: {
  metadata?: TourImageMetadata | null;
  className?: string;
}) {
  const { t, i18n } = useTranslation();
  if (!metadata?.credit) return null;
  const linkClass =
    'no-underline relative z-10 inline-flex min-h-6 items-center hover:underline decoration-border underline-offset-2';
  const credit = t('events.tour.photoSource', { source: metadata.credit });
  return (
    <div className={cn('text-2xs text-muted-foreground', className)}>
      {metadata.kind === 'destination' && (
        <>
          {t('events.tour.destinationPhoto')}
          {metadata.location_name
            ? ` (${tourDestinationLabel(metadata.location_name, i18n.language || 'en', t)})`
            : ''}{' '}
          ·{' '}
        </>
      )}
      {metadata.source_url ? (
        <a
          href={metadata.source_url}
          target="_blank"
          rel="noopener noreferrer"
          className={linkClass}
        >
          {credit}
        </a>
      ) : (
        credit
      )}
      {metadata.license && (
        <>
          {' '}
          ·{' '}
          {metadata.license_url ? (
            <a
              href={metadata.license_url}
              target="_blank"
              rel="noopener noreferrer"
              className={linkClass}
            >
              {metadata.license}
            </a>
          ) : (
            metadata.license
          )}
        </>
      )}
    </div>
  );
}

export function TourPhoto({ tour }: { tour: TourDeparture }) {
  const { t, i18n } = useTranslation();
  const title = localizedField(tour.title, tour.title_i18n, i18n.language);
  return (
    <figure>
      <Image
        backdrop
        src={tour.image_url}
        alt={
          tour.image_metadata?.kind === 'destination'
            ? `${t('events.tour.destinationPhoto')}: ${title}`
            : title
        }
        aspect="card"
        imageRole="cover"
        fallbackEntityType="event"
        fallbackIcon={Compass}
        fallbackKey={tour.id}
      />
      {tour.image_url && tour.image_metadata?.credit && (
        <figcaption className="px-6 pt-2">
          <TourPhotoCredit metadata={tour.image_metadata} />
        </figcaption>
      )}
    </figure>
  );
}
