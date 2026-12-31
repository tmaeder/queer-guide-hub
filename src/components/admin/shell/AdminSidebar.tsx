import { ContentBullet } from '@/components/cms/ContentBullet';
import { TRACK_BG, type Track } from '@/components/transit/routeBulletMap';
import { useAdminReviewSummary } from '@/hooks/useAdminReview';
/**
 * AdminSidebar -- Unified left navigation for the admin console.
 * Search-to-filter, pinned favourites, grouped Content subheaders, live counts
 * (shared useAdminCounts), ink active indicator, and a collapse-to-icon-rail.
 */

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useLocation, Link } from 'react-router';
import {
  ChevronDown,
  LogOut,
  Layers,
  Search as SearchIcon,
  Star,
  PanelLeftClose,
  PanelLeftOpen,
  Pin,
  Moon,
  Sun,
} from '@/components/icons';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Avatar, AvatarImage, AvatarFallback } from '@/components/ui/avatar';
import { Skeleton } from '@/components/ui/skeleton';
import { Input } from '@/components/ui/input';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';

import { adminNavSections, resolveItemMinRole } from '@/config/adminNavigation';
import { matchesAdminNavSearch } from '@/config/adminNavSearch';
import type { AdminNavItem, AdminNavSection } from '@/config/adminNavigation';
import { supabase } from '@/integrations/supabase/client';
import { useTheme } from '@/components/theme/ThemeProvider';
import { useAuth } from '@/hooks/useAuth';
import { useGranularRoles } from '@/hooks/useGranularRoles';
import { roleAtLeast } from '@/config/adminRoles';
import { useAdminNavigationCounts } from '@/hooks/useAdminNavigationCounts';
import { useAdminNavPins } from '@/hooks/useAdminNavPins';
import { cn } from '@/lib/utils';
import { badgeVariants } from '@/components/ui/badge';
import { trimTrailingSlashes } from '@/lib/trimTrailingSlashes';

const COLLAPSE_KEY = 'admin.nav.collapsed';

const sectionTracks: Record<string, Track> = {
  cockpit: 'yellow',
  content: 'pink',
  marketing: 'green',
  data: 'blue',
  system: 'green',
};

function SectionIcon({ section }: { section: AdminNavSection }) {
  return (
    <span
      aria-hidden
      className={cn(
        'transit-marker grid size-7 shrink-0 place-items-center rounded-full border-2 border-track-ring text-track-ring',
        TRACK_BG[sectionTracks[section.id]],
      )}
    >
      <section.icon size={15} />
    </span>
  );
}

function CountBadge({
  count,
  overdue,
  unit,
  approximate,
  asOf,
  active,
  id,
}: {
  count: number | undefined;
  overdue?: number;
  unit: string;
  approximate?: boolean;
  asOf?: string;
  active?: boolean;
  id: string;
}) {
  const description =
    count === undefined
      ? 'Count unavailable'
      : `${approximate ? 'About ' : ''}${count.toLocaleString('en')} ${unit}${overdue ? `, ${overdue} overdue` : ''}${asOf ? ` · Updated ${new Date(asOf).toLocaleString('en')}` : ''}`;

  const hasOverdue = (overdue ?? 0) > 0;
  return (
    <span title={description} className="inline-flex shrink-0 items-center gap-1 tabular-nums">
      {/* Hidden from the link's NAME, still read through the link's
          aria-describedby: a description reference resolves hidden nodes. */}
      <span id={id} className="sr-only" aria-hidden="true">
        {description}
      </span>
      {hasOverdue && (
        <Tooltip>
          <TooltipTrigger asChild>
            <span
              aria-hidden="true"
              className={cn(
                'inline-block w-1.5 h-1.5 rounded-full bg-destructive',
                active && 'ring-1 ring-background',
              )}
            />
          </TooltipTrigger>
          <TooltipContent>{overdue} overdue</TooltipContent>
        </Tooltip>
      )}
      <span
        aria-hidden="true"
        className={cn(
          badgeVariants({ variant: hasOverdue ? 'count-alert' : 'count' }),
          active && 'bg-background text-foreground',
        )}
      >
        {count === undefined
          ? '—'
          : new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(
              count,
            )}
      </span>
    </span>
  );
}

