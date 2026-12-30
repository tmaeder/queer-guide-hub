import { publicPagePhoto, type PublicPagePhoto as Photo } from '@/lib/publicPagePhotos';
import { cn } from '@/lib/utils';

export function PublicPagePhoto({
  slug,
  photo = publicPagePhoto(slug ?? ''),
  className,
  sizes = '(max-width: 767px) 100vw, 768px',
}: {
  slug?: string;
  photo?: Photo;
  className?: string;
  sizes?: string;
}) {
  if (!photo) return null;
  return (
    <figure className={cn('mx-auto my-8 max-w-3xl', className)}>
      <img
        src={photo.src}
        srcSet={photo.srcSet}
        sizes={sizes}
        alt={photo.alt}
        style={photo.objectPosition ? { objectPosition: photo.objectPosition } : undefined}
        width={1600}
        height={1000}
        loading="eager"
        decoding="async"
        className="h-auto w-full rounded-element object-contain"
      />
      <figcaption className="mt-2 text-2xs text-muted-foreground">
        <a
          href={photo.source}
          target="_blank"
          rel="noopener noreferrer"
          className="underline underline-offset-2"
        >
          {photo.credit}
        </a>
      </figcaption>
    </figure>
  );
}
