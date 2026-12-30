import { useState } from 'react';
import type { Heart } from '@/components/icons';
import type { EditorialImage } from '@/lib/editorialImages';

/** A photo tile with a black readability scrim, an icon, a title and a line of text. */
export function ImageTile({
  image,
  Icon,
  title,
  description,
}: {
  image: EditorialImage;
  Icon: typeof Heart;
  title: string;
  description: string;
}) {
  const [src, setSrc] = useState(image.src);
  const [errored, setErrored] = useState(false);
  return (
    <div className="relative min-h-[240px] overflow-hidden rounded-container">
      <img
        src={src}
        alt={image.alt}
        loading="lazy"
        decoding="async"
        onError={() => {
          if (image.fallback) setSrc(image.fallback);
          setErrored(true);
        }}
        className="absolute inset-0 h-full w-full object-contain"
      />
      {!errored && image.credit && (
        <span
          className="absolute top-1.5 right-2 z-[2] max-w-[60%] truncate text-2xs leading-tight text-white/55"
          title={image.credit}
        >
          {image.credit}
        </span>
      )}
      <div
        aria-hidden
        className="absolute inset-0 pointer-events-none bg-gradient-to-b from-black/20 to-black/70"
      />
      <div className="relative z-[1] flex h-full flex-col justify-end gap-2 p-6 md:p-8 text-white">
        <Icon size={18} aria-hidden="true" />
        <p className="font-bold text-body-lg">{title}</p>
        <p className="text-15 leading-[1.6] text-white/85">{description}</p>
      </div>
    </div>
  );
}
