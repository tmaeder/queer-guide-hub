import { useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { drawCrop, rotatedSource, type PixelCrop } from '@/lib/imageCrop';

const SIZES = [96, 40] as const;

/**
 * The avatar as it will be saved, at profile and list size. Draws the same
 * pixel crop `cropToAvatarBlob` uploads, so what you see is what you get.
 */
export function CropPreview({
  image,
  crop,
  rotation,
}: {
  image: HTMLImageElement | null;
  crop: PixelCrop | null;
  rotation: number;
}) {
  const { t } = useTranslation();
  const canvases = useRef<Array<HTMLCanvasElement | null>>([]);
  // Rotating a large photo is the expensive part; do it once per rotation,
  // not on every drag frame.
  const source = useMemo(() => {
    if (!image) return null;
    try {
      return rotatedSource(image, rotation);
    } catch {
      return null;
    }
  }, [image, rotation]);

  useEffect(() => {
    if (!source || !crop) return;
    const frame = requestAnimationFrame(() => {
      SIZES.forEach((size, index) => {
        const canvas = canvases.current[index];
        // Drawn at device resolution so the preview is sharp on retina.
        if (!canvas) return;
        try {
          drawCrop(canvas, source, crop, size * (window.devicePixelRatio || 1));
        } catch {
          // A preview that cannot draw stays blank; saving is unaffected.
        }
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [source, crop]);

  return (
    <div
      className="flex items-end gap-2 shrink-0"
      role="img"
      aria-label={t('settings.avatar.upload.preview', { defaultValue: 'Preview of your photo' })}
    >
      {SIZES.map((size, index) => (
        <canvas
          key={size}
          ref={(node) => {
            canvases.current[index] = node;
          }}
          style={{ width: size, height: size }}
          className="rounded-full bg-muted"
        />
      ))}
    </div>
  );
}
