import { useCallback, useId, useState, type MouseEvent } from 'react';
import { useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import {
  BottomNavSheet,
  NAV_SHEET_HEADING,
  NavSheetTile,
} from '@/components/layout/bottom-nav/BottomNavSheet';
import { LocalizedLink } from '@/components/routing/LocalizedLink';
import { AuthDialog } from '@/components/auth/AuthDialog';
import { Button } from '@/components/ui/button';
import {
  DESTINATIONS,
  FOOTER_ONLY_DESTINATIONS,
  INTENT_NAV,
  INTENT_TRACK,
  isIntentActive,
  type NavIcon,
} from '@/config/navigation';
import { ChevronDown, HeartHandshake, LifeBuoy } from '@/components/icons';
import { StationRing } from '@/components/transit/StationRing';
import { TRACK_BG, TRACK_TEXT, type Track } from '@/components/transit/routeBulletMap';
import { useAuth } from '@/hooks/useAuth';
import { useMotionTokens } from '@/lib/motion';
import { cn } from '@/lib/utils';

interface MobileNavSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Tap-opened: focus the sheet itself rather than ringing its first control. */
  openedByPointer?: boolean;
}

/** Not listed here: Drag Race was dropped from this sheet on request (the page
 *  stays at /competitions), and the drug-interaction and STI guides (2026-11-24);
 *  all three stay in the desktop Knowledge menu and their pages are unchanged. */
const HIDDEN_HERE = new Set(['/competitions', '/tags/interactions', '/tags/sti-guide']);

/** Icons for the pinned support row, by route. */
const SUPPORT_ICON: Record<string, NavIcon> = {
  '/help': LifeBuoy,
  '/organizations': HeartHandshake,
};

interface Station {
  to: string;
  label: string;
  /** The intent's own landing page, added here rather than in the config. */
  overview?: boolean;
}

interface Line {
  id: string;
  to: string;
  icon: NavIcon;
  label: string;
  track: Track;
  active: boolean;
  stations: Station[];
}

/**
 * Bottom discovery sheet behind the dock's Browse tab.
 *
 * Each intent is a LINE and its sections are its STATIONS, drawn as a short
 * route in the intent's track colour. Lines are collapsed to one row each, so
 * the whole sheet fits a phone screen; the line the reader is on opens by
 * default, so sibling sections stay one tap away.
 *
 * Why not every section as chips (the previous layout): 7 intents and ~27
 * sections measured 864px of content in a 564px sheet on an iPhone 13, so
 * Support — the one destination a safety-first site must never hide — sat
 * below the fold, and the heading rows were links that read as labels.
 *
 * Support is pinned to the sheet's foot instead of being a line: it is always
 * visible, and it carries no track colour, like the help pages themselves.
 */
