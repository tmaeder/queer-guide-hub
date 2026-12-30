import type { TFunction } from 'i18next';
import React, { useState, useRef, useEffect, useCallback, useMemo, Suspense } from 'react';
import { lazyOptional } from '@/utils/lazyRetry';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router';
import { ArrowLeft, Search, X, Mic } from '@/components/icons';
// The primitive directly, not ui/dialog's DialogContent: that one is a
// vertically-centred, radiused, padded card with its own X close button, and
// the command plate is a top-pinned squared plate whose close affordance is
// the `esc` chip in its own input row. Overriding all of that leaves nothing
// of the wrapper behind.
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { TrackLoader } from '@/components/transit/TrackLoader';
import { TransitIcon } from '@/components/transit/TransitIcon';
import { useTrackClick } from '@/hooks/useSearchActions';
import { trackSearchUx } from '@/lib/searchClient';
import { useLocalizedNavigate } from '@/hooks/useLocalizedNavigate';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverAnchor, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  HEADER_MENU_CLASS,
  HEADER_MENU_PROPS,
  HEADER_TRIGGER_CLASS,
  HEADER_MENU_ANCHOR,
} from '@/components/layout/headerMenu';
import { cn } from '@/lib/utils';
import { useSearchSuggestions, type SearchSuggestion } from '@/hooks/useSearchSuggestions';
import { useTrendingSuggestions } from '@/hooks/useTrendingSuggestions';
import { useSearchRecommendations } from '@/hooks/useSearchRecommendations';
import { useVoiceSearch } from '@/hooks/useVoiceSearch';
import { useIsMobile } from '@/hooks/use-mobile';
import { useSearchHotkey } from '@/hooks/useSearchHotkey';
import { useUserMode } from '@/hooks/useUserMode';
import { useAuth } from '@/hooks/useAuth';
import { useAssistant } from '@/hooks/useAssistant';
import { MODE_SCOPE_BIAS, INTENT_SCOPE_BIAS, findActiveIntent } from '@/config/navigation';
import { stripLocale } from '@/lib/locale';
import type { AssistantCard } from '@/lib/assistantClient';
import { writeSearchFilters } from '@/lib/searchParams';
import type { SearchFilters } from '@/hooks/useSearch';
import { filtersForSearchScope } from '@/config/searchTypeConfig';
import { SearchPopoverFilters } from '@/components/search/SearchPopoverFilters';
import { countActiveFilters } from '@/lib/searchFilterCount';
import { detailHref } from '@/lib/searchRoutes';
import { getSubmitCta } from '@/lib/submitCta';
// The three popover bodies only ever render inside <PopoverContent>, which
// Radix mounts on open — so nothing here is needed for first paint. Eagerly
// importing them put the whole results subtree, including dompurify (~58 KB),
// in the entry graph via Header on EVERY route. Lazy keeps the input (which is
// above the fold) eager and defers the dropdown to first focus.
// lazyOptional, not lazyRetry: a permanently failed chunk should leave an empty
// dropdown, never throw into the boundary that wraps the site header.
const SearchPopoverDesktop = lazyOptional(() =>
  import('./SearchPopoverDesktop').then((m) => ({ default: m.SearchPopoverDesktop })),
);
const SearchPopoverMobile = lazyOptional(() =>
  import('./SearchPopoverMobile').then((m) => ({ default: m.SearchPopoverMobile })),
);
const SearchAskPanel = lazyOptional(() =>
  import('./SearchAskPanel').then((m) => ({ default: m.SearchAskPanel })),
);

// Order for Alt+1-9 scope shortcuts (mirrors SearchScopeChips).
const SCOPE_IDS = ['venue', 'event', 'marketplace', 'news', 'personality', 'city', 'queer_village'];

function prefetchRoute(suggestion: SearchSuggestion) {
  // Only prefetch a canonical detail route — `detailHref` returns null for
  // slug-less / UUID-only hits so we never warm a /type/<uuid> dead link.
  const href = detailHref({
    type: suggestion.type,
    slug: suggestion.slug,
    id: suggestion.id,
    title: suggestion.name || suggestion.title,
  });
  if (!href) return;
  try {
    const link = document.createElement('link');
    link.rel = 'prefetch';
    link.as = 'document';
    link.href = href;
    document.head.appendChild(link);
    setTimeout(() => link.remove(), 30_000);
  } catch {
    /* ignore */
  }
}

/** The scope a page implies: searching from /events should search events. */
const ROUTE_SCOPE: [string, string][] = [
  ['/events', 'event'],
  ['/marketplace', 'marketplace'],
  ['/news', 'news'],
  ['/personalities', 'personality'],
  ['/venues', 'venue'],
  ['/villages', 'queer_village'],
  ['/cities', 'city'],
  ['/tags', 'tag'],
];
function scopeForPath(pathname: string): string | null {
  return ROUTE_SCOPE.find(([prefix]) => pathname.startsWith(prefix))?.[1] ?? null;
}

const SCOPE_PLACEHOLDER: Record<string, [string, string]> = {
  event: ['search.placeholders.events', 'Find events...'],
  marketplace: ['search.placeholders.marketplace', 'Browse marketplace...'],
  news: ['search.placeholders.news', 'Read news...'],
  personality: ['search.placeholders.personalities', 'Meet personalities...'],
};

