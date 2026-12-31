import { StationPlate } from './StationPlate';
import type { TransitIconName } from '@/components/transit/transitIconPaths';
import { iconSlug } from '@/components/icons';
import * as React from 'react';
import type { LucideIcon } from '@/components/icons';
import { cn } from '@/lib/utils';
import { buildCfSrcSet } from '@/utils/cloudflareOptimizations';
import { imageCrossOrigin, imageReferrerPolicy, isTrustedSrc } from '@/utils/imageHost';
import { getFallbackImage, type FallbackTheme } from '@/utils/fallbackImages';

/**
 * Single image primitive for every card and hero on the site.
 *
 * Replaces ~30 hand-rolled `<img>` blocks. It wires the existing image utilities
 * so every surface gets the same treatment for free:
 *   - source resolution (R2 optimized → thumbnail → original) via resolveImageUrl
 *   - responsive Cloudflare srcset for img.queer.guide assets via buildCfSrcSet,
 *     with a two-stop thumb/optimized fallback for external hosts
 *   - host-aware referrerPolicy, lazy/eager + fetchpriority by `priority`
 *   - a fade-in on load with an 8s stall guard
 *   - a deterministic, on-brand fallback (stable per entity — no reload reshuffle)
 *
 * Photos follow their original aspect ratio. Fallback art, logo plates and
 * small thumbnails keep reserved slots.
 */

export type ImageRole = 'cover' | 'hero' | 'thumb' | 'avatar';
export type AspectToken = 'card' | 'hero' | 'portrait' | 'thumb' | 'square' | 'auto';
export type ScrimVariant = 'none' | 'readable' | 'strong';
type RoundedToken = 'container' | 'element' | 'top' | 'none';

interface ImageProps {
  // ── Source (pick one path) ──────────────────────────────────────────
  /** Pre-resolved URL escape hatch. Takes precedence over the *Url props. */
  src?: string | null;
  imageUrl?: string | null;
  optimizedUrl?: string | null;
  thumbnailUrl?: string | null;
  preferThumb?: boolean;

  // ── Deterministic fallback ──────────────────────────────────────────
  fallbackEntityType?: FallbackTheme;
  /** Stable entity id/slug — same key always yields the same fallback. */
  fallbackKey?: string;
  /** When set, a missing image renders an icon tile instead of a photo. */
  fallbackIcon?: LucideIcon;
  /**
   * Mark for the image-less plate, by slug — for callers whose mark comes from
   * a vocabulary map rather than an icon component (hotel types, professions).
   */
  fallbackGlyph?: TransitIconName;
  /** Subject-specific artwork to use when every photo source fails. */
  fallbackArtwork?: React.ReactNode;
  /**
   * Render nothing (not even the frame) when there is no source or every
   * source has failed, so the slot collapses instead of showing a broken or
   * placeholder tile. For optional thumbnails and heroes, where a missing
   * picture should take no space.
   */
  collapseWhenMissing?: boolean;

  // ── Layout ──────────────────────────────────────────────────────────
  alt: string;
  aspect?: AspectToken;
  /** Photos use all available space. Contained logos get extra padding and an optional plate. */
  fit?: 'photo' | 'contain';
  /** Opt-in fixed contextual frame; never reuse a backdrop from another image request. */
  backdrop?: boolean;
  /**
   * Pin a CONTAINED image's ground to a mode-independent literal instead of the
   * themed `bg-muted`. Logo artwork has a polarity of its own: on a ground that
   * flips with the theme, a dark mark is erased in dark mode and a light one in
   * light mode. Ignored for photos.
   */
  plate?: 'paper' | 'ink';
  /** Classes for the frame <div> (e.g. `bg-transparent` over a custom ground). */
  frameClassName?: string;
  /** Fixed pixel height escape hatch; overrides `aspect` when set. */
  heightPx?: number;
  /** Named `imageRole` (not `role`) to avoid the ARIA `role` attribute. */
  imageRole?: ImageRole;
  objectPosition?: string;
  scrim?: ScrimVariant;
  priority?: boolean;
  /** Optional policy for albums served from local previews as well as production. */
  referrerPolicy?: React.HTMLAttributeReferrerPolicy;
  rounded?: RoundedToken;

