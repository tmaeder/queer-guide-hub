import * as React from 'react';
import type { LucideIcon } from '@/components/icons';
import { cn } from '@/lib/utils';
import { Image } from './Image';

// MotionCard lives in a sibling file so importing Card doesn't drag
// framer-motion into the consumer's bundle. Re-exported below for the
// few call sites that opt into the hover-lift variant.
export { MotionCard } from './MotionCard';

interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  /**
   * `true` — the card reacts to hovering itself.
   * `'group'` — the card reacts to hovering an ancestor marked `group`. Use this
   * whenever the card's click target is an absolutely-positioned overlay link
   * rendered as a SIBLING of the card (the card-overlay convention): the overlay
   * covers the card, so the pointer never puts the card in its own hover chain
   * and plain `hover:` silently never fires. `CardHoverEffect` is the `group`.
   */
  hoverable?: boolean | 'group';
}

/**
 * Subway-map card, soft edition: paper fill on a frame-grey page, 18px
 * corners, one soft shadow, and NO border.
 *
 * The border is gone on purpose (soft re-skin 2026-08-17, Brand Guidelines
 * §02b "Surfaces without cages"). What replaces it is the pair below —
 * `bg-card` sitting one tonal rung above `--background`, plus `shadow-soft`.
 * Those two are a unit: remove either and the card stops reading as a surface
 * at all rather than merely reading flatter. That is also why the REST shadow
 * is baked in here while the hover shadow lives in `.card-lift` — a
 * non-interactive card still has to be a card.
 *
 * Interactive cards additionally take `.card-lift` (hover translate + deeper
 * elevation) via className — deliberately NOT baked in, lift is opt-in per
 * surface.
 */
const Card = React.forwardRef<HTMLDivElement, CardProps>(
  ({ className, children, hoverable, ...props }, ref) => (
    <div
      ref={ref}
      // A stable hook for the design guards. e2e/design-system.spec.ts used to
      // probe `.bg-card`, which is a UTILITY, not this component — and the soft
      // re-skin put `bg-card` on ~70 more elements, so "the first .bg-card on
      // the page" stopped meaning "a Card" and started differing between the
      // dev server and the CI build. Three guards failed on an element that was
      // never a card. Assert on the component, not on one of its classes.
      data-slot="card"
      className={cn(
        // `group/card` scopes StationBadge's hide-when-a-plate-shows rule to THIS
        // card; an unnamed `group` matches any ancestor, so a section that is
        // itself a group would let one card's plate hide every card's badge.
        'group/card bg-card text-card-foreground rounded-container shadow-soft transition-all duration-fast ease-[cubic-bezier(0.22,1,0.36,1)]',
        hoverable === 'group' && 'group-hover:bg-surface-container-low',
        hoverable === true && 'card-lift cursor-pointer',
        className,
      )}
      {...props}
    >
      {children}
    </div>
  ),
);
Card.displayName = 'Card';

/* ── CardImage ──────────────────────────────────────────────────────── */

interface CardImageProps {
  src?: string | null;
  alt: string;
  height?: number;
  /** Opt in on public catalogue cards only. Explicit height and missing-source slots still win. */
  intrinsicPhoto?: boolean;
  fallbackIcon?: LucideIcon;
  children?: React.ReactNode;
  className?: string;
  /**
   * Eager-load (above-the-fold). Sets loading="eager" +
   * fetchpriority="high" so the browser can't skip the request when
   * the card lives inside a transformed parent (CardHoverEffect's
   * translateZ) that confuses native lazy loading.
   */
  priority?: boolean;
}

/**
 * Thin compatibility wrapper over the unified {@link Image} component. Existing
 * consumers keep their `src`/`height`/`fallbackIcon` API unchanged but now gain
 * responsive Cloudflare srcset and the deterministic on-brand fallback for free.
 * `fallbackIcon` remains accepted for API compatibility but, as before, a missing
 * image falls back to the curated photo pool rather than an icon tile.
 */
const CardImage = ({
  src,
  alt,
  height,
  intrinsicPhoto = false,
  fallbackIcon: _FallbackIcon,
  children,
  className,
  priority = false,
}: CardImageProps) => (
  <Image
    src={src ?? undefined}
    alt={alt}
    heightPx={height ?? (intrinsicPhoto && src ? undefined : 200)}
    imageRole="cover"
    rounded="top"
    priority={priority}
    className={className}
  >
    {children}
  </Image>
);
CardImage.displayName = 'CardImage';

const CardHeaderCompat = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, children, ...props }, ref) => (
    <div ref={ref} className={cn('flex flex-col gap-1.5 p-6', className)} {...props}>
      {children}
    </div>
  ),
);
CardHeaderCompat.displayName = 'CardHeader';

const CardTitle = React.forwardRef<
  HTMLHeadingElement,
  React.HTMLAttributes<HTMLHeadingElement> & {
    /** Optional leading icon, muted, sized to the title. */
    icon?: React.ComponentType<{ size?: number; className?: string; 'aria-hidden'?: boolean }>;
    /** Heading level. A card that IS the page (the sign-in card) is its h1. */
    as?: 'h1' | 'h2' | 'h3';
  }
>(({ className, children, icon: Icon, as: Heading = 'h3', ...props }, ref) => (
  <Heading
    ref={ref}
    className={cn(
      'text-lg font-semibold leading-none tracking-tight',
      Icon && 'flex items-center gap-2.5',
      className,
    )}
    {...props}
  >
    {Icon && <Icon size={18} aria-hidden className="shrink-0 text-muted-foreground" />}
    {children}
  </Heading>
));
CardTitle.displayName = 'CardTitle';

const CardDescription = React.forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLParagraphElement>
>(({ className, children, ...props }, ref) => (
  <p ref={ref} className={cn('text-sm text-muted-foreground', className)} {...props}>
    {children}
  </p>
));
CardDescription.displayName = 'CardDescription';

const CardContent = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, children, ...props }, ref) => (
    <div ref={ref} className={cn('px-6 pb-6 pt-0', className)} {...props}>
      {children}
    </div>
  ),
);
CardContent.displayName = 'CardContent';

const CardFooter = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, children, ...props }, ref) => (
    <div ref={ref} className={cn('flex items-center px-6 pt-0', className)} {...props}>
      {children}
    </div>
  ),
);
CardFooter.displayName = 'CardFooter';

export {
  Card,
  CardImage,
  CardHeaderCompat as CardHeader,
  CardFooter,
  CardTitle,
  CardDescription,
  CardContent,
};
