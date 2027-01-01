import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useListingImages } from '@/hooks/useListingImages';
import { cn } from '@/lib/utils';
import { Image } from '@/components/ui/Image';
import { buildCfSrcSet } from '@/utils/cloudflareOptimizations';

const HERO_SIZES = '(max-width: 767px) calc(100vw - 64px), (max-width: 1023px) 60vw, 42vw';

interface MarketplaceGalleryProps {
  listingId: string;
  images: string[] | null | undefined;
  title: string;
}

/**
 * Declared at module scope, not inside `MarketplaceGallery`. A component defined
 * in a render body is a NEW type on every render, so React unmounts and remounts
 * the subtree instead of updating it.
 */
function NoImage({ label }: { label: string }) {
  const { t } = useTranslation();
  return (
    <div
      className="flex aspect-square w-full items-center justify-center rounded-panel bg-card"
      role="img"
      aria-label={label}
    >
      <span
        aria-hidden="true"
        className="text-2xs font-bold uppercase tracking-label text-muted-foreground"
      >
        {t('marketplace.product.noPhoto', 'No photo')}
      </span>
    </div>
  );
}

/** Product photos retain their complete silhouette in a paper gallery with keyboard-selectable thumbnails. */
export function MarketplaceGallery({ listingId, images, title }: MarketplaceGalleryProps) {
  const { t } = useTranslation();
  const noImage = t('marketplace.product.noImage', 'No image for {{name}}', { name: title });
  const { images: gallery } = useListingImages(listingId, images);
  const [active, setActive] = useState(0);
  const thumbRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const rootRef = useRef<HTMLDivElement>(null);
  const warmed = useRef(new Set<string>());

  // Clamp during render so a shrinking gallery (after the async upgrade)
  // never indexes out of range — no synchronizing effect needed.
  const safeActive = active >= gallery.length ? 0 : active;
  const current = gallery[safeActive];

  useEffect(() => {
    const hero = rootRef.current?.querySelector<HTMLImageElement>('img[fetchpriority="high"]');
    if (!hero || gallery.length < 2) return;
    let cancelled = false;
    const warm = async () => {
      if (!hero.complete || !hero.naturalWidth) return;
      try {
        await hero.decode();
      } catch {
        return;
      }
      if (cancelled) return;
      for (const index of new Set([
        (safeActive + 1) % gallery.length,
        (safeActive - 1 + gallery.length) % gallery.length,
      ])) {
        const source = gallery[index].full;
        const srcset = buildCfSrcSet(source, [480, 800, 1280]);
        if (!srcset || warmed.current.has(source)) continue;
        warmed.current.add(source);
        const next = new window.Image();
        next.fetchPriority = 'low';
        next.decoding = 'async';
        next.sizes = HERO_SIZES;
        next.srcset = srcset;
      }
    };
    hero.addEventListener('load', warm);
    void warm();
    return () => {
      cancelled = true;
      hero.removeEventListener('load', warm);
    };
  }, [gallery, safeActive]);

  if (gallery.length === 0) {
    return <NoImage label={noImage} />;
  }

  const showStrip = gallery.length > 1;

  const onThumbKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const dir = e.key === 'ArrowRight' ? 1 : -1;
    const next = (safeActive + dir + gallery.length) % gallery.length;
    setActive(next);
    thumbRefs.current[next]?.focus();
  };

  return (
    <div
      ref={rootRef}
      className="image-reveal-group flex flex-col gap-4 overflow-hidden rounded-panel bg-card p-4"
    >
      {current ? (
        <Image
          src={current.full}
          alt={current.alt || title}
          aspect="portrait"
          imageRole="hero"
          widths={[480, 800, 1280]}
          sizes={HERO_SIZES}
          priority
          className="lg:max-h-[calc(100svh-var(--header-pinned-bottom)-10rem)]"
          fallbackArtwork={<NoImage label={noImage} />}
        />
      ) : (
        <NoImage label={noImage} />
      )}

      {showStrip && (
        <div className="flex items-start gap-2 overflow-x-auto pb-2 [scrollbar-width:thin]">
          {gallery.map((img, i) => (
            <button
              key={`${img.thumb}-${i}`}
              ref={(el) => {
                thumbRefs.current[i] = el;
              }}
              type="button"
              onClick={() => setActive(i)}
              onKeyDown={onThumbKeyDown}
              aria-label={t('marketplace.product.showImage', 'Show image {{n}} of {{total}}', {
                n: i + 1,
                total: gallery.length,
              })}
              aria-current={i === safeActive}
              className={cn(
                'w-16 flex-shrink-0 snap-start overflow-hidden rounded-element transition-colors md:w-20',
                // Selection uses tone, inset and opacity. No thumbnail needs a
                // permanent perimeter; aria-current carries the semantic state.
                i === safeActive
                  ? 'bg-surface-container-high p-1 shadow-soft'
                  : 'opacity-60 hover:opacity-100',
              )}
            >
              <Image
                src={img.thumb}
                alt=""
                aspect="card"
                imageRole="avatar"
                widths={[80, 160, 240]}
                sizes="(min-width: 768px) 80px, 64px"
                rounded="none"
                frameClassName="w-full bg-transparent"
                className="p-0"
                fallbackArtwork={<span aria-hidden="true">—</span>}
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
