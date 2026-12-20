import React, { Suspense } from 'react';
import { useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Header } from '@/components/layout/Header';
import { Footer } from '@/components/layout/Footer';
import { MobileBottomNav } from '@/components/layout/MobileBottomNav';
import { TripContextBar } from '@/components/trips/TripContextBar';
import { TripIntentResume } from '@/components/trips/TripIntentResume';
import { RecoveryRedirect } from '@/components/auth/RecoveryRedirect';
import { BreadcrumbBar } from '@/components/breadcrumbs/BreadcrumbBar';
import { useOnlineHeartbeat } from '@/hooks/useOnlineHeartbeat';
import { useShareMessageKeys } from '@/hooks/useShareMessageKeys';
import { useAuth } from '@/hooks/useAuth';
import { ErrorBoundary } from '@/components/error/ErrorBoundary';
import { QuickExitFloating } from '@/components/safety/QuickExitFloating';
import { TrackGround } from '@/components/layout/TrackGround';
import { useStickyGlass } from '@/hooks/useStickyGlass';
import { lazyOptional } from '@/utils/lazyRetry';
import { isMapRoute, isAdminRoute, isCompactFooterRoute, stripLocale } from '@/lib/locale';

// Peripheral chrome — banners and the feedback FAB. None of these are
// above-the-fold or interaction-critical on first paint, so defer their
// modules to a lazy chunk and mount them via Suspense with a null
// fallback. lazyOptional() makes a permanent chunk-load failure render
// nothing (instead of throwing into the parent boundary) — losing the
// cookie banner is always strictly better than blanking the entire app.
const FeedbackButton = lazyOptional(() =>
  import('@/components/feedback/FeedbackButton').then((m) => ({ default: m.FeedbackButton })),
);
const CookieConsentBanner = lazyOptional(() =>
  import('@/components/privacy/CookieConsentBanner').then((m) => ({
    default: m.CookieConsentBanner,
  })),
);
const InstallBanner = lazyOptional(() =>
  import('@/components/pwa/InstallBanner').then((m) => ({ default: m.InstallBanner })),
);

/**
 * Visual chrome around the route content: header, footer, banners, skip-link, background.
 * Children are the route table (`<AppRoutes />`).
 *
 * Several routes opt out of parts of it.
 *
 * /map is rendered full-bleed: footer is hidden on this route so the map
 * can fill the viewport below the header without forcing a scroll past
 * it to reach language/currency/theme controls (those still live in the
 * user menu in the header).
 *
 * /admin/* opts out of ALL public chrome. AdminShell brings its own top bar,
 * breadcrumbs and navigation, so rendering the public ones as well stacked
 * five bars above the fold and let the floating MobileBottomNav cover the
 * bottom of every admin page (admin content never got the footer wrapper's
 * `pb-24` clearance). Each block is gated in place rather than early-returning
 * a different tree, so `{children}` keeps its index in the children array and
 * React reconciles the route subtree instead of remounting it as the pathname
 * flips. CookieConsentBanner stays mounted on admin deliberately: a first-time
 * visitor landing straight on /admin must still get the consent prompt.
 *
 * /help and /help/:country used to opt out of this chrome too (#4062): no
 * header, no rail, no footer, no bottom nav, no cookie banner. The reasoning
 * was that a visitor in distress should not have to filter navigation before
 * finding the action. In practice it made the one page a frightened visitor is
 * most likely to land on cold the one page that does not look like the site —
 * no way back to anything, and a layout whose unfamiliarity is its own small
 * tax. The crisis affordances did not need the chrome removed to work: the
 * emergency numbers live in CrisisBar, the life-safety strip at the top of the
 * page, and Hide screen / Quick exit sit directly beneath it, above the fold
 * and inside the content column rather than floating over it. So /help is an
 * ordinary page again and `isHelpRoute` is gone from this file.
 *
 * There is no page-view tracker component here any more, and there must not be
 * one again. `AnalyticsTracker` used to be mounted at this level and was
 * justified in this very comment with "gating it would silently drop admin
 * pageviews" — but it reached `supabase.functions.invoke('umami-analytics')`
 * directly, past `analyticsLoader.ts`, so it tracked every visitor regardless
 * of consent or Do Not Track while the Cookie policy said analytics loads
 * "only with your consent". Measured on prod 2026-09-12 it carried 98.9% of
 * all sessions, and reproduced in a browser: one visit to /travel with six
 * scroll steps emitted 22 beacons — 11 through the consent-gated path and 11
 * through this one, a perfect duplicate of every page view.
 *
 * Page views are now the job of `public/umami.js` alone, injected by
 * `src/utils/analyticsLoader.ts` only after explicit consent. Custom events go
 * through `window.umami.track` (see `src/utils/travelAnalytics.ts`), a global
 * that exists only when that script was injected — so the gate cannot be
 * bypassed by forgetting to check it. `eslint-rules/no-ungated-analytics.js`
 * enforces both halves.
 */