export function MobileNavSheet({ open, onOpenChange, openedByPointer }: MobileNavSheetProps) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [authOpen, setAuthOpen] = useState(false);
  const { pathname } = useLocation();
  const baseId = useId();
  const { reduced } = useMotionTokens();
  // The dialog mounts the list afresh on every open, so attaching it IS "the
  // sheet just opened": bring the reader's own station into view.
  const listRef = useCallback((node: HTMLUListElement | null) => {
    node
      ?.querySelector<HTMLElement>('ol:not([hidden]) [aria-current="page"]')
      ?.scrollIntoView({ block: 'nearest' });
  }, []);
  // Same locale strip the footer uses, so "am I on this route" is answered the
  // same way on both surfaces.
  const localePath = pathname.replace(/^\/(?:[a-z]{2}\/)?/, '/');
  const isHere = (to: string) => localePath === to;

  const close = () => onOpenChange(false);

  const lines: Line[] = INTENT_NAV.map((i) => {
    const children = i.children.filter((c) => !HIDDEN_HERE.has(c.to));
    // The intent's own page is a station too. Where a child already IS that
    // page (Meet → Meetups, Shop → Marketplace) it is not repeated.
    const stations: Station[] = [
      ...(children.some((c) => c.to === i.to)
        ? []
        : [{ to: i.to, label: t('header.mobileNav.overview', 'Overview'), overview: true }]),
      ...children.map((c) => ({ to: c.to, label: t(c.labelKey, c.fallback) })),
    ];
    return {
      id: i.id,
      to: i.to,
      icon: i.icon,
      label: t(i.labelKey, i.fallback),
      track: INTENT_TRACK[i.id] ?? 'pink',
      // A station counts too: /events is a Going-out station but not one of
      // that intent's activePrefixes, and the reader is still on that line.
      active:
        isIntentActive(i, localePath) ||
        stations.some((s) => localePath === s.to || localePath.startsWith(`${s.to}/`)),
      stations,
    };
  });

  const support = FOOTER_ONLY_DESTINATIONS[0];
  const covered = new Set([
    ...lines.flatMap((l) => l.stations.map((s) => s.to)),
    ...support.children.map((c) => c.to),
  ]);
  const leftovers = DESTINATIONS.filter((d) => !covered.has(d.to) && !HIDDEN_HERE.has(d.to));

  // Open the reader's current line each time the sheet opens. Adjusted during
  // render rather than in an effect, so the first painted frame is already right.
  const currentLineId = lines.find((l) => l.active)?.id ?? null;
  const [openLine, setOpenLine] = useState<string | null>(currentLineId);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setOpenLine(currentLineId);
  }

  const toggleLine = (id: string, event: MouseEvent<HTMLButtonElement>) => {
    if (openLine === id) {
      setOpenLine(null);
      return;
    }
    setOpenLine(id);
    // Opening a line below the fold would otherwise reveal its stations
    // off-screen. The click's update commits before the next frame.
    const row = event.currentTarget;
    requestAnimationFrame(() =>
      row.scrollIntoView({ block: 'start', behavior: reduced ? 'auto' : 'smooth' }),
    );
  };

  return (
    <>
      <BottomNavSheet
        open={open}
        onOpenChange={onOpenChange}
        openedByPointer={openedByPointer}
        title={t('header.mobileNav.menuTitle', 'All sections')}
        description={t(
          'header.mobileNav.menuDescription',
          'Jump to any section, switch language or theme.',
        )}
      >
        <div className="flex flex-col gap-2">
          <ul ref={listRef} className="flex flex-col">
            {lines.map((line) => {
              const Icon = line.icon;
              const disc = (
                // Track disc: ink ring gates the fill (WCAG 1.4.11).
                <span
                  aria-hidden
                  className={cn(
                    'grid size-8 shrink-0 place-items-center rounded-full border-2 border-track-ring',
                    TRACK_BG[line.track],
                    TRACK_TEXT[line.track],
                  )}
                >
                  <Icon size={16} aria-hidden />
                </span>
              );
              const rowClass =
                'flex min-h-14 w-full items-center gap-2.5 rounded-element px-1.5 py-1.5 text-start no-underline transition-colors';

              // A line with one station (News) is just a link: a disclosure
              // that reveals a single row is an extra tap for nothing.
              if (line.stations.length <= 1) {
                return (
                  <li key={line.id}>
                    <LocalizedLink
                      to={line.to}
                      onClick={close}
                      aria-current={isHere(line.to) ? 'page' : undefined}
                      className={cn(
                        rowClass,
                        isHere(line.to) ? 'bg-foreground text-background' : 'hover:bg-muted',
                      )}
                    >
                      {disc}
                      <span className="min-w-0 flex-1 text-15 font-bold">{line.label}</span>
                    </LocalizedLink>
                  </li>
                );
              }

              const expanded = openLine === line.id;
              const panelId = `${baseId}-${line.id}`;
              return (
                <li key={line.id}>
                  <button
                    type="button"
                    aria-expanded={expanded}
                    aria-controls={panelId}
                    onClick={(event) => toggleLine(line.id, event)}
                    className={cn(rowClass, 'scroll-mt-2 hover:bg-muted')}
                  >
                    {disc}
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="text-15 font-bold">{line.label}</span>
                      {/* What is inside, so a collapsed line still answers
                          "is Hotels under Travel?" without opening it. */}
                      {!expanded && (
                        <span className="truncate text-13 text-muted-foreground">
                          {line.stations
                            .filter((s) => !s.overview)
                            .map((s) => s.label)
                            .join(' · ')}
                        </span>
                      )}
                    </span>
                    <ChevronDown
                      size={18}
                      aria-hidden
                      className={cn(
                        'shrink-0 transition-transform motion-reduce:transition-none',
                        expanded && 'rotate-180',
                      )}
                    />
                  </button>
                  {/* `hidden`, not unmounted: every destination stays in the DOM
                      for find-in-page and the "each href once" contract. */}
                  <ol id={panelId} hidden={!expanded} className="relative pb-2">
                    {/* The route: from under the disc to the last station. A
                        drawn line, not a filled mark, so it needs no ring. */}
                    <span
                      aria-hidden
                      className={cn(
                        'absolute bottom-[1.875rem] start-5 -top-3 w-1 rounded-full',
                        TRACK_BG[line.track],
                      )}
                    />
                    {line.stations.map((s) => {
                      const here = isHere(s.to);
                      return (
                        <li key={s.to}>
                          <LocalizedLink
                            to={s.to}
                            onClick={close}
                            aria-current={here ? 'page' : undefined}
                            className={cn(
                              // scroll-mb: clear the pinned support plate.
                              'relative flex min-h-11 scroll-mb-36 items-center rounded-element pe-2 ps-12 text-15 no-underline transition-colors hover:bg-muted',
                              here ? 'font-bold' : 'font-medium',
                            )}
                          >
                            <StationRing
                              state={here ? 'done' : 'open'}
                              className="absolute start-3.5 top-1/2 -translate-y-1/2"
                            />
                            {s.label}
                          </LocalizedLink>
                        </li>
                      );
                    })}
                  </ol>
                </li>
              );
            })}
          </ul>

          {/* Safety net: a destination no line lists stays reachable. */}
          {leftovers.length > 0 && (
            <section className="flex flex-col gap-1.5">
              <h3 className={NAV_SHEET_HEADING}>{t('header.mobileNav.more', 'More')}</h3>
              <div className="flex flex-wrap gap-1.5">
                {leftovers.map((d) => (
                  <LocalizedLink
                    key={d.to}
                    to={d.to}
                    onClick={close}
                    className="flex min-h-10 items-center rounded-full bg-muted px-4 text-13 font-bold no-underline hover:bg-foreground hover:text-background"
                  >
                    {t(d.labelKey)}
                  </LocalizedLink>
                ))}
              </div>
            </section>
          )}

          {/* Pinned foot: support is never below the fold. The negative margins
              cancel the sheet's own padding so the plate meets its edges. */}
          <div className="sticky -bottom-[max(1.5rem,env(safe-area-inset-bottom))] -mx-4 -mb-[max(1.5rem,env(safe-area-inset-bottom))] flex flex-col gap-2 bg-background px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-2">
            {/* Scroll fade, not a rule: borders are tonal-only in this system,
                and stations sliding under the plate need an edge to read. */}
            <span
              aria-hidden
              className="pointer-events-none absolute inset-x-0 bottom-full h-6 bg-gradient-to-t from-background to-transparent"
            />
            <div
              role="group"
              aria-label={t(support.labelKey, support.fallback)}
              className="grid grid-cols-2 gap-2"
            >
              {support.children.map((c) => (
                <NavSheetTile
                  key={c.to}
                  variant="row"
                  to={c.to}
                  icon={SUPPORT_ICON[c.to] ?? LifeBuoy}
                  label={t(c.labelKey, c.fallback)}
                  active={isHere(c.to)}
                  onClick={close}
                />
              ))}
            </div>
            {!user && (
              <Button
                variant="accent"
                onClick={() => {
                  close();
                  setAuthOpen(true);
                }}
                className="w-full"
              >
                {t('header.signIn', 'Sign in')}
              </Button>
            )}
          </div>
        </div>
      </BottomNavSheet>

      <AuthDialog open={authOpen} onOpenChange={setAuthOpen} />
    </>
  );
}
