import { useState } from 'react';
import type { Heart } from '@/components/icons';
import type { EditorialImage } from '@/lib/editorialImages';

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
    <div className="bg-card overflow-hidden rounded-container">
      <img
        src={src}
        alt={image.alt}
        loading="lazy"
        decoding="async"
        onError={() => {
          if (image.fallback) setSrc(image.fallback);
          setErrored(true);
        }}
        className="block h-auto max-h-96 w-full object-contain"
      />
      {!errored && image.credit && (
        <span className="block px-6 pt-2 text-2xs text-muted-foreground" title={image.credit}>
          {image.credit}
        </span>
      )}
      <div className="flex flex-col gap-2 p-6 md:p-8 text-card-foreground">
        <Icon size={18} aria-hidden="true" />
        <p className="font-bold text-body-lg">{title}</p>
        <p className="text-15 leading-[1.6] text-muted-foreground">{description}</p>
      </div>
    </div>
  );
}
