import * as React from 'react';
import { cn } from '@/lib/utils';
import { buildCfSrcSet, buildCfImageUrl } from '@/utils/cloudflareOptimizations';
import { imageCrossOrigin, imageReferrerPolicy } from '@/utils/imageHost';

/**
 * Drop-in `<img>` for the hand-rolled card/rail images that hotlink external
 * hosts (publisher CDNs, stock photos). Serves the CF-resized copy first
 * (multi-MB originals → right-sized webp through img.queer.guide), degrades to
 * the untouched raw URL if CF's fetcher can't pull that host, and only then to
 * the caller's fallback. Responsive sources and a short fade preserve the
 * call site's layout. For aspect frames and a source ladder use `<Image>`.
 */
interface ExternalImgProps extends Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'src'> {
  src: string | null | undefined;
  /** Explicit so jsx-a11y can see it (empty string for decorative images). */
  alt: string;
  /** CF resize width — roughly 2× the rendered CSS width for retina. */
  cfWidth: number;
  /**
   * Final fallback (deterministic texture); rendered when src is missing or both
   * fetches fail. Omit it to collapse instead: the element renders nothing, so a
   * failed thumbnail leaves no broken-image box.
   */
  fallbackSrc?: string;
  /** Called only after both resized and original sources fail. */
  onError?: React.ReactEventHandler<HTMLImageElement>;
}

type Stage = 'cf' | 'raw' | 'fallback';

export const ExternalImg = ({
  src,
  alt,
  cfWidth,
  fallbackSrc,
  loading = 'lazy',
  decoding = 'async',
  sizes,
  className,
  onLoad,
  onError,
  referrerPolicy,
  ...rest
}: ExternalImgProps) => {
  const raw = src && src.trim() !== '' ? src : null;
  const cf = raw ? buildCfImageUrl(raw, { width: cfWidth }) : null;
  const initial: Stage = !raw ? 'fallback' : cf !== raw ? 'cf' : 'raw';

  const [stage, setStage] = React.useState<Stage>(initial);
  // Reset during render (not an effect) when the source prop changes, so a
  // list re-use of the element can't keep a stale failure stage.
  const [renderedSrc, setRenderedSrc] = React.useState(raw);
  if (renderedSrc !== raw) {
    setRenderedSrc(raw);
    setStage(initial);
  }

  const resolved =
    stage === 'cf' ? (cf as string) : stage === 'raw' ? (raw as string) : (fallbackSrc as string);

  const [loadedSrc, setLoadedSrc] = React.useState<string | null>(null);
  const imgRef = React.useRef<HTMLImageElement>(null);
  React.useLayoutEffect(() => {
    if (imgRef.current?.complete && imgRef.current.naturalWidth > 0) setLoadedSrc(resolved);
  }, [resolved]);
  const widths = [...new Set([160, 320, 480, 640, 800, 1200, cfWidth])]
    .filter((width) => width <= cfWidth)
    .sort((a, b) => a - b);
  const srcSet = stage === 'cf' && raw ? buildCfSrcSet(raw, widths) : undefined;
  const displaySize = sizes ?? `${Math.round(cfWidth / 2)}px`;

  if (stage === 'fallback' && !fallbackSrc) return null;

  return (
    <img
      {...rest}
      ref={imgRef}
      srcSet={srcSet}
      sizes={srcSet ? (loading === 'lazy' ? `auto, ${displaySize}` : displaySize) : undefined}
      className={cn('img-lazy-fade', loadedSrc === resolved && 'loaded', className)}
      onLoad={(event) => {
        setLoadedSrc(resolved);
        onLoad?.(event);
      }}
      crossOrigin={imageCrossOrigin(resolved)}
      src={resolved}
      alt={alt}
      referrerPolicy={referrerPolicy ?? imageReferrerPolicy(resolved)}
      loading={loading}
      decoding={decoding}
      onError={
        stage === 'fallback'
          ? undefined
          : (event) => {
              if (stage === 'cf' && raw) setStage('raw');
              else {
                setStage('fallback');
                onError?.(event);
              }
            }
      }
    />
  );
};
ExternalImg.displayName = 'ExternalImg';