function getPlaceholder(
  pathname: string,
  t: TFunction,
  isMobile: boolean,
  surface: 'header' | 'hero' = 'header',
) {
  if (surface === 'hero') {
    return t('home.discovery.search', 'Search places and events…');
  }
  if (pathname.startsWith('/admin')) return t('search.placeholders.generic', 'Search...');
  if (pathname.startsWith('/hotels')) return t('search.placeholders.hotels', 'Search hotels...');
  if (pathname.startsWith('/events')) return t('search.placeholders.events', 'Find events...');
  if (pathname.startsWith('/marketplace'))
    return t('search.placeholders.marketplace', 'Browse marketplace...');
  if (pathname.startsWith('/news')) return t('search.placeholders.news', 'Read news...');
  if (pathname.startsWith('/personalities'))
    return t('search.placeholders.personalities', 'Meet personalities...');
  // The full universal placeholder overflows the narrow mobile header input
  // (it clipped to "Sear"). Use a short label on mobile.
  if (isMobile) return t('search.placeholders.universalShort', 'Search…');
  return t('search.placeholders.universal', 'Search venues, events, people, places…');
}

export interface UniversalSearchBarProps {
  /** `bar` is the header's 40/48px field. `hero` is the homepage's large
   *  entry — same machinery, bigger type and target. */
  size?: 'bar' | 'hero';
  /**
   * Register the global ⌘K listener. EXACTLY ONE mount per document may pass
   * true: `useSearchHotkey` binds a window listener per mount, so two owners
   * would open both popovers and race each other's `focusInput()`.
   */
  hotkey?: boolean;
  /**
   * Disambiguates the two mounts. Drives the listbox DOM id (a duplicate ARIA
   * id fails the a11y sweep), the landmark label (two `role="search"` regions
   * with the same name trips `landmark-unique`), and the telemetry source, so
   * hero conversion stays separable from the header's.
   */
  surface?: 'header' | 'hero';
  /**
   * Below `sm`, render a 40px icon TRIGGER instead of the field.
   *
   * This is the mock's mobile topbar (panel 06): brand, a search icon, avatar.
   * A field cannot share a 320px row with a wordmark and an action cluster —
   * measured, the input came out 14.7px wide and the axe sweep returned 43
   * serious `target-size` failures on it. The field's own magnifier already
   * sheds at this breakpoint for the same reason; this is the next step of the
   * same trade, and it is what the design asks for anyway.
   *
   * The trigger opens the same mobile sheet the field opens, so nothing about
   * the search machinery changes — only what the closed state looks like.
   */
  collapse?: boolean;
  /** Render a compact search trigger at every desktop width. The full input
   * moves into the existing command plate when opened. */
  iconOnly?: boolean;
}

/**
 * Open mounts, module-scoped. The mobile sheet is a NON-modal popover with no
 * focus trap, so two open sheets can coexist; opening one closes the other.
 * Cheaper and less invasive than making the popover modal, which would change
 * header behaviour on every route.
 */
const openMounts = new Set<(open: boolean) => void>();

