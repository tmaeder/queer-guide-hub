import { publicPagePhoto, type PublicPagePhoto as Photo } from '@/lib/publicPagePhotos';
import { cn } from '@/lib/utils';

export function PublicPagePhoto({
  slug,
  photo = publicPagePhoto(slug ?? ''),
  className,
  sizes = '(max-width: 767px) 100vw, (max-width: 1200px) 90vw, 1400px',
}: {
  slug?: string;
  photo?: Photo;
  className?: string;
  sizes?: string;
}) {
  if (!photo) return null;
  return (
    <figure className={cn('my-8', className)}>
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
        className="aspect-[16/9] max-h-[400px] w-full rounded-element bg-muted object-contain md:aspect-[3/1]"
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
