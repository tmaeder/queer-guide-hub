import { KnowledgeBento } from '@/components/knowledge/KnowledgeBento';
import { DetailMasthead } from './DetailMasthead';
import type { TransitIconName } from './transitIconPaths';
import {
  PageContainer,
  SECTION_SCROLL_MARGIN,
  STICKY_UNDER_HEADER,
} from '@/components/layout/PageContainer';
import { cn } from '@/lib/utils';

/**
 * The single-page shell — spine parts S2/S3 plus the two-column frame every
 * one of the thirteen types uses ("Content Singles Spec.dc.html").
 *
 * The spec's first rule is the reason this exists: "Module order is fixed
 * across types. A rider who learns one single has learned all thirteen." A
 * page that assembles its own layout can drift; a page that fills `body` and
 * `rail` slots cannot.
 *
 * The 360px rail is the spec's own width and collapses UNDER the body on
 * mobile — "Every single works at 390px with the same modules in the same
 * order, stacked. No mobile-only cuts." So the rail is a sibling that reflows,
 * never a `hidden lg:block` that silently drops content on a phone.
 */
export function SinglePage({
  type,
  eyebrow,
  letter,
  glyph,
  title,
  status,
  lead,
  tags,
  action,
  summary,
  backdrop,
  headerMedia,
  renderCover,
  purchase,
  body,
  rail,
  footer,
  className,
  density = 'default',
  layout = 'default',
  reading,
  readingTail,
}: {
  type: string;
  layout?: 'default' | 'knowledge' | 'editorial' | 'product' | 'destination' | 'experience';
  reading?: React.ReactNode;
  readingTail?: React.ReactNode;
  eyebrow?: React.ReactNode;
  letter?: string;
  /** Subject glyph for the eyebrow — see `DetailMasthead`. */
  glyph?: TransitIconName;
  title: string;
  status?: string;
  lead?: React.ReactNode;
  /** S4 — one unstyled array, equal weight, never truncated. */
  tags?: React.ReactNode;
  /** S5 — one concrete verb. */
  action?: React.ReactNode;
  /** The decision summary: the handful of facts the visitor needs to act
   *  (when/where/price for an event, hours/appointment for a service, seller
   *  and price for a product). Rendered directly above the action so the
   *  facts and the verb read as one block, on every type, in one place. */
  summary?: React.ReactNode;
  /** Decorative art drawn behind the masthead block — e.g. a city's own
   *  transit network. Must be `aria-hidden`; it is positioned, never read. */
  backdrop?: React.ReactNode;
  /** Destination photograph beside the title on desktop, below it on phones. */
  headerMedia?: React.ReactNode;
  renderCover?: (heading: React.ReactNode) => React.ReactNode;
  /** Product price, seller destination and purchase disclosures beside the gallery. */
  purchase?: React.ReactNode;
  body: React.ReactNode;
  rail?: React.ReactNode;
  /** S8 — safety footer. */
  footer?: React.ReactNode;
  className?: string;
  /** Compact opening and section rhythm for task-first location pages. */
  density?: 'default' | 'compact' | 'dense';
}) {
  const isDestinationLayout = layout === 'destination';
  const isKnowledgeLayout = layout === 'knowledge' || layout === 'editorial';
  const masthead = (
    <>
      {isKnowledgeLayout ? (
        <header className="knowledge-bento-masthead">
          <div className="knowledge-bento-title-line">
            <h1>{title}</h1>
            {status && <span className="knowledge-bento-status">{status}</span>}
          </div>
          {lead && <p className="knowledge-bento-lede">{lead}</p>}
        </header>
      ) : (
        <DetailMasthead
          type={type}
          letter={letter}
          eyebrow={eyebrow}
          glyph={glyph}
          title={title}
          status={status}
          lead={lead}
          compact={density !== 'default'}
          size={
            layout === 'experience'
              ? 'destination'
              : layout === 'product'
                ? 'product'
                : isDestinationLayout
                  ? 'destination'
                  : density === 'dense'
                    ? 'compact'
                    : 'default'
          }
        />
      )}
      {summary && (
        <div data-testid="single-summary" className={density === 'dense' ? 'mt-2' : 'mt-4'}>
          {summary}
        </div>
      )}
      {action && (
        <div
          className={cn(
            'flex flex-wrap items-center gap-2',
            isKnowledgeLayout && 'knowledge-bento-actions',
            density === 'compact' ? 'mt-4' : 'mt-6',
          )}
        >
          {action}
        </div>
      )}
      {/* Tags follow the action: a long classification row (sixteen
          service tags on a support organisation, measured 2026-11-27) must
          not stand between the visitor and the one thing they came to do. */}
      {tags && !renderCover && (
        <div
          className={
            isKnowledgeLayout ? 'knowledge-bento-notes' : density === 'dense' ? 'mt-2' : 'mt-4'
          }
        >
          {tags}
        </div>
      )}
    </>
  );

  const opening = (
    <div
      className={cn(
        isKnowledgeLayout
          ? 'knowledge-bento-opening'
          : isDestinationLayout
            ? 'flex min-w-0 flex-col justify-center p-6 md:p-8 [&_h1]:font-sans [&_h1]:font-bold [&_h1]:tracking-tight'
            : layout === 'product'
              ? 'rounded-panel bg-card p-6 text-card-foreground md:p-8'
              : 'border-b border-border-hairline',
        layout !== 'product' &&
          !isDestinationLayout &&
          (layout === 'experience'
            ? 'py-8'
            : density === 'dense'
              ? 'py-4'
              : density === 'compact'
                ? 'py-6'
                : 'py-8'),
        // `isolate` gives the backdrop's -z-10 a stacking context of its
        // own, so it sits under the masthead text without dropping below
        // the page ground.
        backdrop && 'relative isolate',
      )}
    >
      {backdrop && (
        <div
          data-testid="single-backdrop"
          aria-hidden
          className="pointer-events-none absolute inset-y-0 right-0 -z-10 w-full opacity-20 md:w-3/5 md:opacity-35"
        >
          {backdrop}
        </div>
      )}
      {headerMedia && layout === 'experience' ? (
        <div className="grid items-center gap-8 lg:grid-cols-2 lg:gap-12">
          <div className="min-w-0 overflow-hidden rounded-container bg-card">{headerMedia}</div>
          <div className="min-w-0">{masthead}</div>
        </div>
      ) : headerMedia && layout === 'default' ? (
        <div className="grid items-center gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:gap-12">
          <div className="min-w-0">{masthead}</div>
          <div className="min-w-0">{headerMedia}</div>
        </div>
      ) : (
        masthead
      )}
    </div>
  );

  return (
    /* `flush` — the single owns its own vertical rhythm: each of the three
       spine blocks below carries `py-8` and the rules between them have to sit
       on those edges, so a container-level `py-*` would double the first and
       last gap. */
    <PageContainer
      as="article"
      flush
      data-single-page=""
      className={cn(
        isKnowledgeLayout && 'knowledge-bento',
        layout === 'editorial' && 'knowledge-topic',
        className,
      )}
    >
      <KnowledgeBento enabled={layout === 'knowledge'}>
        {isDestinationLayout ? (
          <div className="knowledge-destination my-4 grid overflow-hidden rounded-panel bg-card text-foreground lg:has-[figure_img]:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
            {headerMedia && <div className="min-w-0 not-has-[img]:hidden">{headerMedia}</div>}
            {opening}
          </div>
        ) : layout === 'product' ? (
          <div className="grid items-start gap-4 py-4 md:py-6 lg:grid-cols-2">
            {headerMedia && (
              <div className={cn('min-w-0 lg:sticky', STICKY_UNDER_HEADER)}>{headerMedia}</div>
            )}
            <div className="flex min-w-0 flex-col gap-4">
              {opening}
              {purchase}
              {body}
              {rail && (
                <aside data-testid="single-rail" className="flex flex-col gap-4">
                  {rail}
                </aside>
              )}
            </div>
          </div>
        ) : layout === 'default' || layout === 'experience' ? (
          opening
        ) : null}

        {layout === 'editorial' ? (
          <>
            <div
              className={cn('knowledge-topic-hero', headerMedia && 'knowledge-topic-hero-media')}
            >
              {/* Content notes must precede a large cover, not follow its media or actions. */}
              {renderCover && tags && <div className="knowledge-bento-notes">{tags}</div>}
              {renderCover ? renderCover(masthead) : opening}
              {headerMedia && <div className="knowledge-topic-photo">{headerMedia}</div>}
            </div>
            <div className="knowledge-topic-columns">
              <div className="knowledge-topic-main">
                {reading && <div className="knowledge-topic-reading">{reading}</div>}
                {readingTail && <div className="knowledge-bento-modules">{readingTail}</div>}
              </div>
              {rail && (
                <aside data-testid="single-rail" className="knowledge-topic-rail">
                  {rail}
                </aside>
              )}
            </div>
            <div className="knowledge-bento-modules knowledge-topic-body">{body}</div>
          </>
        ) : layout === 'knowledge' ? (
          <>
            <div className="knowledge-bento-lead">
              <div className="knowledge-bento-main">
                <div className="knowledge-bento-story">
                  {opening}
                  {reading && <div className="knowledge-bento-reading">{reading}</div>}
                  {headerMedia && (
                    <div className="knowledge-bento-media knowledge-bento-context">
                      {headerMedia}
                    </div>
                  )}
                </div>
                {readingTail && <div className="knowledge-bento-modules">{readingTail}</div>}
              </div>
              {rail && (
                <aside data-testid="single-rail" className="knowledge-bento-rail">
                  {rail}
                </aside>
              )}
            </div>
            <div className="knowledge-bento-modules">{body}</div>
          </>
        ) : layout !== 'product' ? (
          <>
            {/* The 360px track is declared only when there IS a rail. Declaring it
          unconditionally reserved the column for a rail that never came, so a
          single with no rail (the venue) rendered its content at 984px of a
          1440px viewport with 360px of nothing beside it. */}
            <div
              className={cn(
                'grid grid-cols-1',
                isDestinationLayout || density === 'dense' ? 'gap-4' : 'gap-8',
                isDestinationLayout
                  ? 'pb-4'
                  : density === 'dense'
                    ? 'py-4'
                    : density === 'compact'
                      ? 'py-6'
                      : 'py-8',
                rail && 'lg:grid-cols-[1fr_360px]',
              )}
            >
              <div
                className={cn(
                  'flex min-w-0 flex-col',
                  isDestinationLayout &&
                    '[&>section]:rounded-panel [&>section]:bg-card [&>section]:p-6 [&>section]:text-card-foreground md:[&>section]:p-8 [&>nav]:rounded-panel [&>nav]:bg-card [&>nav]:p-4',
                  isDestinationLayout || density === 'dense'
                    ? 'gap-4'
                    : density === 'compact'
                      ? 'gap-6 md:gap-8'
                      : 'gap-10',
                )}
              >
                {body}
              </div>
              {/* The testid exists because `article aside` is NOT unique: a signed-in
            visitor whose trip covers this destination also gets
            TripCoveringBanner, which is an <aside> inside the same <article>.
            A locator that matches "the aside" is ambiguous exactly when a
            reader has a trip — see e2e/singles.spec.ts. Deliberately not an
            aria-label: an <aside> nested in an <article> is only a
            `complementary` landmark once it HAS an accessible name, so naming
            this one would add a landmark to the a11y tree to satisfy a test. */}
              {rail && (
                <aside data-testid="single-rail" className="flex flex-col gap-4">
                  {rail}
                </aside>
              )}
            </div>
          </>
        ) : null}

        {footer && (
          // `empty:hidden`: a footer whose modules all self-hide (a product with
          // no recommendations) must not leave a ruled, padded empty band.
          <div
            className={cn(
              isKnowledgeLayout
                ? 'knowledge-bento-footer empty:hidden'
                : isDestinationLayout
                  ? 'flex flex-col gap-4 [&>div>section]:rounded-panel [&>div>section]:bg-card [&>div>section]:p-6 md:[&>div>section]:p-8'
                  : layout === 'product'
                    ? 'flex flex-col gap-4 empty:hidden'
                    : 'border-t border-border-hairline empty:hidden',
              layout === 'product' || isDestinationLayout
                ? 'pb-4'
                : density === 'dense'
                  ? 'py-4'
                  : 'py-8',
            )}
          >
            {footer}
          </div>
        )}
      </KnowledgeBento>
    </PageContainer>
  );
}