/**
 * `inDrawer`: rendered inside the mobile Sheet. The icon rail makes no sense
 * there (the drawer is dismissed instead), the Sheet's close button sits over
 * the header's top-right corner, and the brand link is what the Sheet focuses
 * on open — so its hover tooltip would pop up uninvited on every open.
 */
export function AdminSidebar({ inDrawer = false }: { inDrawer?: boolean } = {}) {
  const location = useLocation();
  const navigationRef = useRef<HTMLDivElement>(null);
  const { user } = useAuth();
  const { theme, setTheme } = useTheme();
  const { effectiveRole } = useGranularRoles();
  const isAdmin = effectiveRole === 'admin';

  const { data: counts, isLoading: countsLoading } = useAdminNavigationCounts();
  // The queue workspace supplies these exact totals through its own request.
  const review = useAdminReviewSummary(
    !['/admin', '/admin/governance', '/admin/inbox', '/admin/review'].includes(
      trimTrailingSlashes(location.pathname),
    ),
  );
  const { pins, togglePin, isPinned } = useAdminNavPins();

  const [search, setSearch] = useState('');
  const [collapsedPref, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(COLLAPSE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const collapsed = collapsedPref && !inDrawer;
  const toggleCollapsed = () => {
    setCollapsed((c) => {
      const next = !c;
      try {
        localStorage.setItem(COLLAPSE_KEY, next ? '1' : '0');
      } catch {
        /* ignore */
      }
      return next;
    });
  };

  const [sectionOpen, setSectionOpen] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    initial.cockpit = true;
    return initial;
  });
  const [groupOpen, setGroupOpen] = useState<Record<string, boolean>>({});

  const canSee = (item: AdminNavItem, section: AdminNavSection) =>
    item.editorOnly
      ? effectiveRole === 'editor'
      : isAdmin || roleAtLeast(effectiveRole, resolveItemMinRole(item, section));

  // Flat index of visible items (for search + pinned resolution).
  const visibleItems = useMemo(() => {
    const out: Array<{ item: AdminNavItem; section: AdminNavSection }> = [];
    for (const section of adminNavSections) {
      for (const item of section.items) if (canSee(item, section)) out.push({ item, section });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [effectiveRole, isAdmin]);

  const itemCount = (item: AdminNavItem) => {
    if (item.id === 'overview')
      return {
        // overdue_total includes automation findings outside this human review count.
        count: review.data?.human_total ?? review.data?.ready_total ?? review.data?.decisions_total,
        overdue: 0,
        unit: 'pending reviews',
        approximate: false,
      };
    const metadata = counts[item.id];
    return {
      count: metadata?.count,
      overdue: 0,
      unit: metadata?.unit ?? item.label.toLowerCase(),
      approximate: metadata?.approximate,
      asOf: metadata?.asOf,
    };
  };

  const isItemActive = (item: AdminNavItem) => {
    if (
      item.alsoMatches?.some(
        (route) => location.pathname === route || location.pathname.startsWith(route + '/'),
      )
    )
      return true;
    const [pathname, search] = item.route.split('?');
    const pathMatches =
      location.pathname === pathname ||
      (pathname !== '/admin' && location.pathname.startsWith(pathname + '/'));
    if (!pathMatches) return false;
    const currentParams = new URLSearchParams(location.search);
    return [...new URLSearchParams(search)].every(
      ([key, value]) => currentParams.get(key) === value,
    );
  };

  /**
   * The ONE row that may announce itself as the current page.
   *
   * `isItemActive` is a prefix match, which is right for the highlight —
   * "Content" should read as active while you are inside it — but wrong as an
   * announced claim: on `/admin/content/venues` both Content and Venues match,
   * and `aria-current="page"` is supposed to identify a single element.
   * Measured before this existed: three elements claimed it on one route.
   *
   * Longest match wins, so a deep route still marks its nearest nav item
   * rather than marking nothing.
   */
  const currentRoute = useMemo(() => {
    let best = '';
    for (const { item } of visibleItems) {
      if (isItemActive(item) && item.route.length > best.length) best = item.route;
    }
    return best;
    // Query-based destinations share a pathname but select different workspace views.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleItems, location.pathname, location.search]);

  // Keep the current destination in view without moving the page itself.
  useEffect(() => {
    const navigation = navigationRef.current;
    const current = navigation?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!navigation || !current) return;
    const viewport = navigation.getBoundingClientRect();
    const row = current.getBoundingClientRect();
    if (row.top < viewport.top) navigation.scrollTop += row.top - viewport.top;
    else if (row.bottom > viewport.bottom) navigation.scrollTop += row.bottom - viewport.bottom;
  }, [currentRoute, collapsed, sectionOpen]);

  const userEmail = user?.email ?? '';
  const userDisplayName =
    (user?.user_metadata?.display_name as string) ||
    (user?.user_metadata?.first_name as string) ||
    userEmail.split('@')[0] ||
    'User';
  const userInitial = userDisplayName.charAt(0).toUpperCase();

  // ── One nav row ─────────────────────────────────────────────────
  //
  // A real <Link>, not a <button onClick={navigate}>. Both move you to the
  // route, but only the anchor carries a destination the BROWSER understands:
  // cmd/middle-click to open a queue in a new tab, right-click → copy link,
  // the hover status-bar preview, and an accessibility tree that says "link"
  // instead of "button" — every one of which an admin working two queues side
  // by side reaches for. Found while auditing admin breadcrumbs (#3449): a
  // probe for `a[href^="/admin"]` in the mobile drawer returned ZERO, and the
  // drawer was fine — the nav simply had no hrefs in it.
  //
  // Closing the mobile drawer still works: AdminShell clears `mobileOpen` on
  // every `location.pathname` change, which a Link triggers exactly as
  // navigate() did.
  function NavRow({ item }: { item: AdminNavItem }) {
    const contentId = item.route.match(/^\/admin\/content\/([^/?]+)/)?.[1];
    const section = adminNavSections.find(
      (candidate) =>
        candidate.items.length === 1 &&
        candidate.items[0] === item &&
        candidate.label === item.label,
    );
    const active = item.route === currentRoute;
    const { count, overdue, unit, approximate, asOf } = itemCount(item);
    const countId = useId();
    const pinned = isPinned(item.id);

    const link = (
      <Link
        to={item.route}
        // Expanded, the visible label IS the name; an aria-label here made the
        // name drop the visible count (axe label-content-name-mismatch, WCAG
        // 2.5.3). Collapsed, the row shows only an icon, so it needs one.
        aria-label={collapsed ? item.label : undefined}
        aria-describedby={!collapsed && item.showCount !== false ? countId : undefined}
        // Screen readers announce the current page from `aria-current`, where
        // sighted users read the fill. Keyed on `currentRoute`, NOT on
        // `active` — see the comment there; `active` is true for every
        // ancestor row and would claim the page three times over.
        aria-current={item.route === currentRoute ? 'page' : undefined}
        className={cn(
          'rounded-element mx-2 mb-1 min-h-10 py-1.5 inline-flex items-center gap-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring w-[calc(100%-16px)] no-underline',
          collapsed ? 'justify-center' : 'pl-2 pr-8',
          section && 'font-bold',
          active
            ? 'bg-foreground text-background font-semibold'
            : [
                section ? 'text-foreground' : 'text-muted-foreground',
                'hover:bg-muted hover:text-foreground',
              ],
        )}
      >
        {section ? (
          <SectionIcon section={section} />
        ) : contentId ? (
          <ContentBullet id={contentId} size={28} icon={item.icon} />
        ) : (
          <span className="grid size-7 shrink-0 place-items-center">
            <item.icon size={16} aria-hidden />
          </span>
        )}
        {!collapsed && (
          <>
            <span className="flex-1 text-left text-sm truncate">{item.label}</span>
            {item.showCount !== false &&
              (countsLoading && count === undefined ? (
                <Skeleton
                  id={countId}
                  aria-label="Loading count"
                  className="w-7 h-[18px] rounded-full"
                />
              ) : (
                <CountBadge
                  count={count}
                  overdue={overdue}
                  unit={unit}
                  approximate={approximate}
                  asOf={asOf}
                  active={active}
                  id={countId}
                />
              ))}
          </>
        )}
      </Link>
    );

    /* The pin is a SIBLING of the nav link, never a descendant. Both are
       interactive; nesting them was invalid HTML, hid the pin from keyboard and
       screen-reader users, and is axe `nested-interactive` (serious). The hover
       group moves to this wrapper so the reveal still works. The row becoming
       an <a> does not soften this — a <button> inside an anchor is the same
       violation as one inside a button. */
    const row = collapsed ? (
      link
    ) : (
      <div className="group/navrow relative flex items-center">
        {link}
        {/* A SIBLING of the nav link, never a descendant: a control inside an
          interactive element is invalid HTML and axe `nested-interactive`
          (serious) — keyboard and screen-reader users got one merged
          interactive node and could not reach the pin at all.

          A NATIVE <button>, not a <span role="button" tabIndex={0}>. The span
          worked and satisfied axe, but it had to hand-roll Enter/Space and
          re-implement what the platform already gives away. */}
        <button
          type="button"
          aria-label={pinned ? `Unpin ${item.label}` : `Pin ${item.label}`}
          onClick={(e) => {
            e.stopPropagation();
            togglePin(item.id);
          }}
          className={cn(
            'absolute right-3 top-1/2 -translate-y-1/2 h-6 w-6 flex items-center justify-center rounded-element focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
            active
              ? 'text-background/70 hover:text-background focus-visible:ring-background'
              : 'text-muted-foreground hover:text-foreground',
            // `focus-visible:` is load-bearing, not polish. The pin is
            // opacity-0 until the row is hovered, but it has always been
            // TABBABLE — so a keyboard user could land on a control they
            // could not see, with no way to tell what was focused. Hover is
            // not a focus state and cannot stand in for one.
            pinned
              ? 'opacity-100'
              : 'opacity-0 group-hover/navrow:opacity-100 focus-visible:opacity-100',
          )}
        >
          <Star size={12} className={pinned ? 'fill-current' : undefined} aria-hidden />
        </button>
      </div>
    );

    if (collapsed) {
      return (
        <Tooltip>
          <TooltipTrigger asChild>{link}</TooltipTrigger>
          <TooltipContent side="right">{item.label}</TooltipContent>
        </Tooltip>
      );
    }
    return row;
  }

  // ── Render a section's items, with optional group subheaders ─────
  function renderSectionItems({
    items,
    collapsibleGroups = false,
  }: {
    items: AdminNavItem[];
    collapsibleGroups?: boolean;
  }) {
    const groups: Array<{ label?: string; items: AdminNavItem[] }> = [];
    for (const [index, item] of items.entries()) {
      const group = item.group
        ? groups.find((entry) => entry.label === item.group)
        : index > 0 && items[index - 1].group === item.group
          ? groups.at(-1)
          : undefined;
      if (group) group.items.push(item);
      else groups.push({ label: item.group, items: [item] });
    }
    return (
      <div className="flex flex-col">
        {groups.map(({ label, items: groupItems }, index) => {
          const isCurrentGroup = groupItems.some((item) => item.route === currentRoute);
          const isOpen = label ? (groupOpen[label] ?? isCurrentGroup) : true;
          if (collapsibleGroups && label) {
            return (
              <Collapsible
                key={label}
                open={isOpen}
                onOpenChange={(open) =>
                  setGroupOpen((previous) => ({ ...previous, [label]: open }))
                }
              >
                <CollapsibleTrigger asChild>
                  <button
                    type="button"
                    className="mx-2 flex min-h-10 w-[calc(100%-16px)] items-center gap-2 rounded-element px-2 text-left text-xs font-semibold text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span aria-hidden className="grid size-7 place-items-center">
                      <span className={badgeVariants({ variant: 'count' })}>
                        {groupItems.length}
                      </span>
                    </span>
                    <span className="flex-1">{label}</span>
                    <ChevronDown
                      size={14}
                      aria-hidden
                      className={cn('shrink-0 transition-transform', !isOpen && '-rotate-90')}
                    />
                  </button>
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <div className="ml-4 border-l border-border-hairline">
                    {groupItems.map((item) => (
                      <NavRow key={item.id} item={item} />
                    ))}
                  </div>
                </CollapsibleContent>
                {!isOpen &&
                  isCurrentGroup &&
                  groupItems
                    .filter((item) => item.route === currentRoute)
                    .map((item) => <NavRow key={item.id} item={item} />)}
              </Collapsible>
            );
          }
          return (
            <div key={label ?? index}>
              {!collapsed && label && (
                <div className="mx-4 mt-2 mb-0.5 text-xs2 font-medium text-muted-foreground">
                  {label}
                </div>
              )}
              {!label && index > 0 && <div className="my-1.5 mx-4 border-t border-border" />}
              {groupItems.map((item) => (
                <NavRow key={item.id} item={item} />
              ))}
            </div>
          );
        })}
      </div>
    );
  }

  const searching = search.trim().length > 0;
  const searchResults = searching
    ? visibleItems.filter(({ item, section }) => matchesAdminNavSearch(item, section, search))
    : [];

  const pinnedItems = pins
    .map((id) => visibleItems.find((v) => v.item.id === id))
    .filter((v): v is { item: AdminNavItem; section: AdminNavSection } => Boolean(v));

  const brandLink = (
    <Link
      to="/"
      aria-label="Back to queer.guide"
      className="w-8 h-8 flex items-center justify-center flex-shrink-0 bg-foreground text-background no-underline hover:opacity-80"
    >
      <Layers size={16} />
    </Link>
  );

  return (
    <TooltipProvider>
      <div
        className={cn(
          'flex flex-col overflow-hidden bg-background',
          inDrawer
            ? 'h-full w-full'
            : 'sticky top-0 h-dvh border-r border-border transition-[width]',
          !inDrawer && (collapsed ? 'w-[64px]' : 'w-[260px]'),
        )}
      >
        {/* Header — the brand block is the way back to the public site. The
            admin console no longer renders the public header, so this is the
            only exit and it must survive the collapsed icon rail. */}
        <div
          className={cn(
            'border-b border-border',
            collapsed ? 'px-2 py-4' : 'px-4 py-4',
            inDrawer && 'pe-16',
          )}
        >
          <div className={cn('flex items-center gap-2', collapsed && 'flex-col')}>
            {inDrawer ? (
              brandLink
            ) : (
              <Tooltip>
                <TooltipTrigger asChild>{brandLink}</TooltipTrigger>
                <TooltipContent side="right">Back to queer.guide</TooltipContent>
              </Tooltip>
            )}
            {!collapsed && (
              <div className="min-w-0">
                <p className="text-sm font-bold tracking-tight leading-tight">Admin Console</p>
              </div>
            )}
            {!inDrawer && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={toggleCollapsed}
                    aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                    className={cn(
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-element text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      !collapsed && 'ml-auto',
                    )}
                  >
                    {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}
                  </button>
                </TooltipTrigger>
                <TooltipContent side="right">
                  {collapsed ? 'Expand navigation' : 'Collapse navigation'}
                </TooltipContent>
              </Tooltip>
            )}
          </div>
        </div>

        {/* Search */}
        {!collapsed && (
          <div className="px-4 py-2 border-b border-border">
            <div className="relative">
              <SearchIcon
                size={13}
                className="absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Find a page…"
                className="h-10 border-transparent bg-muted/50 pl-8 text-13 rounded-element shadow-none"
                aria-label="Search navigation"
              />
            </div>
          </div>
        )}

        {/* Scrollable nav area */}
        <nav
          ref={navigationRef}
          aria-label="Admin navigation"
          className="min-h-0 flex-1 overflow-auto py-2"
        >
          {searching ? (
            <div className="flex flex-col">
              {searchResults.length === 0 ? (
                <p className="px-4 py-2 text-2xs text-muted-foreground">No matches.</p>
              ) : (
                searchResults.map(({ item }) => <NavRow key={item.id} item={item} />)
              )}
            </div>
          ) : (
            <>
              {/* Pinned */}
              {!collapsed && pinnedItems.length > 0 && (
                <div className="mb-1">
                  <div className="mx-1.5 mt-1 mb-px py-1 px-2 inline-flex items-center gap-2">
                    <Pin size={12} className="text-muted-foreground/70" aria-hidden />
                    <span className="text-2xs font-bold tracking-[0.08em] text-muted-foreground">
                      Pinned
                    </span>
                  </div>
                  {pinnedItems.map(({ item }) => (
                    <NavRow key={`pin-${item.id}`} item={item} />
                  ))}
                  <div className="my-1.5 mx-4 border-t border-border" />
                </div>
              )}

              {adminNavSections.map((section, sectionIdx) => {
                const items = section.items.filter((i) => canSee(i, section));
                if (items.length === 0) return null;
                if (section.items.length === 1 && section.label === items[0].label)
                  return <NavRow key={section.id} item={items[0]} />;
                const isCurrentSection = items.some((item) => item.route === currentRoute);
                const isOpen = sectionOpen[section.id] ?? isCurrentSection;

                if (collapsed) {
                  return (
                    <Tooltip key={section.id}>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          aria-label={`Open ${section.label} navigation`}
                          onClick={() => {
                            toggleCollapsed();
                            setSectionOpen((prev) => ({ ...prev, [section.id]: true }));
                          }}
                          className={cn(
                            'mx-2 mb-2 flex h-12 w-12 items-center justify-center rounded-element hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                            isCurrentSection && 'bg-foreground text-background hover:bg-foreground',
                          )}
                        >
                          <SectionIcon section={section} />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent side="right">{section.label}</TooltipContent>
                    </Tooltip>
                  );
                }

                return (
                  <div key={section.id}>
                    {sectionIdx > 0 && <div className="my-1.5 mx-4 border-t border-border" />}
                    <Collapsible
                      open={isOpen}
                      onOpenChange={() =>
                        setSectionOpen((prev) => ({ ...prev, [section.id]: !isOpen }))
                      }
                    >
                      <CollapsibleTrigger asChild>
                        <button
                          type="button"
                          aria-expanded={isOpen}
                          className="w-[calc(100%-16px)] rounded-element mx-2 mb-1 py-1 px-2 inline-flex items-center gap-2 min-h-10 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <SectionIcon section={section} />
                          <span className="flex-1 text-left text-sm font-bold text-foreground">
                            {section.label}
                          </span>
                          <ChevronDown
                            size={14}
                            aria-hidden
                            className={cn('transition-transform', !isOpen && '-rotate-90')}
                          />
                        </button>
                      </CollapsibleTrigger>
                      <CollapsibleContent>
                        {renderSectionItems({ items, collapsibleGroups: section.id === 'content' })}
                      </CollapsibleContent>
                    </Collapsible>
                    {!isOpen &&
                      isCurrentSection &&
                      items
                        .filter((item) => item.route === currentRoute)
                        .map((item) => <NavRow key={item.id} item={item} />)}
                  </div>
                );
              })}
            </>
          )}
        </nav>

        {/* User info footer. Theme toggle and sign-out live OUTSIDE the
            !collapsed guard: with the public header gone they are the only
            copies in the app, and the collapsed state is persisted. */}
        <div
          className={cn(
            'border-t border-border flex gap-2',
            collapsed ? 'flex-col items-center px-2 py-4' : 'items-center px-4 py-4',
          )}
        >
          <Avatar className="h-8 w-8">
            <AvatarImage src={user?.user_metadata?.avatar_url as string | undefined} />
            <AvatarFallback className="bg-foreground text-background text-13 font-semibold">
              {userInitial}
            </AvatarFallback>
          </Avatar>
          {!collapsed && (
            <div className="flex-1 min-w-0">
              <p className="font-semibold text-13 leading-tight whitespace-nowrap overflow-hidden text-ellipsis">
                {userDisplayName}
              </p>
              <p className="text-2xs text-muted-foreground leading-tight whitespace-nowrap overflow-hidden text-ellipsis">
                {userEmail}
              </p>
            </div>
          )}
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
                aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                className={cn(
                  'rounded-element text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-colors flex items-center justify-center flex-shrink-0',
                  inDrawer ? 'h-11 w-11' : 'h-8 w-8',
                )}
              >
                {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
              </button>
            </TooltipTrigger>
            <TooltipContent side={collapsed ? 'right' : 'top'}>
              {theme === 'dark' ? 'Light mode' : 'Dark mode'}
            </TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={() => supabase.auth.signOut()}
                aria-label="Sign out"
                className={cn(
                  'rounded-element text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-colors flex items-center justify-center flex-shrink-0',
                  inDrawer ? 'h-11 w-11' : 'h-8 w-8',
                )}
              >
                <LogOut size={14} />
              </button>
            </TooltipTrigger>
            <TooltipContent side={collapsed ? 'right' : 'top'}>Sign out</TooltipContent>
          </Tooltip>
        </div>
      </div>
    </TooltipProvider>
  );
}