  // ── Responsive overrides ────────────────────────────────────────────
  sizes?: string;
  widths?: number[];

  className?: string;
  /** Overlay slot (badges, favorite button, gradient text). */
  children?: React.ReactNode;
}

const ASPECT_CLASS: Record<AspectToken, string> = {
  card: 'aspect-[16/10]',
  hero: 'aspect-[21/9]',
  portrait: 'aspect-[3/4]',
  thumb: 'aspect-square',
  square: 'aspect-square',
  auto: '',
};

const ROUNDED_CLASS: Record<RoundedToken, string> = {
  container: 'rounded-container',
  element: 'rounded-element',
  top: 'rounded-t-container',
  none: '',
};

const SCRIM_CLASS: Record<ScrimVariant, string | null> = {
  none: null,
  readable: 'img-scrim-readable',
  strong: 'img-scrim-strong',
};

const DEFAULT_WIDTHS: Record<ImageRole, number[]> = {
  cover: [320, 480, 640, 800, 1200],
  hero: [480, 800, 1280, 1920],
  thumb: [200, 400],
  avatar: [80, 160, 240, 400],
};

const DEFAULT_SIZES: Record<ImageRole, string> = {
  cover: '(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 500px',
  hero: '100vw',
  thumb: '(max-width: 640px) 160px, 250px',
  avatar: '(max-width: 640px) 160px, 250px',
};

const revealBatches = new WeakMap<
  Element,
  {
    ready: Map<HTMLImageElement, () => void>;
    timer: ReturnType<typeof setTimeout>;
  }
>();

function queueImageReveal(image: HTMLImageElement, reveal: () => void) {
  const group = image.closest('.image-reveal-group');
  const visible = (element: HTMLImageElement) => {
    const rect = element.getBoundingClientRect();
    const bounds = group?.getBoundingClientRect();
    return (
      rect.width > 0 &&
      rect.height > 0 &&
      rect.bottom > Math.max(0, bounds?.top ?? 0) &&
      rect.top < Math.min(window.innerHeight, bounds?.bottom ?? window.innerHeight) &&
      rect.right > Math.max(0, bounds?.left ?? 0) &&
      rect.left < Math.min(window.innerWidth, bounds?.right ?? window.innerWidth)
    );
  };
  if (!group || !visible(image) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    reveal();
    return () => {};
  }

  let batch = revealBatches.get(group);
  if (!batch) {
    const ready = new Map<HTMLImageElement, () => void>();
    const flush = () => {
      clearTimeout(revealBatches.get(group)?.timer);
      revealBatches.delete(group);
      for (const show of ready.values()) show();
      ready.clear();
    };
    // Let visible neighbours decode together, without letting one slow photo hold the row indefinitely.
    batch = { ready, timer: setTimeout(flush, 400) };
    revealBatches.set(group, batch);
  }
  batch.ready.set(image, reveal);
  const currentBatch = batch;
  const pending = [...group.querySelectorAll<HTMLImageElement>('img.img-lazy-fade')].some(
    (candidate) =>
      visible(candidate) &&
      !candidate.classList.contains('loaded') &&
      !currentBatch.ready.has(candidate),
  );
  if (!pending) {
    clearTimeout(batch.timer);
    revealBatches.delete(group);
    for (const show of batch.ready.values()) show();
    batch.ready.clear();
  }
  return () => {
    currentBatch.ready.delete(image);
    if (!currentBatch.ready.size) {
      clearTimeout(currentBatch.timer);
      if (revealBatches.get(group) === currentBatch) revealBatches.delete(group);
    }
  };
}