/**
 * A body section with the shared heading rank. Every module on every type sits
 * under one of these, so the h2 level and spacing cannot drift per page.
 *
 * `compact` keeps the h2 token (the rank table stays intact — a demoted
 * section is still a section) and only tightens the internal spacing; it marks
 * context modules (stats, news) whose content is already row-shaped.
 */
export function SingleSection({
  id,
  title,
  note,
  variant = 'default',
  children,
  className,
}: {
  /** Anchor target, so a RouteStrip station can link straight to this band
   *  without the caller wrapping it in a div just to hold the id. */
  id?: string;
  title: string;
  note?: string;
  variant?: 'default' | 'compact' | 'product';
  children: React.ReactNode;
  className?: string;
}) {
  return (
    // Clears the sticky section bar as well as the header (which the root's
    // scroll-padding-top already covers); see `--section-bar-h` in RouteStrip.
    <section id={id} className={cn(SECTION_SCROLL_MARGIN, className)}>
      <h2
        className={
          variant === 'product'
            ? 'font-sans text-lg font-semibold leading-tight md:text-title'
            : 'font-display text-headline leading-tight'
        }
      >
        {title}
      </h2>
      {note && <p className="mt-1 text-13 leading-relaxed text-muted-foreground">{note}</p>}
      <div className={variant === 'compact' ? 'mt-2' : 'mt-4'}>{children}</div>
    </section>
  );
}

/**
 * Sticky tail of the rail. The aside stretches to the full body height (grid
 * default), which used to mean 80%+ of the column was empty AND the vertical
 * route rail scrolled away 1,500px in — an 8-section page lost its navigation
 * for most of its length. Wrapping the TOC (+ provenance) in this group lets
 * it travel with the reader through the whole stretched column.
 *
 * Sticky, not fixed: it stays inside the aside's bounds, so it can never
 * overlap the footer. Callers keep non-following modules (map, verdict) as
 * ordinary siblings ABOVE the group. Pins to `STICKY_UNDER_HEADER`, not a raw
 * top offset — a raw `top-8` slides the TOC under the pinned header.
 */
export function StickyRailGroup({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col gap-4 lg:sticky', STICKY_UNDER_HEADER, className)}>
      {children}
    </div>
  );
}
