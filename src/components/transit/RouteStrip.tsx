import { createElement, useEffect, useRef, useState, type ComponentType } from 'react';
import { useTranslation } from 'react-i18next';
import { List } from '@/components/icons';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { STICKY_UNDER_HEADER } from '@/components/layout/PageContainer';
import { StationRing } from './StationRing';
import { TRACK_BG, type Track } from './routeBulletMap';

export interface RouteStation {
  id: string;
  title: string;
  /** 1 = a station on the line (an `<h2>`), 2 = a sub-station (an `<h3>`). */
  depth?: 1 | 2;
  /** Shown before the title in the horizontal strip, after the number. */
  icon?: ComponentType<{ size?: number; 'aria-hidden'?: boolean }>;
}

interface RouteStripProps {
  stations: RouteStation[];
  activeId: string;
  /** Omitted = an ink line. Accessibility runs monochrome on purpose. */
  track?: Track;
  orientation?: 'vertical' | 'horizontal';
  appearance?: 'tabs' | 'stations' | 'reading';
  className?: string;
  /** Accessible name for the nav landmark. */
  label?: string;
  /** The reader chose a station. `pushState` fires no `hashchange`, so this is
   *  the only signal the owner gets that navigation — not scrolling — happened. */
  onNavigate?: (id: string) => void;
}

function focusStation(id: string) {
  const target = document.getElementById(id);
  if (!target) return;
  if (!target.hasAttribute('tabindex')) {
    target.setAttribute('tabindex', '-1');
    target.addEventListener('blur', () => target.removeAttribute('tabindex'), { once: true });
  }
  target.focus({ preventScroll: true });
}

/**
 * The table of contents as a route: sections are stations on a line.
 *
 * Two things here are deliberate and were both broken in the layout this
 * replaces.
 *
 * 1. Stations are `<a href="#id">`, not `<button>` + `scrollIntoView`. The old
 *    TOC never wrote a hash, so no section of any policy was linkable — you
 *    could not send someone "the data-deletion clause", only "the privacy
 *    page, scroll down". Anchors also give middle-click, open-in-new-tab and
 *    the browser's own find-on-page behaviour for free.
 * 2. `depth: 2` sub-stations render. Only `<h2>` was ever indexed, which made
 *    the Cookie Policy's three cookie categories — the part a reader is
 *    actually looking for — invisible to navigation.
 *
 * Smooth scrolling is gated on `prefers-reduced-motion`; the previous
 * implementation passed `behavior: 'smooth'` unconditionally.
 */