export const UniversalSearchBar = ({
  size = 'bar',
  hotkey = true,
  surface = 'header',
  collapse = false,
  iconOnly = false,
}: UniversalSearchBarProps = {}) => {
  const trackClickFromSearch = useTrackClick();
  const [query, setQuery] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [mode, setMode] = useState<'search' | 'ask'>('search');
  const [activeScope, setActiveScope] = useState<string | null>(null);
  // Advanced filters (date, location, price, tags…) chosen in the popover.
  const [filters, setFilters] = useState<SearchFilters>({});
  const [recentSearches, setRecentSearches] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('recent-searches');
      const parsed: unknown = saved ? JSON.parse(saved) : [];
      return Array.isArray(parsed)
        ? parsed.filter((term): term is string => typeof term === 'string').slice(0, 10)
        : [];
    } catch {
      return [];
    }
  });
  const [resultsFocused, setResultsFocused] = useState<number | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const justSelectedRef = useRef(false);
  // When the popover closes it refocuses the input; suppress the focus handler
  // from immediately re-opening it (otherwise Cancel/Escape can't close it).
  const suppressReopenRef = useRef(false);
  const searchBoxRef = useRef<HTMLDivElement>(null);
  const popoverBodyRef = useRef<HTMLDivElement>(null);
  const navigate = useLocalizedNavigate();
  const location = useLocation();
  const isMobile = useIsMobile();
  const { t } = useTranslation();
  const assistant = useAssistant();

  const scopeArray = useMemo(() => (activeScope ? [activeScope] : undefined), [activeScope]);

  // Close the popover on route change; clear query when leaving /search.
  const prevPathRef = useRef(location.pathname);
  useEffect(() => {
    const prevPath = prevPathRef.current;
    prevPathRef.current = location.pathname;
    if (prevPath !== location.pathname) {
      setIsOpen(false);
      setMode('search');
      if (prevPath.startsWith('/search') && !location.pathname.startsWith('/search')) {
        setQuery('');
      }
    }
  }, [location.pathname]);

  const {
    suggestions,
    loading: suggestionsLoading,
    error: suggestionsError,
    retry: retrySuggestions,
  } = useSearchSuggestions(isOpen && mode === 'search' ? query : '', scopeArray);
  const { mode: userMode } = useUserMode();
  // The page someone is standing on is the strongest signal about what they
  // want, and it used to be the one signal this panel ignored: trending tiles
  // were biased by user_mode alone, so /going-out and /tags/rights-by-country showed the same
  // six. Intent wins where there is one; user_mode stays the fallback for
  // every route that is not an intent page.
  // Each time the panel opens, start from the scope the page implies (on
  // /marketplace the placeholder says "Browse marketplace", so search it).
  // Render-time adjustment, not an effect.
  const [scopeSeededFor, setScopeSeededFor] = useState(false);
  if (isOpen !== scopeSeededFor) {
    setScopeSeededFor(isOpen);
    if (isOpen) setActiveScope(scopeForPath(stripLocale(location.pathname)));
  }

  const trendingTypes = useMemo(() => {
    const intent = findActiveIntent(stripLocale(location.pathname));
    const intentBias = intent ? (INTENT_SCOPE_BIAS[intent.id] ?? []) : [];
    const modeBias = MODE_SCOPE_BIAS[userMode] ?? ['venue', 'event'];
    // Intent types lead, mode types top up — NOT replace. Replacing empties the
    // panel wherever the intent's own types have no trending rows: measured on
    // /shop, where ['marketplace','guide'] returned nothing and the tiles
    // disappeared entirely, which is worse than the generic ones they replaced.
    // A union biases toward the current job while keeping the panel populated.
    // A chosen scope leads; the rest only top up so the panel never empties.
    return [...new Set([...(activeScope ? [activeScope] : []), ...intentBias, ...modeBias])].slice(
      0,
      3,
    );
  }, [userMode, location.pathname, activeScope]);
  const { trending } = useTrendingSuggestions(isOpen && !query, 6, trendingTypes);
  // §9.1 zero-query panel: prefer the personalized/popularity-aware recommendations
  // feed when available; fall back to trending. Gated behind a build flag so the
  // panel fires no /recommendations request until the worker endpoint is deployed.
  const recsEnabled = import.meta.env.VITE_RECOMMENDATIONS_ENABLED === 'true';
  const { user } = useAuth();
  const { recommendations } = useSearchRecommendations(recsEnabled && isOpen && !query, {
    limit: 6,
    types: trendingTypes,
    userId: user?.id ?? null,
  });
  const discoveryHits = recommendations.length > 0 ? recommendations : trending;
  const discoverySource: 'recommended' | 'trending' =
    recommendations.length > 0 ? 'recommended' : 'trending';
  const voice = useVoiceSearch();

  // Adjust during render instead of sync effects: a new voice transcript
  // fills the input, and a new result set / scope resets virtual focus.
  const [prevTranscript, setPrevTranscript] = useState(voice.transcript);
  if (voice.transcript !== prevTranscript) {
    setPrevTranscript(voice.transcript);
    if (voice.transcript) setQuery(voice.transcript);
  }
  const focusResetKey = `${isOpen}|${mode}|${query}|${suggestions.length}|${activeScope}`;
  const [prevFocusResetKey, setPrevFocusResetKey] = useState(focusResetKey);
  if (focusResetKey !== prevFocusResetKey) {
    setPrevFocusResetKey(focusResetKey);
    setResultsFocused(null);
  }

  // A new query starts at the top, keeping mobile Cancel and scope controls visible.
  useEffect(() => {
    if (popoverBodyRef.current) popoverBodyRef.current.scrollTop = 0;
  }, [query, mode, activeScope]);

  const saveRecentSearch = useCallback((searchTerm: string) => {
    if (!searchTerm.trim()) return;
    setRecentSearches((prev) => {
      const updated = [searchTerm, ...prev.filter((s) => s !== searchTerm)].slice(0, 10);
      try {
        localStorage.setItem('recent-searches', JSON.stringify(updated));
      } catch {
        // Keep recents in memory when storage is unavailable.
      }
      return updated;
    });
  }, []);

  const focusInput = useCallback(() => {
    // Microtask defer covers the focus-after-Radix-opens-popover races.
    queueMicrotask(() => inputRef.current?.focus());
  }, []);

  const handleSearch = useCallback(
    (searchQuery?: string) => {
      const searchTerm = searchQuery ?? query;
      const filterCount = countActiveFilters(filters);
      // Filters alone are a valid browse; a bare empty query is not.
      if (!searchTerm.trim() && filterCount === 0 && !activeScope) return;
      if (searchTerm.trim()) saveRecentSearch(searchTerm);
      // A scope drops the filters that do not apply to it; "All" keeps them all.
      const applied = activeScope ? filtersForSearchScope(filters, activeScope) : filters;
      const params = writeSearchFilters(searchTerm, { ...applied, types: scopeArray }, 'relevance');
      void trackSearchUx('search_submit', {
        query: searchTerm,
        scope: activeScope || 'all',
        filters_count: (scopeArray?.length ?? 0) + filterCount,
        source: surface === 'hero' ? 'home_hero' : 'universal_searchbar',
      });
      navigate(`/search?${params}`);
      setIsOpen(false);
      // The results page owns them from here; the next search starts clean.
      setFilters({});
    },
    [query, filters, scopeArray, activeScope, navigate, saveRecentSearch, surface],
  );

  const filtersSlot = (
    <SearchPopoverFilters
      query={query}
      scope={activeScope}
      filters={filters}
      onFiltersChange={setFilters}
      onApply={() => handleSearch()}
    />
  );

  const handleSelectSuggestion = useCallback(
    (suggestion: SearchSuggestion) => {
      justSelectedRef.current = true;
      const displayName = suggestion.name || suggestion.title || '';
      setQuery(displayName);
      if (suggestion.id && suggestion.type) {
        trackClickFromSearch({ type: suggestion.type, id: suggestion.id }, 'autocomplete', {
          query: displayName,
        });
      }
      // `detailHref` handles tags (by name), group/user (by id) and slug-keyed
      // types (canonical slug only). A slug-less / UUID-only hit returns null,
      // so we route to a fresh search on the label instead of a dead link.
      const href = detailHref({
        type: suggestion.type,
        slug: suggestion.slug,
        id: suggestion.id,
        title: suggestion.name || suggestion.title,
      });
      navigate(
        href ?? `/search?q=${encodeURIComponent(displayName)}&types=${suggestion.type}&direct=true`,
      );
      setIsOpen(false);
    },
    [navigate, trackClickFromSearch],
  );

  const setScope = useCallback(
    (scope: string | null) => {
      setActiveScope(scope);
      focusInput();
    },
    [focusInput],
  );

  // Enter the inline Ask-the-guide chat, seeding it with the current query.
  const enterAsk = useCallback(() => {
    setMode('ask');
    const q = query.trim();
    if (q && assistant.messages.length === 0 && !assistant.pending) {
      void assistant.send(q);
    }
  }, [query, assistant]);

  const navigateToCard = useCallback(
    (card: AssistantCard) => {
      setIsOpen(false);
      const href = detailHref({
        type: card.type,
        slug: card.slug as string,
        id: card.objectID,
        title: card.title,
      });
      navigate(href ?? `/search?q=${encodeURIComponent(card.title ?? '')}`);
    },
    [navigate],
  );

  /**
   * Put focus back on the search field after the overlay closes.
   *
   * Deferred by one tick, and that is load-bearing on desktop: the field lives
   * INSIDE the closing plate, so at call time `inputRef` still points at the
   * node React is tearing down and focusing it silently does nothing. One tick
   * later the field has been committed back into the header bar and the ref
   * points at the live node. Measured: without the defer,
   * `document.activeElement` is <body> after Escape.
   *
   * `suppressReopenRef` is what stops the restored focus from immediately
   * reopening the overlay via the field's own onFocus handler.
   */
  const restoreFocusToField = useCallback(() => {
    // Arm only. The focus itself happens in the close effect below, which is
    // the only point where the field is guaranteed to be mounted in the bar.
    suppressReopenRef.current = true;
  }, []);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      // Alt+1..9 → scope shortcut
      if (e.altKey && /^[1-9]$/.test(e.key)) {
        const idx = parseInt(e.key, 10) - 1;
        const target = idx === 0 ? null : (SCOPE_IDS[idx - 1] ?? null);
        setScope(target);
        e.preventDefault();
        return;
      }

      if (e.key === 'Escape') {
        if (mode === 'ask') {
          setMode('search');
          focusInput();
        } else {
          // Close only. The blur that used to live here is gone: on desktop
          // the field is inside the closing plate and has to come back to the
          // bar WITH focus, and an explicit blur races the restore and wins,
          // dropping the keyboard user on <body>. Focus restoration is owned
          // by one place — `restoreFocusToField` below — for both shells.
          setIsOpen(false);
          restoreFocusToField();
        }
        return;
      }

      // Tab → inline completion against top suggestion's prefix.
      if (e.key === 'Tab' && !e.shiftKey && query && suggestions[0]) {
        const top = suggestions[0];
        const candidate = (top.name || top.title || '').toString();
        if (
          candidate &&
          candidate.toLowerCase().startsWith(query.toLowerCase()) &&
          candidate !== query
        ) {
          e.preventDefault();
          setQuery(candidate);
          return;
        }
      }

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        setResultsFocused((i) => {
          if (suggestions.length === 0) return null;
          if (i === null) return 0;
          return Math.min(i + 1, suggestions.length - 1);
        });
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setResultsFocused((i) => (i === null || i === 0 ? null : i - 1));
        return;
      }

      if (e.key === 'Enter') {
        if (resultsFocused !== null && suggestions[resultsFocused]) {
          e.preventDefault();
          handleSelectSuggestion(suggestions[resultsFocused]);
          return;
        }
        handleSearch();
      }
    },
    [
      mode,
      query,
      suggestions,
      resultsFocused,
      setScope,
      focusInput,
      handleSelectSuggestion,
      handleSearch,
      restoreFocusToField,
    ],
  );

  // ⌘K / Ctrl+K hotkey — only the owning mount BINDS it (see `hotkey` prop).
  useSearchHotkey(() => {
    setIsOpen(true);
    focusInput();
  }, hotkey);

  // Only one search sheet open at a time across the two mounts.
  useEffect(() => {
    openMounts.add(setIsOpen);
    return () => {
      openMounts.delete(setIsOpen);
    };
  }, []);
  useEffect(() => {
    if (!isOpen) return;
    for (const close of openMounts) if (close !== setIsOpen) close(false);
  }, [isOpen]);

  // Auto-focus when popover opens (search mode only — Ask owns its own input).
  useEffect(() => {
    if (isOpen && mode === 'search') focusInput();
  }, [isOpen, mode, focusInput]);

  /**
   * Return focus to the field when the overlay closes, so Escape does not drop
   * a keyboard user on <body> with no idea where the search went.
   *
   * This is an EFFECT, not Radix's `onCloseAutoFocus` callback and not a
   * timer. On desktop the field lives inside the closing plate, so at callback
   * time `inputRef` still points at the node React is tearing down and
   * focusing it does nothing. An effect keyed on `isOpen` runs after the
   * commit that puts the field back in the bar, so the ref is live.
   *
   * Deliberately not rAF: `requestAnimationFrame` does not run in a hidden or
   * backgrounded tab, which would leave focus stranded exactly when a restore
   * is queued and the reader tabs away and back.
   */
  const wasOpenRef = useRef(false);
  useEffect(() => {
    if (wasOpenRef.current && !isOpen && suppressReopenRef.current) {
      inputRef.current?.focus();
      suppressReopenRef.current = false;
    }
    wasOpenRef.current = isOpen;
  }, [isOpen]);

  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPod|iPad/.test(navigator.platform);

  const clearRecents = useCallback(() => {
    setRecentSearches([]);
    try {
      localStorage.removeItem('recent-searches');
    } catch {
      // The in-memory list is already cleared.
    }
  }, []);

  // "Add it to the map" from the no-results state. Reuses the header's own
  // contextual contribute target rather than hardcoding /submit, so the two
  // contribute affordances on the page cannot point at different places.
  const handleAddToMap = useCallback(() => {
    setIsOpen(false);
    navigate(getSubmitCta(location.pathname, t).route);
  }, [navigate, location.pathname, t]);

  const placeholder = useMemo(() => {
    const scoped = activeScope && SCOPE_PLACEHOLDER[activeScope];
    if (scoped && surface !== 'hero') return t(scoped[0], scoped[1]);
    return getPlaceholder(location.pathname, t, isMobile, surface);
  }, [activeScope, location.pathname, t, isMobile, surface]);

  const hero = size === 'hero';
  const inputHeight = hero ? (isMobile ? 56 : 64) : isMobile ? 48 : 40;
  const iconSize = hero ? 24 : isMobile ? 24 : 16;
  // Two mounts on one document must not share a DOM id or a landmark name.
  const listboxId = `qg-search-listbox-${surface}`;
  const landmarkLabel =
    surface === 'hero'
      ? t('search.heroLandmark', 'Search the network')
      : t('search.landmark', 'Site search');

  // Desktop opens the command modal; mobile keeps the anchored full-screen
  // sheet. The mock's centered 680px plate is a desktop shape — at 390px it
  // would be a full-bleed sheet with a wasted 4px border, which is what the
  // mobile branch already is.
  // The header icon opens the same anchored popup as Hub and You instead.
  const asModal = isOpen && !isMobile && !iconOnly;

  /**
   * The one search box. It renders EITHER in the header bar or inside the
   * modal — never both, because two `role="combobox"` inputs claiming the same
   * listbox is an ambiguity for a screen reader and for `e2e/search-ux.spec.ts`,
   * which resolves `input[role=combobox]` and then asserts aria-expanded flips
   * on that same element.
   *
   * Moving it between parents remounts the DOM node. That is fine and load-
   * bearing knowledge: `query` lives on this component, so the text survives,
   * and the open effect re-runs `focusInput()`, so the caret follows.
   */
  const searchField = (panel: boolean) => {
    const h = panel ? 48 : inputHeight;
    const icon = panel ? 20 : iconSize;
    return (
      // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- search landmark also acts as a click target to focus the inner input; keyboard handling provided.
      <div
        ref={searchBoxRef}
        role="search"
        aria-label={landmarkLabel}
        className={cn(
          'flex cursor-text items-center bg-background transition-colors',
          panel
            ? // Inside the plate the box has no border of its own: the panel's
              // own 4px edge is the box, and the 3px rule is what separates the
              // query from its results. `search-plate-field` moves the global
              // focus ring onto this row's bottom rule (index.css) — flush against the
              // plate's top edge, an outset ring is clipped by its
              // `overflow-hidden` into two severed arcs.
              'search-plate-field gap-2 border-b border-border-hairline px-4 py-2 sm:px-6'
            : hero
              ? // The homepage hero entry: the template's heavier edge and a
                // resting hard shadow, because it is the page's primary target
                // rather than a chrome control.
                'rounded-container border border-border-hairline shadow-soft'
              : 'rounded-container border border-border-hairline focus-within:shadow-soft',
        )}
        onClick={(event) => {
          if ((event.target as Element).closest('button')) return;
          setIsOpen(true);
          focusInput();
        }}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) return;
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            setIsOpen(true);
            focusInput();
          }
        }}
      >
        {/* On the phone sheet the leading slot is the way out: a back arrow
            where the eye and thumb already are, instead of a separate
            "Cancel" row under the field. In Ask mode it steps back to search,
            like Escape. */}
        {panel && isMobile ? (
          <button
            type="button"
            aria-label={
              mode === 'ask'
                ? t('search.backToSearch', 'Back to search')
                : t('search.close', 'Close search')
            }
            onClick={(e) => {
              e.stopPropagation();
              if (mode === 'ask') {
                setMode('search');
                focusInput();
              } else setIsOpen(false);
            }}
            className="-ms-2 me-2 grid size-11 shrink-0 place-items-center rounded-full text-foreground hover:bg-muted"
          >
            <ArrowLeft style={{ height: 20, width: 20 }} aria-hidden="true" />
          </button>
        ) : (
          <span
            aria-hidden="true"
            className={cn(
              'pointer-events-none shrink-0 items-center justify-center',
              // In the BAR, the magnifier is dropped below `sm`. It is pure
              // decoration — aria-hidden, pointer-events-none — and it was the
              // single most expensive thing in the box: 20px glyph plus 32px of
              // padding, 52px of a box that measures 99px at 320. With it and
              // the mic both present the input itself was 3px wide, i.e. you
              // could not see what you were typing. The placeholder and the 2px
              // border already say this is a search field. Same trade the
              // wordmark makes at the same breakpoint, for the same reason.
              panel
                ? 'inline-flex pe-4 text-foreground'
                : hero
                  ? // The hero spans its column and IS the page's primary target,
                    // so it has the room — and there the magnifier is part of the
                    // drawn design rather than chrome decoration. It keeps the
                    // icon at every width.
                    'inline-flex text-muted-foreground'
                  : 'hidden text-muted-foreground sm:inline-flex',
            )}
            style={{ height: h, paddingInline: panel ? undefined : isMobile ? 16 : 12 }}
          >
            {panel ? (
              <TransitIcon name="search" size={icon} />
            ) : (
              <Search style={{ height: icon, width: icon }} />
            )}
          </span>
        )}
        <Input
          ref={inputRef}
          type="text"
          aria-label={t('search.ariaLabel', 'Search Queer Guide')}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={isOpen}
          aria-controls={isOpen && mode === 'search' && query ? listboxId : undefined}
          aria-haspopup="listbox"
          aria-activedescendant={
            isOpen && mode === 'search' && resultsFocused !== null && suggestions[resultsFocused]
              ? `${listboxId}-option-${resultsFocused}`
              : undefined
          }
          placeholder={placeholder}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            if (mode === 'ask') setMode('search');
            if (!isOpen && !justSelectedRef.current) setIsOpen(true);
            justSelectedRef.current = false;
          }}
          onKeyDown={handleKeyDown}
          onFocus={() => {
            if (suppressReopenRef.current) {
              suppressReopenRef.current = false;
              return;
            }
            setIsOpen(true);
          }}
          autoComplete="off"
          // The field sits INSIDE this component's own bordered shell, so
          // it drops the primitive's border and fill — and therefore must
          // restate its foreground + placeholder (see inputPlateOverride
          // test: repainting the fill without the type is the failure
          // mode that once shipped white-on-#f5f5f5 at 1.09:1).
          className={cn(
            // px-0 is load-bearing at 390px. The Input primitive ships `px-4`,
            // i.e. 32px of padding this field cannot afford: the header row
            // gives the search box 169px on a 390px viewport, the leading icon
            // and the mic take ~96px of that, and the remaining 73px was then
            // halved to ~41px of content box — so the placeholder rendered as
            // a clipped "Searc". The wrapper already owns the icon inset on
            // both sides, so the primitive's padding was only ever doubling it.
            // text-ellipsis so a placeholder that still does not fit ends in
            // "…" rather than a hard cut mid-word. Chrome applies it to the
            // placeholder, which is what turns a field reading "Searc" into
            // one reading "Search…" — the difference between looking broken
            // and looking deliberately abbreviated. Matters at 320, and at the
            // md boundary where the long universal hint wants 266px and the
            // row can spare 238.
            'min-w-0 flex-1 truncate border-0 bg-transparent px-0 text-foreground placeholder:text-muted-foreground shadow-none outline-none focus-visible:ring-0 focus-visible:ring-offset-0',
            // The auto-focused field draws the global pink focus ring
            // (index.css `*:focus-visible`, `!important`). The mock shows
            // no ring, but that rule is the site's WCAG 2.4.7 guarantee
            // and no utility can beat `!important` anyway — a
            // `focus-visible:outline-none` here is a silent no-op that
            // reads as if it did something. On the plate the indicator moves to
            // the whole row's bottom rule (`.search-plate-field`), which
            // is an unlayered `!important` rule for that same reason.
            panel
              ? 'rounded-element px-2 font-medium placeholder:font-normal'
              : 'text-sm md:text-sm',
          )}
          style={{
            // Keep the query readable without letting the hint dominate discovery.
            fontSize: panel ? '1.0625rem' : isMobile ? '1rem' : '0.875rem',
            height: h,
          }}
        />
        {/* Trailing controls sit in a flex sibling cell (not absolutely
                positioned over the input) so their tap targets don't overlap
                the input — WCAG 2.5.8 target-size was failing the voice/clear
                buttons on every page (safe clickable space ~15px). */}
        <span className={cn('flex shrink-0 items-center gap-1.5', panel ? 'ps-2' : 'pe-2')}>
          {!query && voice.supported && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={
                voice.listening
                  ? t('search.stopVoice', 'Stop voice search')
                  : t('search.voice', 'Voice search')
              }
              aria-pressed={voice.listening}
              onClick={(e) => {
                e.stopPropagation();
                if (voice.listening) voice.stop();
                else voice.start();
              }}
              className={cn('p-0', voice.listening ? 'text-destructive' : 'text-muted-foreground')}
              style={{
                height: panel || isMobile ? 40 : 28,
                width: panel || isMobile ? 40 : 28,
              }}
            >
              <Mic style={{ height: isMobile ? 16 : 14, width: isMobile ? 16 : 14 }} />
            </Button>
          )}
          {/* The hint belongs to the CLOSED bar — inside the modal the
                    shortcut has already been spent, and the mock puts an `esc`
                    chip there instead. e2e/search-ux.spec.ts asserts this kbd
                    renders on an empty field, which is the closed state. */}
          {!query && !isMobile && !panel && (
            <kbd
              aria-hidden="true"
              className="pointer-events-none rounded-badge border border-border-hairline px-1.5 py-0.5 text-xs2 leading-none text-muted-foreground font-[inherit]"
            >
              {isMac ? '⌘K' : 'Ctrl+K'}
            </kbd>
          )}
          {query && suggestionsLoading && <TrackLoader size={isMobile ? 14 : 12} />}
          {query && (
            <Button
              variant="ghost"
              size="sm"
              aria-label="Clear search"
              className="p-0 text-muted-foreground hover:text-foreground"
              style={{ height: panel || isMobile ? 40 : 28, width: panel || isMobile ? 40 : 28 }}
              onClick={() => {
                setQuery('');
                focusInput();
              }}
            >
              <X style={{ height: isMobile ? 16 : 12, width: isMobile ? 16 : 12 }} />
            </Button>
          )}
          {/* Keyboard affordance, so desktop only — on the touch sheet there is
              no Esc key to teach, and the sheet already carries a
              thumb-reachable Cancel. */}
          {panel && !isMobile && (
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              aria-label={`${t('search.escape', 'esc')} ${t('search.close', 'Close search')}`}
              className="min-h-10 rounded-element border border-border-hairline px-2 text-xs2 font-medium uppercase leading-none text-muted-foreground transition-colors hover:bg-surface-container hover:text-foreground"
            >
              {t('search.escape', 'esc')}
            </button>
          )}
        </span>
      </div>
    );
  };

  // Escape / dismissal, shared by both shells. In Ask mode Escape steps BACK
  // to search rather than closing outright — losing a conversation to a
  // reflexive Escape is worse than one extra keypress.
  const handleDismissKey = useCallback(
    (e: { preventDefault: () => void }) => {
      if (mode === 'ask') {
        e.preventDefault();
        setMode('search');
        focusInput();
      } else {
        setIsOpen(false);
      }
    },
    [mode, focusInput],
  );

  // The results body is identical in both shells — only the frame differs.
  const popoverBody = (
    <Suspense
      fallback={
        <div className="p-4" role="status" aria-live="polite">
          <span className="sr-only">Loading search</span>
          <div className="h-4 w-2/3 animate-pulse rounded-badge bg-muted" />
          <div className="mt-2 h-4 w-1/2 animate-pulse rounded-badge bg-muted" />
        </div>
      }
    >
      {mode === 'ask' ? (
        <>
          {assistant.turnstile}
          <SearchAskPanel
            messages={assistant.messages}
            pending={assistant.pending}
            error={assistant.error}
            onSend={(m) => void assistant.send(m)}
            onBack={() => {
              setMode('search');
              focusInput();
            }}
            onSelectCard={navigateToCard}
          />
        </>
      ) : isMobile ? (
        <SearchPopoverMobile
          filtersSlot={filtersSlot}
          listboxId={listboxId}
          resultsFocused={resultsFocused}
          setResultsFocused={setResultsFocused}
          query={query}
          activeScope={activeScope}
          suggestions={suggestions}
          loading={suggestionsLoading}
          error={suggestionsError}
          trending={discoveryHits}
          discoverySource={discoverySource}
          setScope={setScope}
          onSelect={handleSelectSuggestion}
          onRetry={retrySuggestions}
          onSearchAll={() => handleSearch()}
          onClose={() => setIsOpen(false)}
          onPrefetch={prefetchRoute}
          navigate={navigate}
          onAsk={enterAsk}
          onAddToMap={handleAddToMap}
          recentSearches={recentSearches}
          onSelectRecent={(term) => {
            setQuery(term);
            handleSearch(term);
          }}
          clearRecents={clearRecents}
        />
      ) : (
        <SearchPopoverDesktop
          // Must match the input's `aria-controls`. Both mounts render this
          // body, so a hardcoded id would put a duplicate on the page AND
          // leave the hero input pointing at an element that is not its own.
          filtersSlot={filtersSlot}
          listboxId={listboxId}
          query={query}
          activeScope={activeScope}
          suggestions={suggestions}
          loading={suggestionsLoading}
          error={suggestionsError}
          trending={discoveryHits}
          discoverySource={discoverySource}
          recentSearches={recentSearches}
          setScope={setScope}
          onSelectIndex={(s, i) => {
            setResultsFocused(i);
            handleSelectSuggestion(s);
          }}
          resultsFocused={resultsFocused}
          setResultsFocused={setResultsFocused}
          onRetry={retrySuggestions}
          onSearchAll={() => handleSearch()}
          clearRecents={clearRecents}
          onSelectRecent={(term) => {
            setQuery(term);
            handleSearch(term);
          }}
          onSelectTrending={(hit) =>
            handleSelectSuggestion({
              id: hit.id,
              name: (hit.title || hit.name || '') as string,
              type: hit.type,
              icon: () => null,
              title: (hit.title || hit.name || '') as string,
              subtitle: hit.city as string | undefined,
              slug: hit.slug as string | undefined,
            })
          }
          onBrowse={(path) => {
            setIsOpen(false);
            navigate(path);
          }}
          onPrefetch={prefetchRoute}
          onAsk={enterAsk}
          onAddToMap={handleAddToMap}
        />
      )}
    </Suspense>
  );

  // ── Mobile: the sheet fills the viewport and the field travels into it ──
  //
  // The field MUST move. The sheet is `inset: 0` at 0.95 alpha, so it covers
  // the header — measured with elementFromPoint, the bar's input was not the
  // topmost element at its own centre while the sheet was open, i.e. you could
  // not see what you were typing. Moving it in is the same trick the desktop
  // plate uses, and it keeps the single-combobox invariant: the field is in
  // the bar or in the sheet, never both.
  if (isMobile) {
    return (
      <div className={cn(collapse ? 'shrink-0 sm:min-w-0 sm:flex-1' : 'min-w-0 flex-1')}>
        <Popover open={isOpen} onOpenChange={setIsOpen}>
          <PopoverAnchor asChild>
            <div className="relative">
              {isOpen ? (
                <div aria-hidden style={{ height: inputHeight }} />
              ) : (
                <>
                  {/* `collapse`: the trigger and the field are the SAME control
                      at two widths, and exactly one is in the tree at a time —
                      `sm:hidden` / `hidden sm:block`, never both. Two
                      `role="combobox"` inputs claiming one listbox is the
                      ambiguity this file exists to avoid, which is also why the
                      trigger is a plain button and cannot become a second one. */}
                  {collapse && (
                    <button
                      type="button"
                      aria-label={t('search.open', 'Search')}
                      onClick={() => {
                        setIsOpen(true);
                        focusInput();
                      }}
                      className="grid h-11 w-11 shrink-0 place-items-center rounded-container bg-muted text-foreground sm:hidden"
                    >
                      <TransitIcon name="search" size={24} />
                    </button>
                  )}
                  <div className={cn(collapse && 'hidden sm:block')}>{searchField(false)}</div>
                </>
              )}
            </div>
          </PopoverAnchor>
          <PopoverContent
            // qg-mobile-search-overlay: a CSS hook (src/index.css) that
            // neutralizes Radix's translated popper wrapper so the fixed
            // full-screen sheet anchors to the viewport, not the wrapper.
            // bg-background, not the primitive's `--popover`: this sheet is a
            // full page, and --popover is a slightly darker grey meant to lift
            // a small floating card off the paper. At full-bleed that grey
            // reads as a dimmed, disabled page.
            className="qg-mobile-search-overlay w-[var(--radix-popover-trigger-width)] overflow-hidden rounded-b-panel bg-background p-0 shadow-soft-lg"
            style={{
              position: 'fixed',
              inset: 0,
              width: '100vw',
              height: '100dvh',
              maxHeight: '100dvh',
              zIndex: 50,
            }}
            align="start"
            onOpenAutoFocus={(e) => {
              e.preventDefault();
              focusInput();
            }}
            onCloseAutoFocus={(e) => {
              // Same restore path as the modal — see restoreFocusToField.
              e.preventDefault();
              restoreFocusToField();
            }}
            onEscapeKeyDown={handleDismissKey}
            onPointerDownOutside={(e) => {
              // Clicking the search box itself is the anchor, not "outside" —
              // don't let Radix dismiss the popover we just opened.
              if (searchBoxRef.current?.contains(e.target as Node)) e.preventDefault();
            }}
            onInteractOutside={(e) => {
              if (searchBoxRef.current?.contains(e.target as Node)) e.preventDefault();
            }}
          >
            <div className="flex h-full min-h-0 flex-col">
              {/* The query row sits at the top of the sheet, under the safe
                  area, so it is visible while typing. */}
              <div style={{ paddingTop: 'env(safe-area-inset-top, 0px)' }}>{searchField(true)}</div>
              <div
                ref={popoverBodyRef}
                className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
              >
                {popoverBody}
              </div>
            </div>
          </PopoverContent>
        </Popover>
      </div>
    );
  }

  // ── Desktop: the field lifts out of the bar into a centered plate ────────
  return (
    <div className={cn(iconOnly ? 'shrink-0' : 'min-w-0 flex-1')}>
      {asModal ? (
        // A spacer, not the field: the field has moved into the plate, and
        // leaving a second combobox behind would give the listbox two owners.
        // Reserving its height keeps the header row from collapsing under the
        // modal, which reads as the page jumping as the scrim comes up.
        <div
          aria-hidden
          style={{ height: iconOnly ? 44 : inputHeight + 4, width: iconOnly ? 44 : undefined }}
        />
      ) : iconOnly ? (
        // Same popup as the header Hub and You menus: anchored under the icon.
        <Popover open={isOpen} onOpenChange={setIsOpen}>
          <PopoverAnchor virtualRef={HEADER_MENU_ANCHOR} />
          <PopoverTrigger asChild>
            <button
              type="button"
              aria-label={t('search.open', 'Search')}
              className={cn(
                'grid h-11 w-11 shrink-0 place-items-center rounded-element text-foreground transition-colors',
                HEADER_TRIGGER_CLASS,
              )}
            >
              <TransitIcon name="search" size={24} />
            </button>
          </PopoverTrigger>
          <PopoverContent
            {...HEADER_MENU_PROPS}
            aria-label={t('search.ariaLabel', 'Search Queer Guide')}
            className={cn(HEADER_MENU_CLASS, 'flex flex-col overflow-hidden p-0')}
            onOpenAutoFocus={(e) => {
              e.preventDefault();
              focusInput();
            }}
            onEscapeKeyDown={handleDismissKey}
          >
            {searchField(true)}
            <div className="min-h-0 flex-1 overflow-y-auto">{popoverBody}</div>
          </PopoverContent>
        </Popover>
      ) : (
        searchField(false)
      )}

      <DialogPrimitive.Root open={asModal} onOpenChange={setIsOpen}>
        <DialogPrimitive.Portal>
          {/* The mock's scrim is #111111cc — ink, not black, and unblurred:
              a blur behind a hard-edged plate reads as a soft shadow, which
              is the one depth cue this system does not use.
              Layered at --z-modal, not z-50: the cookie consent bar sits at
              --z-sticky (100) on first visits, and at z-50 it covered the
              bottom of this plate on phones, where "Browse everything" sits,
              so taps landed on the bar instead. */}
          <DialogPrimitive.Overlay className="fixed inset-0 z-[var(--z-modal)] bg-foreground/80 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0" />
          <DialogPrimitive.Content
            className="fixed inset-x-0 top-[8vh] z-[var(--z-modal)] mx-auto flex max-h-[84vh] w-[calc(100%-3rem)] max-w-[680px] flex-col overflow-hidden bg-card shadow-soft-lg duration-fast data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0 rounded-container"
            onOpenAutoFocus={(e) => {
              e.preventDefault();
              focusInput();
            }}
            onCloseAutoFocus={(e) => {
              // Send focus back to the field the plate came out of, not to
              // document.body — otherwise Escape drops the reader at the top
              // of the page with no idea where the search went.
              //
              // The focus MUST be deferred. This fires while the field is still
              // mounted inside the closing plate, so `inputRef` points at the
              // node being torn down; focusing it is a no-op and focus lands on
              // <body>. One tick later React has committed the field back into
              // the bar and the ref points at the live node. Measured: without
              // the defer, `document.activeElement === inputRef.current` is
              // false after Escape.
              e.preventDefault();
              restoreFocusToField();
            }}
            onEscapeKeyDown={handleDismissKey}
          >
            <DialogPrimitive.Title className="sr-only">
              {t('search.ariaLabel', 'Search Queer Guide')}
            </DialogPrimitive.Title>
            {searchField(true)}
            <div ref={popoverBodyRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
              {popoverBody}
            </div>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </div>
  );
};