export const LayoutShell = ({ children }: { children: React.ReactNode }) => {
  const { pathname } = useLocation();
  const { t } = useTranslation();
  // Match /map and /:locale/map (locale prefix is optional in the router).
  const isFullBleedMap = isMapRoute(pathname);
  const isAdmin = isAdminRoute(pathname);
  const { user } = useAuth();
  const isHome = stripLocale(pathname) === '/';
  // Panel 09: single-purpose flows and account screens get the one-line paper
  // footer instead of the full ink plate. See isCompactFooterRoute.
  const footerVariant = isCompactFooterRoute(pathname) ? 'compact' : 'full';
  const reservePublicViewport = !isAdmin && !isFullBleedMap && footerVariant === 'full';
  // Online status (friends-only and the global dot): a server-checked
  // heartbeat, not a channel.
  useOnlineHeartbeat();
  // Message keys for participants' new devices, from any page.
  useShareMessageKeys();
  // Sticky filter/section bars are transparent over the ground until pinned.
  useStickyGlass(pathname);

  // Key route transitions by the first non-locale segment so detail-page
  // tab switches don't trigger a full fade (only true route changes do).

  const tree = (
    <div className="site-layout min-h-screen flex flex-col">
      {/* Skip link for keyboard users (a11y: WCAG 2.4.1). AdminShell renders
        its own ("Skip to admin content"), so this one would just be a
        competing first tab stop inside the console. */}
      {!isAdmin && (
        <a
          href="#main-content"
          // `focus:start-2`, not `focus:left-2`: a physical offset puts the
          // skip link in the wrong corner under `dir="rtl"` (ar), which is the
          // one corner a keyboard user's first Tab is looking at.
          //
          // `focus:text-15`, not `focus:text-sm` — 14px is raw Tailwind and
          // off the micro-scale ladder.
          //
          // No hand-rolled outline here any more: `*:focus-visible` in
          // index.css is a 2px `!important` ring, so the `outline-[3px]` this
          // carried was a second, losing ring definition.
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:start-2 focus:z-[9999] focus:bg-card focus:text-foreground focus:px-4 focus:py-2 focus:rounded-element focus:font-semibold focus:text-15 focus:no-underline"
        >
          {t('a11y.skipToContent', 'Skip to main content')}
        </a>
      )}

      {/* The ground: the four tracks as bendy lines, fixed behind the content
          column (TrackGround.tsx). The root above carries NO background of
          its own on purpose — an opaque root or backdrop here is exactly what
          hid the ground on every page until 2026-11-27.

          Admin keeps a plain backdrop: /admin/design renders literal colour
          swatches for judging, and texture behind a swatch defeats the one
          thing that surface exists to do. */}
      {isAdmin ? (
        <div aria-hidden="true" className="fixed inset-0 z-0 pointer-events-none bg-background" />
      ) : (
        <TrackGround pathname={pathname} />
      )}
      {/* Outside the !isAdmin branch on purpose: a recovery link can land on
          any path, including an admin one, and must still reach the reset
          page. */}
      <RecoveryRedirect />
      {/* Header + banners are wrapped in dedicated error boundaries so a crash
        in (e.g.) the avatar menu's notifications subscription cannot blank the
        whole app. The inner ErrorBoundary in routes.tsx handles route-level
        crashes; this outer boundary catches the chrome. */}
      {!isAdmin && (
        <>
          {/* The header is a DIRECT child of the flex column, deliberately NOT
              inside the chrome wrapper below. `position: sticky` can only
              travel inside its parent's box, and that wrapper is exactly as
              tall as the chrome it contains — so a header nested in it stuck
              for 0px and scrolled straight off, which is why the compact ink
              state (Header.tsx panel 02) was never once visible in production.
              The wrapper's `z-10` also capped the header's own `z-1100` to
              that stacking context, letting the equally-z-10 content column
              below paint over it. Anything given `sticky` here must be a child
              of the tall column, not of a wrapper sized to its own content. */}
          <ErrorBoundary section="header" fallback={null}>
            <Header />
          </ErrorBoundary>
          <div className="relative z-10">
            <TripIntentResume />
            <ErrorBoundary section="banners" fallback={null}>
              <TripContextBar />
            </ErrorBoundary>
            {!isFullBleedMap && !isHome && (
              <ErrorBoundary section="breadcrumbs" fallback={null}>
                <BreadcrumbBar />
              </ErrorBoundary>
            )}
          </div>
        </>
      )}
      {/* Route transitions live in RouteFade (routes.tsx) — the former
          AnimatePresence mode="wait" wrapper here both duplicated that fade
          and held every incoming route's paint hostage to the exit animation,
          while chaining framer-motion onto the entry bundle. */}
      {/* Public content reserves its viewport while lazy route code is pending.
          A shorter shell exposes the footer, then shifts it away when the
          actual page arrives. Compact account flows and maps keep their sizing. */}
      <div
        className={`relative z-10 flex-1 flex flex-col${reservePublicViewport ? ' min-h-screen' : ''}`}
      >
        {children}
      </div>
      {!isFullBleedMap && !isAdmin && (
        <div className="relative z-10 pb-24 md:pb-0">
          <ErrorBoundary section="footer" fallback={null}>
            <Footer variant={footerVariant} />
          </ErrorBoundary>
        </div>
      )}
      {!isAdmin && (
        <ErrorBoundary section="mobile-bottom-nav" fallback={null}>
          <MobileBottomNav />
        </ErrorBoundary>
      )}
      {/* Eager, never lazy: an exit button that waits for a chunk is not one. */}
      {!isAdmin && (
        <ErrorBoundary section="quick-exit" fallback={null}>
          <QuickExitFloating />
        </ErrorBoundary>
      )}
      {/* Belt-and-suspenders: lazyOptional already swallows permanent
        failures, but a dedicated boundary with fallback={null} ensures
        any unexpected throw inside these banners can never blank the
        whole layout. */}
      <ErrorBoundary section="peripheral-chrome" fallback={null}>
        <Suspense fallback={null}>
          <CookieConsentBanner />
          {/* Signed-in members contribute from the Hub menu's Contribute tab;
              signed-out visitors have no Hub menu, so they keep this window. */}
          {!isAdmin && !isHome && !user && <FeedbackButton />}
          {!isAdmin && <InstallBanner />}
        </Suspense>
      </ErrorBoundary>
    </div>
  );

  return tree;
};