export const Image = ({
  src,
  imageUrl,
  optimizedUrl,
  thumbnailUrl,
  preferThumb,
  fallbackEntityType = 'default',
  fallbackKey,
  fallbackIcon: FallbackIcon,
  fallbackGlyph,
  fallbackArtwork,
  collapseWhenMissing = false,
  alt,
  aspect = 'card',
  fit = 'photo',
  backdrop = false,
  heightPx,
  imageRole = 'cover',
  objectPosition,
  scrim = 'none',
  priority = false,
  referrerPolicy: referrerPolicyOverride,
  rounded = 'top',
  sizes,
  widths,
  className,
  plate,
  frameClassName,
  children,
}: ImageProps) => {
  // Source ladder, best first. `resolveImageUrl` prefers the R2 mirror, so when
  // the mirror host is down EVERY image on the site died at once even though the
  // ORIGINAL publisher URL was still serving — one dead host, a page full of
  // fallback textures. Conceding to the texture is only correct once every real
  // source has actually been tried.
  const sources = React.useMemo(() => {
    const ordered =
      src != null
        ? [src, optimizedUrl, thumbnailUrl, imageUrl]
        : preferThumb
          ? [thumbnailUrl, optimizedUrl, imageUrl]
          : [optimizedUrl, thumbnailUrl, imageUrl];
    // Dedupe: the same URL twice would burn a rung without retrying anything.
    return [...new Set(ordered.filter((u): u is string => !!u && u.trim() !== ''))];
  }, [src, optimizedUrl, thumbnailUrl, imageUrl, preferThumb]);

  const [rung, setRung] = React.useState(0);
  const [loaded, setLoaded] = React.useState(false);
  const [loadedBackdrop, setLoadedBackdrop] = React.useState<{
    request: string;
    src: string;
  } | null>(null);
  // Rung whose CF-wrapped srcset failed: that rung retries with the raw URL
  // before the ladder advances. Any host CF's fetcher can't pull (unknown
  // hotlink protection) must degrade to the original URL, not burn the source.
  const [cfFailedRung, setCfFailedRung] = React.useState<number | null>(null);
  const imgRef = React.useRef<HTMLImageElement | null>(null);
  const cancelReveal = React.useRef<(() => void) | null>(null);

  // Reset when the ladder itself changes. Done during render rather than in an
  // effect so the reset can never land AFTER the DOM sync below and clobber it —
  // that ordering is what made the fallback stick over a perfectly good image.
  const ladderKey = sources.join('|');
  const [renderedKey, setRenderedKey] = React.useState(ladderKey);
  if (renderedKey !== ladderKey) {
    setRenderedKey(ladderKey);
    setRung(0);
    setCfFailedRung(null);
  }

  const resolved = sources[rung] ?? null;
  const error = sources.length > 0 && rung >= sources.length;
  // Advance to the next real source; only the last failure reaches the texture.
  const onSourceError = () => setRung((r) => (r < sources.length ? r + 1 : r));

  const fallback = React.useMemo(
    () => getFallbackImage(fallbackEntityType, fallbackKey),
    [fallbackEntityType, fallbackKey],
  );

  const showingFallback = !resolved || error;
  const showIconTile = showingFallback && !!FallbackIcon;
  const effectiveSrc = showIconTile ? null : showingFallback ? fallback : resolved;
  const useContain = fit === 'contain' && !showingFallback && !showIconTile;

  // Reserve the usual shape until the browser knows the actual photo dimensions.
  const natural =
    !backdrop &&
    !showingFallback &&
    !useContain &&
    heightPx == null &&
    (aspect === 'card' || aspect === 'portrait' || aspect === 'hero');

  const widthSet = widths ?? DEFAULT_WIDTHS[imageRole];
  // Build the responsive srcset from the LARGEST on-CDN source, not `effectiveSrc`
  // — `preferThumb` collapses `effectiveSrc` to the 400px thumbnail, and CF would
  // then upscale that to 800/1200w (blurry). The thumb stays as the fast LQIP base.
  // Only the FIRST rung may widen to a different URL. Once a source has failed
  // we have moved down the ladder, and a srcset still pointing at the abandoned
  // URL would hand the browser the very source we just proved dead.
  const onFirstRung = rung === 0;
  const cfBase = showingFallback
    ? effectiveSrc
    : onFirstRung
      ? (optimizedUrl ?? resolved)
      : resolved;
  // Once this rung's CF-wrapped srcset has errored, render it srcset-free so
  // the browser falls back to the untouched raw URL.
  const cfSrcSet = cfBase && cfFailedRung !== rung ? buildCfSrcSet(cfBase, widthSet) : undefined;
  // External hosts can't use CF resizing; fall back to a two-stop set when we
  // have both a small and a large URL for the same asset.
  const externalSrcSet =
    !cfSrcSet &&
    cfFailedRung !== rung &&
    onFirstRung &&
    !showingFallback &&
    optimizedUrl &&
    thumbnailUrl
      ? `${thumbnailUrl} 400w, ${optimizedUrl} 1600w`
      : undefined;
  const srcSet = cfSrcSet ?? externalSrcSet;
  // Keep the current public foreground lifecycle; only an explicitly requested
  // contextual backdrop is tied to the exact loaded source and srcset.
  const requestKey = backdrop ? JSON.stringify([effectiveSrc, srcSet]) : '';
  const loadedSrc = loadedBackdrop?.request === requestKey ? loadedBackdrop.src : '';
  const recordLoaded = React.useCallback(
    (source: string) => {
      setLoaded(true);
      if (!backdrop) return;
      const candidates = [
        effectiveSrc,
        ...(srcSet ?? '').split(', ').map((x) => x.replace(/ \d+w$/, '')),
      ];
      const belongs = candidates.some((candidate) => {
        if (!candidate || !source) return false;
        try {
          return (
            new URL(candidate, document.baseURI).href === new URL(source, document.baseURI).href
          );
        } catch {
          return false;
        }
      });
      setLoadedBackdrop({ request: requestKey, src: belongs ? source : '' });
    },
    [backdrop, effectiveSrc, srcSet, requestKey],
  );

  // An error while a CF-wrapped srcset is live blames the wrap first: retry
  // this rung raw. Only a raw failure moves the ladder down — the texture
  // stays a last resort.
  const onImgError = () => {
    setLoaded(false);
    setLoadedBackdrop(null);
    if (cfSrcSet) setCfFailedRung(rung);
    else onSourceError();
  };

  // `onLoad` is not a reliable signal that an image loaded — it only says it
  // loaded AFTER React attached the listener. A cached image (back navigation,
  // a second card showing the same photo, a warm bfcache) finishes during the
  // same commit, so the event never fires at all. Two visible consequences,
  // both fixed by reading the element instead of trusting the event: the img
  // stays at `opacity: 0` behind `bg-muted` forever, and the stall guard below
  // then concludes it failed and swaps the fallback texture in over a photo
  // that downloaded fine.
  React.useLayoutEffect(() => {
    cancelReveal.current?.();
    cancelReveal.current = null;
    const el = imgRef.current;
    if (!el?.complete || el.naturalWidth === 0) return;
    cancelReveal.current = queueImageReveal(el, () => recordLoaded(el.currentSrc || el.src));
  }, [effectiveSrc, srcSet, recordLoaded]);

  React.useEffect(() => () => cancelReveal.current?.(), []);

  const onImgLoad = (event: React.SyntheticEvent<HTMLImageElement>) => {
    const image = event.currentTarget;
    const source = image.currentSrc;
    const reveal = () => {
      if (imgRef.current !== image || image.currentSrc !== source || !image.isConnected) return;
      cancelReveal.current?.();
      cancelReveal.current = queueImageReveal(image, () => recordLoaded(source || image.src));
    };
    if (typeof image.decode === 'function') void image.decode().then(reveal, () => {});
    else reveal();
  };

  // Guard against Pexels-style 200-then-stall URLs that never fire
  // onLoad/onError (8s → treat as failed). Only armed for priority (above-fold)
  // images — lazy grid images legitimately stay unloaded while off-screen and
  // must not be force-failed.
  React.useEffect(() => {
    if (!resolved || !priority || error) return;
    const timer = setTimeout(() => {
      // Ask the element, never the missable event: an image that finished
      // without firing onLoad must not be replaced by the fallback.
      const el = imgRef.current;
      if (el?.complete && el.naturalWidth > 0) recordLoaded(el.currentSrc || el.src);
      else onImgError();
    }, 8000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- setState updaters are stable; re-arm on source/priority change and on the CF→raw retry (cfFailedRung) so the raw attempt gets its own 8s window
  }, [resolved, priority, error, cfFailedRung, recordLoaded]);
  const referrerPolicy =
    referrerPolicyOverride ?? (effectiveSrc ? imageReferrerPolicy(effectiveSrc) : undefined);

  const scrimClass = SCRIM_CLASS[scrim];

  if (collapseWhenMissing && showingFallback) return null;

  const photo = (
    <img
      ref={imgRef}
      crossOrigin={!cfSrcSet && effectiveSrc ? imageCrossOrigin(effectiveSrc) : undefined}
      src={effectiveSrc ?? undefined}
      srcSet={srcSet}
      // sizes="auto" forces size containment and suppresses the photo's intrinsic ratio.
      sizes={
        srcSet
          ? `${priority || natural ? '' : 'auto, '}${sizes ?? DEFAULT_SIZES[imageRole]}`
          : undefined
      }
      alt={alt}
      loading={priority ? 'eager' : 'lazy'}
      decoding="async"
      fetchPriority={priority ? 'high' : 'auto'}
      referrerPolicy={referrerPolicy}
      onLoad={onImgLoad}
      // `onImgError`, not `onSourceError`: main added the former as a wrapper
      // that first sheds the Cloudflare srcset and retries the SAME source raw,
      // and only then advances the ladder. Extracting this <img> into `photo`
      // during the riso work carried the older handler forward, which would
      // have silently dropped that retry.
      onError={onImgError}
      style={objectPosition ? { objectPosition } : undefined}
      className={cn(
        // A priority image is the page's LCP candidate: it paints as soon as
        // its bytes decode. The fade waits on onLoad + decode() + a React
        // commit and then a --motion-slow transition, which Lighthouse mobile
        // measured as 580 ms of "element render delay" on the homepage hero.
        priority ? 'h-full w-full' : 'img-lazy-fade h-full w-full',
        'object-contain',
        backdrop && 'relative',
        natural && 'block h-auto max-h-[75svh]',
        natural && (aspect === 'portrait' ? 'aspect-[auto_3/4]' : 'aspect-[auto_16/10]'),
        useContain && 'p-4',
        loaded && 'loaded',
        className,
      )}
    />
  );

  return (
    <div
      className={cn(
        'relative overflow-hidden',
        // A pinned plate only applies while the image is actually contained —
        // a fallback tile or a cover photo must keep the themed ground.
        useContain && plate === 'ink'
          ? 'bg-logo-plate-ink'
          : useContain && plate === 'paper'
            ? 'bg-logo-plate'
            : showingFallback || useContain || backdrop
              ? 'bg-muted'
              : 'bg-transparent',
        heightPx == null && !natural && ASPECT_CLASS[aspect],
        ROUNDED_CLASS[rounded],
        frameClassName,
      )}
      style={heightPx != null ? { height: heightPx } : undefined}
    >
      {backdrop && loadedSrc && !showingFallback && !useContain && isTrustedSrc(loadedSrc) && (
        <span
          aria-hidden
          className="pointer-events-none absolute -inset-6 bg-cover bg-center blur-xl brightness-75"
          style={{ backgroundImage: `url(${JSON.stringify(loadedSrc)})` }}
        />
      )}
      {showIconTile ? (
        iconSlug(FallbackIcon) ? (
          <StationPlate icon={iconSlug(FallbackIcon)} fallbackKey={fallbackKey} />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-muted-foreground">
            <FallbackIcon className="h-10 w-10" aria-hidden />
          </div>
        )
      ) : showingFallback ? (
        (fallbackArtwork ?? (
          <StationPlate theme={fallbackEntityType} fallbackKey={fallbackKey} icon={fallbackGlyph} />
        ))
      ) : (
        photo
      )}
      {scrimClass ? (
        <div className={cn('pointer-events-none absolute inset-0', scrimClass)} aria-hidden />
      ) : null}
      {children}
    </div>
  );
};
Image.displayName = 'Image';