export function RouteStrip({
  stations,
  activeId,
  track,
  orientation = 'vertical',
  appearance = 'tabs',
  className,
  label = 'Sections',
  onNavigate,
}: RouteStripProps) {
  const listRef = useRef<HTMLOListElement | null>(null);
  const navRef = useRef<HTMLElement | null>(null);
  const lineColor = track ? TRACK_BG[track] : 'bg-foreground';

  // Station numbers count only depth-1 stops, matching the `counter-increment`
  // on `.qg-cms-body h2` — the sidebar and the prose must agree on "section 7".
  let counter = 0;
  const numbers = stations.map((s) => ((s.depth ?? 1) === 1 ? ++counter : null));

  const activeIndex = stations.findIndex((s) => s.id === activeId);
  const readingActiveId =
    stations
      .slice(0, activeIndex + 1)
      .reverse()
      .find((station) => station.depth !== 2)?.id ?? activeId;

  // Publish the sticky bar's live height as `--section-bar-h`, which the
  // section targets (SingleSection, DisclosureSection) use as their
  // scroll-margin. The root's scroll-padding-top only clears the site header,
  // so a station jump used to park the section's heading directly under this
  // bar: measured on prod, the heading's top sat at the header's bottom edge
  // (66px mobile, 82px desktop) while the bar covered 66-115px. Measured, not
  // hardcoded, because the bar's height differs by appearance and wrapping,
  // and a bar hidden at this breakpoint (`lg:hidden`) measures 0, which is
  // exactly the offset it needs there.
  useEffect(() => {
    if (orientation !== 'horizontal') return;
    const nav = navRef.current;
    if (!nav || typeof ResizeObserver === 'undefined') return;
    const root = document.documentElement;
    const publish = () =>
      root.style.setProperty(
        '--section-bar-h',
        `${Math.ceil(nav.getBoundingClientRect().height)}px`,
      );
    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(nav);
    return () => {
      observer.disconnect();
      root.style.removeProperty('--section-bar-h');
    };
  }, [orientation, appearance]);

  // Keep the active chip in view on the horizontal bar as the reader scrolls.
  useEffect(() => {
    if (orientation !== 'horizontal') return;
    const list = listRef.current;
    if (!list || (appearance === 'reading' && list.clientWidth === 0)) return;
    const el = list.querySelector<HTMLElement>(`[data-station-id="${activeId}"]`);
    if (appearance === 'reading') {
      if (!el) return;
      const item = el.getBoundingClientRect();
      const viewport = list.getBoundingClientRect();
      if (item.left < viewport.left) list.scrollLeft += item.left - viewport.left;
      else if (item.right > viewport.right) list.scrollLeft += item.right - viewport.right;
    } else {
      el?.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
    }
  }, [activeId, orientation, appearance]);

  const handleClick = (e: React.MouseEvent<HTMLAnchorElement>, id: string) => {
    // Let modified clicks (new tab, new window, download) behave natively.
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    const target = document.getElementById(id);
    if (!target) return;
    e.preventDefault();
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
    // Preserve history.state — react-router keeps its own key in there, and
    // dropping it desyncs the router's idea of where it is.
    window.history.pushState(window.history.state, '', `#${id}`);
    window.dispatchEvent(new CustomEvent('single-section-navigate', { detail: { id } }));
    // `pushState` deliberately fires no `hashchange`, so a listener on that
    // event never learns about this. Without telling the owner directly, the
    // scroll-spy would keep answering with whatever the geometry says — and a
    // jump parks its target below the trigger line, so that is the station
    // BEFORE the one just clicked.
    onNavigate?.(id);
    focusStation(id);
  };

  if (orientation === 'horizontal' && appearance === 'stations') {
    return (
      <nav
        ref={navRef}
        aria-label={label}
        className={cn(
          `sticky ${STICKY_UNDER_HEADER} z-30 flex items-center gap-2 sticky-glass`,
          className,
        )}
      >
        <ol
          ref={listRef}
          className="flex min-w-0 flex-1 items-center gap-6 overflow-x-auto py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {stations.map((station, index) => {
            const active = station.id === activeId;
            return (
              <li key={station.id} className="relative shrink-0">
                {/* A straight segment from this ring's centre to the next
                    one's. The ring is 16px, so its centre sits 8px in and 8px
                    down; the segment is 3px tall and starts at that centre
                    (start-2) and spans this item plus the gap-6 to the next
                    ring's centre. It used to be an SVG with a decorative bump
                    in the middle, stretched with preserveAspectRatio="none" to
                    whatever width each label happened to be — the bump read as
                    a glitch, not as a line. */}
                {index < stations.length - 1 && (
                  <span
                    aria-hidden="true"
                    className={cn(
                      'absolute start-2 top-1.5 h-[3px] w-[calc(100%+1.5rem)]',
                      lineColor,
                    )}
                  />
                )}
                <a
                  href={`#${station.id}`}
                  data-station-id={station.id}
                  aria-current={active ? 'true' : undefined}
                  onClick={(event) => handleClick(event, station.id)}
                  // Only the label is underlined. Underlining the anchor as well
                  // drew a second rule that also ran under the ring.
                  className={cn(
                    'group relative z-10 grid justify-items-start gap-1 text-13 no-underline',
                    active ? 'font-bold' : 'font-medium',
                  )}
                >
                  <StationRing state={active ? 'typed' : 'open'} track={track || 'blue'} />
                  <span
                    className={cn(
                      'py-1 underline-offset-4',
                      active ? 'underline' : 'group-hover:underline',
                    )}
                  >
                    {station.title}
                  </span>
                </a>
              </li>
            );
          })}
        </ol>
        {stations.length >= CONTENTS_MENU_MIN_STATIONS && (
          <ContentsMenu
            stations={stations}
            activeId={activeId}
            numbers={numbers}
            onSelect={handleClick}
          />
        )}
      </nav>
    );
  }

  if (orientation === 'horizontal') {
    return (
      <nav
        ref={navRef}
        data-appearance={appearance}
        aria-label={label}
        /* Solid paper and a hairline rule, kept inside the page gutter at
           every breakpoint so its edges line up with the cards above and
           below (it used to bleed to the viewport edge below md, which left
           it the only element on the page without side spacing).

           Both geometry values come from PageContainer, which owns the page
           frame — `PAGE_BLEED` cancels the gutter and `STICKY_UNDER_HEADER`
           clears the site header. Restating either here is how the two drift
           apart, and this comment proved its own point: it spelled out "60px
           on mobile, 64px from md", which stopped being true the moment the
           header became a floating island and moved its underside down by
           `--island-inset`. The constant is derived from
           `--header-pinned-bottom` now and carries no literal, so neither
           does this.

           Note the row below takes the gutter and NO cap — the bleed already
           landed it on the page container's box. Adding a second, narrower cap
           there is what indented SectionNav's tabs 32px on wide screens. */
        className={cn(
          `sticky ${STICKY_UNDER_HEADER} z-30 flex items-center gap-2 border-b border-border-hairline sticky-glass`,
          className,
        )}
      >
        <ol
          ref={listRef}
          className={cn(
            // Inside the page gutter like every card around it; the edge fade
            // (global rail rule in index.css) says "more this way".
            'flex h-12 min-w-0 flex-1 items-center gap-4 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
          )}
        >
          {(appearance === 'reading'
            ? stations.filter((station) => station.depth !== 2)
            : stations
          ).map((s, i) => {
            const isActive = s.id === (appearance === 'reading' ? readingActiveId : activeId);
            return (
              <li key={s.id} className="shrink-0">
                <a
                  href={`#${s.id}`}
                  data-station-id={s.id}
                  aria-current={isActive ? 'true' : undefined}
                  onClick={(e) => handleClick(e, s.id)}
                  className={cn(
                    'inline-flex items-center gap-2 whitespace-nowrap bg-muted rounded-element px-2 py-1 text-13 font-bold no-underline transition-colors',
                    isActive
                      ? 'bg-foreground text-background'
                      : 'bg-background hover:bg-surface-container',
                    s.depth === 2 && 'text-2xs',
                  )}
                >
                  {appearance !== 'reading' && numbers[i] !== null && (
                    <span className={cn('tabular-nums', !isActive && 'text-muted-foreground')}>
                      {numbers[i]}
                    </span>
                  )}
                  {s.icon && createElement(s.icon, { size: 14, 'aria-hidden': true })}
                  {s.title}
                </a>
              </li>
            );
          })}
        </ol>
        {appearance === 'reading' && (
          <span className="knowledge-section-current" aria-hidden="true">
            {stations.find((station) => station.id === activeId)?.title}
          </span>
        )}
        {(appearance === 'reading' || stations.length >= CONTENTS_MENU_MIN_STATIONS) && (
          <ContentsMenu
            stations={stations}
            activeId={activeId}
            numbers={appearance === 'reading' ? undefined : numbers}
            onSelect={handleClick}
          />
        )}
      </nav>
    );
  }

  return (
    <nav aria-label={label} className={cn('relative', className)}>
      <ol ref={listRef} className="relative flex flex-col gap-1">
        {stations.map((s, i) => {
          const isActive = s.id === activeId;
          const isPast = activeIndex > -1 && i < activeIndex;
          return (
            <li key={s.id} className="relative">
              {/* The line, one segment per gap: from this ring's centre (the
                  ring sits under pt-0.5 and is 24px tall, so its centre is
                  14px down) to the next ring's centre (this row plus the
                  gap-1 below it). It used to be one span from top-3 to
                  bottom-3 of the whole list, which ran ~18px past the last
                  ring because the last row is taller than its ring - and a
                  line that overshoots reads as "more stops below", which a
                  table of contents must not imply. */}
              {i < stations.length - 1 && (
                <span
                  aria-hidden
                  className="absolute left-0 top-3.5 flex h-[calc(100%+0.25rem)] w-6 justify-center"
                >
                  <span className={cn('h-full w-[3px]', lineColor)} />
                </span>
              )}
              <a
                href={`#${s.id}`}
                data-station-id={s.id}
                aria-current={isActive ? 'true' : undefined}
                onClick={(e) => handleClick(e, s.id)}
                // `relative` puts the ring above the absolutely positioned
                // segment, which would otherwise paint over it.
                className="group relative flex items-start gap-2 no-underline"
              >
                <span className="flex w-6 shrink-0 justify-center pt-0.5">
                  {(s.depth ?? 1) === 1 ? (
                    <StationRing
                      number={numbers[i] ?? undefined}
                      state={isActive ? 'typed' : isPast ? 'done' : 'open'}
                      track={track ?? 'pink'}
                      // Without a track the whole line is ink, so an active
                      // "typed" ring would be a pink dot on an ink line. Fill
                      // it with ink instead and let the plate carry the state.
                      className={cn(isActive && !track && 'bg-foreground text-background')}
                    />
                  ) : (
                    // Sub-stations take a smaller marker so the eye reads the
                    // hierarchy before it reads the indent. It needs an ink
                    // edge: a paper dot with no outline, sitting on the line,
                    // reads as a GAP in the line rather than a stop on it —
                    // which is what it did, every sub-section breaking the
                    // track into dashes. `transit-marker` opts it out of the
                    // borderless-surface rule in index.css, which otherwise
                    // makes every 2px border transparent.
                    <span
                      aria-hidden
                      className={cn(
                        'transit-marker mt-1 inline-block h-2.5 w-2.5 rounded-full border-2 border-foreground',
                        isActive || isPast ? 'bg-foreground' : 'bg-background',
                      )}
                    />
                  )}
                </span>
                <span
                  className={cn(
                    // NO transition on this pair. The active state swaps the
                    // label to paper-on-ink, and while that fade runs the two
                    // interpolate together: at ~17% they are #717170 on
                    // #d1d1cd, which is 3.19:1 and a serious axe
                    // color-contrast failure. `motion-reduce:transition-none`
                    // did not settle it — the nightly still caught the exact
                    // same pair, so the guard is not reliable here. A hard
                    // state has no mid-state to sample, and hard states are
                    // what the subway system does everywhere else anyway.
                    'min-w-0 flex-1 rounded-element px-2 py-1 text-left text-13 leading-snug',
                    s.depth === 2 && 'ml-4 text-2xs',
                    isActive
                      ? 'bg-foreground font-bold text-background'
                      : 'text-muted-foreground group-hover:bg-surface-container group-hover:text-foreground',
                  )}
                >
                  {s.title}
                </span>
              </a>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** A horizontal strip shows only what fits; past this many stations the rest
 *  sit offscreen on a phone, so the strip also offers the whole list. */
export const CONTENTS_MENU_MIN_STATIONS = 4;

/**
 * The complete table of contents behind one button, for the horizontal strip.
 * Measured on prod (2026-11-27, 390px): three of six section links fit the
 * Zurich city strip and the rest were reachable only by side-scrolling a bar
 * with a hidden scrollbar. The menu reuses the strip's own anchors and click
 * handler, so a station here and a station in the strip cannot disagree.
 */
export function ContentsMenu({
  stations,
  activeId,
  numbers,
  onSelect,
}: {
  stations: { id: string; title: React.ReactNode; depth?: 1 | 2 }[];
  activeId: string;
  /** Station numbers, aligned with `stations`; omit for an unnumbered list. */
  numbers?: (number | null)[];
  onSelect: (e: React.MouseEvent<HTMLAnchorElement>, id: string) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const selectedStation = useRef<string | null>(null);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="inline-flex min-h-11 shrink-0 items-center gap-2 rounded-element px-2 text-13 font-bold hover:bg-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <List size={16} aria-hidden="true" />
          {t('common.contents', 'Contents')}
          <span className="sr-only">
            {t('common.contentsCount', '({{count}} sections)', { count: stations.length })}
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className="w-72 max-w-[calc(100vw-2rem)] p-2"
        onCloseAutoFocus={(event) => {
          if (!selectedStation.current) return;
          event.preventDefault();
          focusStation(selectedStation.current);
          selectedStation.current = null;
        }}
      >
        <ol className="flex max-h-[60vh] flex-col gap-1 overflow-y-auto">
          {stations.map((s, i) => (
            <li key={s.id}>
              <a
                href={`#${s.id}`}
                aria-current={s.id === activeId ? 'true' : undefined}
                onClick={(e) => {
                  onSelect(e, s.id);
                  selectedStation.current = e.defaultPrevented ? s.id : null;
                  setOpen(false);
                }}
                className={cn(
                  'flex min-h-11 items-center gap-2 rounded-element px-2 text-13 no-underline hover:bg-surface-container',
                  s.id === activeId &&
                    'bg-foreground font-bold text-background hover:bg-foreground',
                  s.depth === 2 && 'ps-6 text-2xs',
                )}
              >
                {numbers?.[i] != null && <span className="tabular-nums">{numbers[i]}</span>}
                {s.title}
              </a>
            </li>
          ))}
        </ol>
      </PopoverContent>
    </Popover>
  );
}
