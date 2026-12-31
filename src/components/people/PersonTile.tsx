import type { ReactNode } from 'react';
import { Card } from '@/components/ui/card';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { cn } from '@/lib/utils';
import { PhotoDecor } from '@/components/people/PhotoDecor';
import { MemberPhotoImg } from '@/components/people/MemberPhotoImg';

/**
 * One person in a People grid, shared by the Everyone (member directory) and
 * Dating views (docs/plans/2026-12-11-meet-people-dating-merge-design.md).
 *
 * The shell owns what must be identical in both: the card, the name and meta
 * lines, the "active now" mark, the corner action and the card-wide link. The
 * link is an overlay SIBLING of the card, never a wrapper, so the corner
 * action and any links in `children` are not nested inside an <a>
 * (axe nested-interactive, WCAG 4.1.2). `no-underline` on it is load-bearing:
 * `li a:not(.no-underline)` in index.css forces position:relative.
 *
 * Layouts:
 * - `photo`: a square photo on top, compact name and meta. The People list
 *   uses it with Dating on and off, so the card looks the same in both
 *   (2026-12-11); only the extras differ.
 * - `row`: a round avatar beside the name, for roomier lists.
 */
export function PersonTile({
  name,
  href,
  meta,
  media,
  layout,
  active = false,
  corner,
  children,
}: {
  name: string;
  href: string;
  meta?: string | null;
  media: ReactNode;
  layout: 'photo' | 'row';
  /** Active within the last half hour. Shown as a dot plus screen-reader text. */
  active?: boolean;
  /** One control pinned top-right, above the card link. */
  corner?: ReactNode;
  children?: ReactNode;
}) {
  // A heading in the roomy directory card (one per member), plain text in the
  // dense photo grid, matching what each view rendered before the merge.
  const Name = layout === 'row' ? 'h3' : 'span';
  const nameLine = (
    <>
      <Name
        className={cn(
          'm-0 flex min-w-0 items-center gap-1.5 font-bold',
          layout === 'photo' ? 'text-13 leading-5' : 'text-title leading-tight',
        )}
      >
        {active && (
          <span
            className="h-2 w-2 shrink-0 rounded-full bg-foreground"
            title="Active now"
            aria-hidden
          />
        )}
        <span className="truncate">{name}</span>
      </Name>
      {active && <span className="sr-only">Active now</span>}
      {/* Always rendered in the photo layout so a tile without meta keeps its
          shape. It wraps to two lines rather than truncating: on a three-column
          phone grid "Vers top · 30–34" was cut to "Vers top · 30–…", hiding the
          age. Tiles in a grid row stretch to one height, so they still end level. */}
      {(meta || layout === 'photo') && (
        <span
          className={cn(
            'text-muted-foreground',
            layout === 'photo' ? 'line-clamp-2 min-h-4 text-xs leading-4' : 'truncate text-13',
          )}
        >
          {meta}
        </span>
      )}
    </>
  );

  return (
    <li className={cn('group relative', layout === 'row' && 'h-full')}>
      {layout === 'photo' ? (
        <Card className="photo-summary flex flex-col overflow-hidden p-0 transition-colors group-hover:bg-muted/40">
          {media}
          <div className="flex min-w-0 flex-1 flex-col gap-0.5 px-2 pb-2 pt-1.5">
            {nameLine}
            {children && <div className="mt-1 flex min-w-0 flex-col gap-1.5">{children}</div>}
          </div>
        </Card>
      ) : (
        <Card className="flex h-full flex-col gap-4 p-4 transition-colors group-hover:bg-muted/40">
          <div className={cn('flex items-center gap-4', corner && 'pr-12')}>
            <div className="relative shrink-0">{media}</div>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">{nameLine}</div>
          </div>
          {/* Body sections sit closer to each other than to the header; the
              last one can push itself to the bottom with mt-auto. */}
          {children && <div className="flex flex-1 flex-col gap-2">{children}</div>}
        </Card>
      )}
      <LocalizedLink
        to={href}
        aria-label={name}
        className="absolute inset-0 rounded-container no-underline focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      {corner && (
        <div
          className={cn('absolute z-10', layout === 'photo' ? 'right-0 top-0' : 'right-3 top-3')}
        >
          {corner}
        </div>
      )}
    </li>
  );
}

function Initial({ name }: { name: string }) {
  return (
    <div
      className="flex h-full w-full items-center justify-center text-headline font-bold text-muted-foreground"
      aria-hidden
    >
      {name.charAt(0).toUpperCase()}
    </div>
  );
}

/** The square photo for the `photo` layout, with an initial when there is none. */
export function PersonPhoto({
  name,
  src,
  badge,
  decorUserId,
  mark,
}: {
  name: string;
  src?: string | null;
  /** A short label over the bottom-left of the photo. */
  badge?: ReactNode;
  /** Draws this member's flags and hanky in the top-left corner. */
  decorUserId?: string;
  /** A small round mark in the bottom-right corner (verified). */
  mark?: ReactNode;
}) {
  return (
    <div className="relative aspect-square bg-surface-container has-[img]:aspect-auto has-[img]:bg-transparent">
      {src ? (
        <MemberPhotoImg
          src={src}
          loading="lazy"
          className="h-auto max-h-96 w-full object-contain"
          fallback={<Initial name={name} />}
        />
      ) : (
        <Initial name={name} />
      )}
      {decorUserId && <PhotoDecor userId={decorUserId} />}
      {badge && (
        <span className="absolute bottom-1.5 left-1.5 rounded-badge bg-card/90 px-1.5 py-0.5 text-2xs font-bold uppercase tracking-wide shadow-soft">
          {badge}
        </span>
      )}
      {mark && <span className="absolute bottom-1.5 right-1.5">{mark}</span>}
    </div>
  );
}
