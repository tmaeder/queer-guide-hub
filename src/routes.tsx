import { localizedRedirectTarget } from '@/lib/localizedRedirectTarget';
import { RedirectWithSearch } from '@/components/admin/RedirectWithSearch';
import { GovernanceRedirect } from '@/components/admin/GovernanceRedirect';
import React, { Suspense } from 'react';
import { Route, Navigate, useLocation, useParams } from 'react-router';
import { RoutesWithLeafSuspense as Routes } from '@/components/routing/RoutesWithLeafSuspense';
import { useTranslation } from 'react-i18next';
import { useSearchTelemetry } from '@/providers/SearchTelemetryProvider';
import { AdminRouteGuard } from '@/components/security/AdminRouteGuard';
import { ReviewLandingPrefetch } from '@/components/admin/review-workspace/ReviewLandingPrefetch';
import { LocaleRouter } from '@/components/routing/LocaleRouter';
import { AuthAliasRedirect } from '@/components/routing/AuthAliasRedirect';
import { ErrorBoundary } from '@/components/error/ErrorBoundary';
import { RouteFade } from '@/components/layout/RouteFade';
import { PageContainer } from '@/components/layout/PageContainer';
import { PageLoadingState } from '@/components/layout/PageLoadingState';
import { lazyRetry } from '@/utils/lazyRetry';
import { SUBMISSION_ROUTE_TYPES } from '@/config/submissionRouteTypes';
import { DEFAULT_LOCALE, isSupportedLocale } from '@/i18n/languages';
import { useAuth } from '@/hooks/useAuth';
import { legacySettingsDestination } from '@/lib/profileEditing';

function CrmLegacyRedirect({ section }: { section: 'claims' | 'affiliate' | 'marketing' }) {
  return <RedirectWithSearch to="/admin/postfach" query={{ view: 'crm', section }} />;
}

const TripInvitationsPage = lazyRetry(() => import('./pages/trips/TripInvitationsPage'));
// The homepage hero is critical content; its below-fold bands split separately.
const Index = lazyRetry(() => import('./pages/Index'));
const Venues = lazyRetry(() => import('./pages/Venues'));
const EntityDetail = lazyRetry(() => import('./pages/EntityDetail'));
const SpotDetail = lazyRetry(() => import('./pages/SpotDetail'));
const Spots = lazyRetry(() => import('./pages/Spots'));
const Guides = lazyRetry(() => import('./pages/Guides'));
const GuideDetail = lazyRetry(() => import('./pages/GuideDetail'));
const ObservanceDetail = lazyRetry(() => import('./pages/ObservanceDetail'));
const Observances = lazyRetry(() => import('./pages/Observances'));
const CultureSymbols = lazyRetry(() => import('./pages/CultureSymbols'));
const ProfilePage = lazyRetry(() => import('./pages/profile/ProfilePage'));
const UsernameRedirect = lazyRetry(() => import('./pages/profile/UsernameRedirect'));
const SettingsPage = lazyRetry(() => import('./pages/Settings'));
const VenuePersonalization = lazyRetry(() => import('./pages/onboarding/VenuePersonalization'));
const Events = lazyRetry(() => import('./pages/Events'));
const EventDetail = lazyRetry(() => import('./pages/EventDetail'));
const Cruises = lazyRetry(() => import('./pages/Cruises'));
const Tours = lazyRetry(() => import('./pages/Tours'));
const TourDetail = lazyRetry(() => import('./pages/TourDetail'));
const Retreats = lazyRetry(() => import('./pages/Retreats'));
const Marketplace = lazyRetry(() => import('./pages/Marketplace'));
const MarketplaceItemDetail = lazyRetry(() => import('./pages/MarketplaceItemDetail'));
const MarketplaceCategory = lazyRetry(() => import('./pages/MarketplaceCategory'));
const MarketplaceCategories = lazyRetry(() => import('./pages/MarketplaceCategories'));
const MarketplaceMerchant = lazyRetry(() => import('./pages/MarketplaceMerchant'));
const MarketplaceBrand = lazyRetry(() => import('./pages/MarketplaceBrand'));
const MarketplaceBrands = lazyRetry(() => import('./pages/MarketplaceBrands'));
const Organizations = lazyRetry(() => import('./pages/Organizations'));
const HistoryTimeline = lazyRetry(() => import('./pages/HistoryTimeline'));
const VisualCulture = lazyRetry(() => import('./pages/VisualCulture'));
const CulturalNodeDetail = lazyRetry(() => import('./pages/CulturalNodeDetail'));
const MarketplaceShare = lazyRetry(() => import('./pages/MarketplaceShare'));
const MarketplaceCollection = lazyRetry(() => import('./pages/MarketplaceCollection'));
const Wishlist = lazyRetry(() => import('./pages/Wishlist'));
const Wishlists = lazyRetry(() => import('./pages/Wishlists'));

const GoingOut = lazyRetry(() => import('./pages/intent/GoingOut'));
const RightsIntent = lazyRetry(() => import('./pages/intent/Rights'));
const RightsSources = lazyRetry(() => import('./pages/rights/RightsSources'));
const RightsMethodology = lazyRetry(() => import('./pages/rights/RightsMethodology'));
const TransRights = lazyRetry(() => import('./pages/rights/TransRights'));
const Styleguide = lazyRetry(() => import('./pages/Styleguide'));
const TagsIndex = lazyRetry(() => import('./pages/TagsIndex'));
const KnowledgePlaces = lazyRetry(() => import('./pages/KnowledgePlaces'));
const KnowledgeIndex = lazyRetry(() => import('./pages/KnowledgeIndex'));
const KnowledgeSection = lazyRetry(() => import('./pages/KnowledgeSection'));
const TagDetail = lazyRetry(() => import('./pages/TagDetail'));
const SubstanceInteractionsPage = lazyRetry(() => import('./pages/SubstanceInteractionsPage'));
const StiGuidePage = lazyRetry(() => import('./pages/StiGuidePage'));
const HealthPage = lazyRetry(() => import('./pages/HealthPage'));
const SexRelationshipsPage = lazyRetry(() => import('./pages/SexRelationshipsPage'));
const Competitions = lazyRetry(() => import('./pages/Competitions'));
const ManagedCompetitionCategoryPage = lazyRetry(
  () => import('./pages/ManagedCompetitionCategoryPage'),
);
const CompetitionCategoryPage = lazyRetry(() => import('./pages/CompetitionCategoryPage'));
const ConnectionsExplorer = lazyRetry(() => import('./pages/explore/ConnectionsExplorer'));
const Personalities = lazyRetry(() => import('./pages/Personalities'));
const PersonalityDetail = lazyRetry(() => import('./pages/PersonalityDetail'));
// CMS-managed pages (content from cms_pages table)
const CMSRoutePage = lazyRetry(() => import('./pages/CMSRoutePage'));
const ContentTypeMap = lazyRetry(() => import('./pages/admin/ContentTypeMap'));
const ClaimOrRegister = lazyRetry(() => import('./pages/ClaimOrRegister'));
const About = lazyRetry(() => import('./pages/About'));
const AppInstall = lazyRetry(() => import('./pages/AppInstall'));
const BrandGuidelines = lazyRetry(() => import('./pages/Brand'));
const Contact = lazyRetry(() => import('./pages/Contact'));
const Auth = lazyRetry(() => import('./pages/Auth'));
const AuthCallback = lazyRetry(() => import('./pages/AuthCallback'));
const ResetPassword = lazyRetry(() => import('./pages/ResetPassword'));
const ClaimUsername = lazyRetry(() => import('./pages/ClaimUsername'));
const ExtensionInstall = lazyRetry(() => import('./pages/ExtensionInstall'));
const OnboardingWelcome = lazyRetry(() => import('./pages/onboarding/Welcome'));
const SearchPersonalization = lazyRetry(() => import('./pages/onboarding/SearchPersonalization'));
// Dev-only design showcase — not shipped as a public route in production.
const PatternLibrary = lazyRetry(() => import('./pages/PatternLibrary'));

// Unified Admin Shell (wraps all /admin/* routes)
const loadAdminShell = () =>
  import('./components/admin/shell/AdminShell').then((m) => ({ default: m.AdminShell }));
const AdminShell = lazyRetry(loadAdminShell);

// Admin page components (rendered inside AdminShell via Outlet)
const loadAdminDashboard = () => import('./pages/admin/AdminDashboard');
const AdminDashboard = lazyRetry(loadAdminDashboard);
const warmReviewLanding = () => Promise.allSettled([loadAdminShell(), loadAdminDashboard()]);
const AdminAnalytics = lazyRetry(() => import('./pages/admin/AdminAnalytics'));
const AdminUsers = lazyRetry(() => import('./pages/admin/AdminUsers'));
const AdminTrust = lazyRetry(() => import('./pages/admin/AdminTrust'));
const AdminKnowledgeEditorial = lazyRetry(() => import('./pages/admin/AdminKnowledgeEditorial'));
const AdminTaxonomies = lazyRetry(() => import('./pages/admin/AdminTaxonomies'));
const AdminTags = lazyRetry(() => import('./pages/admin/AdminTags'));
const AdminNewsSources = lazyRetry(() => import('./pages/admin/AdminNewsSources'));
const AdminNewsAuthors = lazyRetry(() => import('./pages/admin/AdminNewsAuthors'));
const AdminNewsAuthorArticles = lazyRetry(() => import('./pages/admin/AdminNewsAuthorArticles'));
const Cities = lazyRetry(() => import('./pages/Cities'));
const CitiesCompare = lazyRetry(() => import('./pages/cities/Compare'));
const CityDetail = lazyRetry(() => import('./pages/CityDetail'));
const CountryDetail = lazyRetry(() => import('./pages/CountryDetail'));
const Travel = lazyRetry(() => import('./pages/Travel'));
const MapPage = lazyRetry(() => import('./pages/Map'));
const PersonalityDataSheet = lazyRetry(() => import('./pages/admin/PersonalityDataSheet'));
const PersonalitiesAdmin = lazyRetry(() => import('./pages/admin/PersonalitiesAdmin'));
const MilestonesAdmin = lazyRetry(() => import('./pages/admin/MilestonesAdmin'));
const AdminMailbox = lazyRetry(() => import('./pages/admin/AdminMailbox'));
const AdminDiagnostics = lazyRetry(() => import('./pages/admin/QualityHub'));
const AdminTrash = lazyRetry(() => import('./pages/admin/AdminTrash'));
const ContentGraph = lazyRetry(() => import('./pages/admin/ContentGraph'));
const EmailUpdates = lazyRetry(() => import('./pages/EmailUpdates'));

const AdminSearchIntelligence = lazyRetry(() => import('./pages/admin/AdminSearchIntelligence'));
const AdminDesignSystem = lazyRetry(() => import('./pages/admin/DesignSystem'));
const AdminHandbook = lazyRetry(() => import('./pages/admin/AdminHandbook'));
const AdminStyleguide = lazyRetry(() => import('./pages/admin/AdminStyleguide'));
const SharedRedirectReport = lazyRetry(() => import('./pages/SharedRedirectReport'));
const SharedMediaFolder = lazyRetry(() => import('./pages/SharedMediaFolder'));
const RedirectMemberWorkspace = lazyRetry(() => import('./pages/RedirectMemberWorkspace'));
const AdminRedirects = lazyRetry(() => import('./pages/admin/AdminRedirects'));

// New feature pages
const Hotels = lazyRetry(() => import('./pages/Hotels'));
const HotelDetail = lazyRetry(() => import('./pages/HotelDetail'));
const QueerVillageDetail = lazyRetry(() => import('./pages/QueerVillageDetail'));
const PlaceDetail = lazyRetry(() => import('./pages/PlaceDetail'));
// Festival brands (public.festivals) and their editions — see docs/plans/2026-11-22-festival-multi-event-structure-design.md
const Festivals = lazyRetry(() => import('./pages/Festivals'));
const FestivalDetail = lazyRetry(() => import('./pages/FestivalDetail'));

// New admin pages
const CulturalGraphAdmin = lazyRetry(() => import('./pages/admin/CulturalGraphAdmin'));
const AdminGeography = lazyRetry(() => import('./pages/admin/AdminGeography'));
const AdminPlacesEditorial = lazyRetry(() => import('./pages/admin/AdminPlacesEditorial'));
const AdminGovernance = lazyRetry(() => import('./pages/admin/AdminGovernance'));
const AdminAutomation = lazyRetry(() => import('./pages/admin/AdminAutomation'));
const AdminFeedback = lazyRetry(() => import('./pages/admin/feedback'));
const AdminNotFound = lazyRetry(() => import('./pages/admin/AdminNotFound'));
const AdminMarketing = lazyRetry(() => import('./pages/admin/AdminMarketing'));
const AdminBusiness = lazyRetry(() => import('./pages/admin/AdminBusiness'));
const AdminVerein = lazyRetry(() => import('./pages/admin/AdminVerein'));
const OrganisationsWorkspace = lazyRetry(() => import('./pages/admin/OrganisationsWorkspace'));

// CMS components rendered as admin views
const ContentListPanel = lazyRetry(() =>
  import('./components/cms/ContentListPanel').then((m) => ({ default: m.ContentListPanel })),
);
// ReviewQueue (CMS) is now loaded inside AdminReview page
const MediaLibrary = lazyRetry(() =>
  import('./components/cms/MediaLibrary').then((m) => ({ default: m.MediaLibrary })),
);
const MediaDetailPage = lazyRetry(() =>
  import('./components/cms/MediaLibrary/MediaDetailPage').then((m) => ({
    default: m.MediaDetailPage,
  })),
);
const AuditLog = lazyRetry(() =>
  import('./components/cms/AuditLog').then((m) => ({ default: m.AuditLog })),
);

// Import Hub components rendered as admin views

// Dashboard sub-views
const SecurityMonitoringDashboard = lazyRetry(() =>
  import('./components/admin/SecurityMonitoringDashboard').then((m) => ({
    default: m.SecurityMonitoringDashboard,
  })),
);
const CloudflareDashboard = lazyRetry(() =>
  import('./components/admin/CloudflareDashboard').then((m) => ({
    default: m.CloudflareDashboard,
  })),
);
const ProfessionDetail = lazyRetry(() => import('./pages/ProfessionDetail'));
const News = lazyRetry(() => import('./pages/News'));
const NewsArchive = lazyRetry(() => import('./pages/NewsArchive'));
const Podcasts = lazyRetry(() => import('./pages/Podcasts'));
const PodcastShow = lazyRetry(() => import('./pages/PodcastShow'));
const NewsDetail = lazyRetry(() => import('./pages/NewsDetail'));
const NewsStoryDetail = lazyRetry(() => import('./pages/NewsStoryDetail'));

const IntimateOnboard = lazyRetry(() => import('./pages/intimate/IntimateOnboard'));
const Cruising = lazyRetry(() => import('./pages/Cruising'));
const KinkChecklist = lazyRetry(() => import('./pages/tools/KinkChecklist'));
const KinkShareView = lazyRetry(() => import('./pages/tools/KinkShareView'));
const WorkbookRunner = lazyRetry(() => import('./pages/tools/WorkbookRunner'));

const People = lazyRetry(() => import('./pages/people/People'));
const PeopleMode = lazyRetry(() => import('./pages/people/PeopleMode'));
const TravelMeet = lazyRetry(() => import('./pages/people/TravelMeet'));
const Community = lazyRetry(() => import('./pages/Community'));

const HubPage = lazyRetry(() => import('./pages/hub/HubPage'));
const Messages = lazyRetry(() => import('./pages/Messages'));
const GroupDetail = lazyRetry(() => import('./pages/GroupDetail'));
const GroupInviteAccept = lazyRetry(() => import('./pages/GroupInviteAccept'));
const ClaimInvitation = lazyRetry(() => import('./pages/ClaimInvitation'));
const HandleOrNotFound = lazyRetry(() => import('./pages/social/HandleOrNotFound'));
const PostDetail = lazyRetry(() => import('./pages/social/PostDetail'));
const BlueskyCallback = lazyRetry(() => import('./pages/social/BlueskyCallback'));
const SearchResults = lazyRetry(() => import('./pages/search/SearchPage'));
const TripWorkspace = lazyRetry(() => import('./pages/trips/TripWorkspace'));
const SharedTripPage = lazyRetry(() => import('./pages/trips/SharedTripPage'));
const TripSubrouteRedirect = lazyRetry(() => import('./pages/trips/TripSubrouteRedirect'));
const Donate = lazyRetry(() => import('./pages/Donate'));
const Verein = lazyRetry(() => import('./pages/Verein'));
const Technical = lazyRetry(() => import('./pages/Technical'));
const Sitemap = lazyRetry(() => import('./pages/Sitemap'));
const ContributePage = lazyRetry(() => import('./pages/ContributePage'));
const FeedbackBoard = lazyRetry(() => import('./pages/FeedbackBoard'));
const SosGuide = lazyRetry(() => import('./pages/SosGuide'));
const SosAlertPage = lazyRetry(() => import('./pages/SosAlertPage'));
const HelpHotlines = lazyRetry(() => import('./pages/HelpHotlines'));
const CMSPage = lazyRetry(() => import('./pages/Page'));
const ShareTarget = lazyRetry(() => import('./pages/ShareTarget'));
const PridePage = lazyRetry(() => import('./pages/Pride'));

function ContentTypeRoute() {
  const { type } = useParams();
  const { search } = useLocation();
  if (type === 'feedback' && !new URLSearchParams(search).get('edit')) {
    return <RedirectWithSearch to="/admin/feedback" query={{ tab: 'triage' }} />;
  }
  return <ContentListPanel />;
}

/** Old settings links (/hub/settings, /me/settings, /profile/settings) → /settings/<section>. */
function SettingsRedirect() {
  const { locale } = useParams<{ locale?: string }>();
  const location = useLocation();
  const { user, loading } = useAuth();
  const prefix =
    locale && isSupportedLocale(locale) && locale !== DEFAULT_LOCALE ? `/${locale}` : '';
  if (loading) return <PageLoadingState variant="list" count={2} />;
  if (!user)
    return (
      <Navigate
        to={`${prefix}/auth?redirect=${encodeURIComponent(location.pathname + location.search + location.hash)}`}
        replace
      />
    );
  return (
    <Navigate
      to={`${prefix}${legacySettingsDestination(user.id, location.search)}${location.hash}`}
      replace
    />
  );
}

/** /admin/review merged into governance triage — preserve ?tab=/?queue= deep links. */
function ReviewRedirect() {
  const location = useLocation();
  return (
    <Navigate to={`/admin/governance?mode=triage&${location.search.replace(/^\?/, '')}`} replace />
  );
}

/** Maps the legacy /profile/footprint/:userId/public URL to the unified profile Travel tab. */
function FootprintRedirect() {
  const { userId } = useParams<{ userId: string }>();
  return <Navigate to={`/user/${userId}/travel`} replace />;
}

/**
 * Identity tabs formerly under /me/* need the signed-in user's id to land on
 * the unified public-profile route (/user/:id/:tab). Locale-preserving,
 * search-preserving; anonymous visitors go to /auth.
 */
function MeRedirect({ tab }: { tab?: string }) {
  const { user, loading } = useAuth();
  const { locale } = useParams<{ locale?: string }>();
  const location = useLocation();
  const prefix =
    locale && isSupportedLocale(locale) && locale !== DEFAULT_LOCALE ? `/${locale}` : '';
  if (loading) return null;
  if (!user) return <Navigate to={`${prefix}/auth`} replace />;
  return (
    <Navigate to={`${prefix}/user/${user.id}${tab ? `/${tab}` : ''}${location.search}`} replace />
  );
}

/**
 * Legacy /resources/:tagName → /tags/:tagName redirect, preserving locale prefix.
 */
function ResourcesTagRedirect() {
  const { tagName, locale } = useParams<{ tagName: string; locale?: string }>();
  const prefix =
    locale && isSupportedLocale(locale) && locale !== DEFAULT_LOCALE ? `/${locale}` : '';
  return <Navigate to={`${prefix}/tags/${tagName ?? ''}`} replace />;
}

/**
 * Locale-preserving redirect for the personal-layer route folds. A raw
 * `<Navigate to="/me/trips">` drops the `/:locale?` prefix, so `/ar/trips`
 * would bounce to the default-locale (LTR/English) hub — an i18n regression.
 * This re-prefixes the current locale (mirroring LocalizedLink) and carries
 * the source query string through, unless `to` already specifies one.
 */
function LocalizedRedirect({ to }: { to: string }) {
  const { locale } = useParams<{ locale?: string }>();
  const location = useLocation();
  const prefix =
    locale && isSupportedLocale(locale) && locale !== DEFAULT_LOCALE ? `/${locale}` : '';
  // Carry the fragment too: /rights#marriage is how the glossary and inbound
  // links address a single right, and dropping it lands the reader at the top.
  return <Navigate to={localizedRedirectTarget(to, prefix, location)} replace />;
}

/** Locale-preserving redirect for a dynamic legacy route segment. */
function LocalizedParamRedirect({
  toBase,
  param,
  suffix = '',
}: {
  toBase: string;
  param: string;
  suffix?: string;
}) {
  const params = useParams<Record<string, string | undefined>>();
  const location = useLocation();
  const locale = params.locale;
  const prefix =
    locale && isSupportedLocale(locale) && locale !== DEFAULT_LOCALE ? `/${locale}` : '';
  const value = params[param] ?? '';
  return (
    <Navigate
      to={`${prefix}${toBase}/${encodeURIComponent(value)}${suffix}${location.search}`}
      replace
    />
  );
}

/**
 * Locale-preserving slug alias: legacy/misspelled URL schemes still indexed by
 * crawlers (/personality/x, /geography/x) redirect to the canonical detail
 * route instead of 404ing.
 */
function SlugAliasRedirect({ toBase }: { toBase: string }) {
  const { locale, slug } = useParams<{ locale?: string; slug?: string }>();
  const prefix =
    locale && isSupportedLocale(locale) && locale !== DEFAULT_LOCALE ? `/${locale}` : '';
  return <Navigate to={`${prefix}/${toBase}/${slug ?? ''}`} replace />;
}

/** /profession/:slug (legacy) → personalities directory filtered by profession. */
function ProfessionRedirect() {
  const { locale, slug } = useParams<{ locale?: string; slug?: string }>();
  const prefix =
    locale && isSupportedLocale(locale) && locale !== DEFAULT_LOCALE ? `/${locale}` : '';
  return (
    <Navigate to={`${prefix}/personalities?profession=${encodeURIComponent(slug ?? '')}`} replace />
  );
}

/** Routes table + per-route ErrorBoundary/Suspense/RouteFade and a11y main element */
export const AppRoutes = () => {
  const location = useLocation();

  // Auto-fire `view` events into the search-proxy bias vector on route change.
  useSearchTelemetry();

  // Move focus to main content on route change (a11y: WCAG 2.4.3)
  const mainRef = React.useRef<HTMLElement>(null);
  const lastPathRef = React.useRef<string | null>(null);
  const [routeAnnouncement, setRouteAnnouncement] = React.useState('');
  const { t } = useTranslation();

  // Gate on the pathname ACTUALLY changing, not on "this isn't the first
  // effect run". `t` is a dependency (the announcement is translated) and
  // react-i18next hands back a fresh `t` identity once i18next emits
  // `initialized`/`loaded` — which happens shortly AFTER first paint. The old
  // one-shot `isFirstRender` flag was already spent by then, so that second
  // run focused <main> on the very first page load. Focusing a `tabIndex={-1}`
  // <main> with `preventScroll: false` scrolls it into view, which jumped the
  // document ~127px with no user input, latched useCompactHeader (>40px, and
  // it never un-latches without a later scroll below 4px) and collapsed the
  // header to its one-line state — deleting the entire desktop Intent Router
  // row, so /venues and /people were unreachable from desktop chrome on every
  // fresh load. It also announced "Navigated to …" to screen readers before
  // any navigation had happened.
  React.useEffect(() => {
    const previousPath = lastPathRef.current;
    lastPathRef.current = location.pathname;
    // null = first run (seed only). Equal = a `t` identity change or a
    // StrictMode double-invoke, neither of which is a navigation.
    if (previousPath === null || previousPath === location.pathname) return;
    requestAnimationFrame(() => {
      // `preventScroll: true` since ScrollManager exists. Focusing a
      // `tabIndex={-1}` <main> otherwise scrolls it into view, which made
      // focus a second, uncoordinated scroll actuator: it would undo a
      // Back-restore (main spans the page, so "into view" means its top) and
      // it is what produced the 127px first-load jump described above. One
      // owner of the scroll offset, and it is not this effect.
      mainRef.current?.focus({ preventScroll: true });
      // Announce route change to screen readers
      const title = document.title || location.pathname.replace(/\//g, ' ').trim() || 'Home';
      setRouteAnnouncement(t('a11y.navigatedTo', 'Navigated to {{title}}', { title }));
    });
  }, [location.pathname, t]);

  // Route declarations are static. Translation/announcement updates must not
  // rebuild the table and recompile every route matcher. Context consumers
  // inside the selected route still update normally.
  const routeTable = React.useMemo(
    () => (
      <Routes>
        {/* Auth routes — no locale prefix */}
        <Route path="/auth" element={<Auth />} />
        <Route path="/auth/callback" element={<AuthCallback />} />
        {/* Under /auth/ deliberately: that prefix already carries the
            no-locale-prefix rule, the compact footer, and the noindex
            in functions/_lib/routeMeta.ts. */}
        <Route path="/auth/reset-password" element={<ResetPassword />} />
        {/* Unprefixed aliases. These existed ONLY under /:locale?, so a
            bare /signin parsed as locale "signin" and 404'd — which is
            where PlanTripFromHereButton had been sending people. */}
        <Route path="/signin" element={<AuthAliasRedirect />} />
        <Route path="/login" element={<AuthAliasRedirect />} />
        <Route path="/claim-username" element={<ClaimUsername />} />
        <Route path="/share/redirect-report/:reportId" element={<SharedRedirectReport />} />
        <Route path="/share/media-folder" element={<SharedMediaFolder />} />
        <Route path="/links-workspace" element={<RedirectMemberWorkspace />} />
        <Route path="/extension" element={<ExtensionInstall />} />
        {import.meta.env.DEV && <Route path="/pattern-library" element={<PatternLibrary />} />}
        <Route path="/onboarding/welcome" element={<OnboardingWelcome />} />
        <Route path="/onboarding/search" element={<SearchPersonalization />} />
        <Route path="/onboarding/venues" element={<VenuePersonalization />} />
        <Route path="/brand" element={<BrandGuidelines />} />
        {/* ── Unified Admin Console ── */}
        {/* All /admin/* routes wrapped in AdminShell layout with sidebar */}
        <Route
          path="/admin"
          element={
            <>
              <ReviewLandingPrefetch warmRoute={warmReviewLanding} />
              <AdminRouteGuard>
                <AdminShell />
              </AdminRouteGuard>
            </>
          }
        >
          {/* Dashboard section */}
          <Route index element={<AdminDashboard />} />
          <Route path="ownership" element={<CrmLegacyRedirect section="claims" />} />
          <Route path="analytics" element={<AdminAnalytics />} />
          <Route path="affiliate" element={<CrmLegacyRedirect section="affiliate" />} />
          <Route path="marketing" element={<AdminMarketing />} />
          {/* Vendors and brands were absorbed by the Business console. */}
          <Route
            path="vendors"
            element={<Navigate to="/admin/content/organizations?tab=merchants" replace />}
          />
          <Route
            path="brands"
            element={<Navigate to="/admin/content/organizations?tab=brands" replace />}
          />
          <Route path="business" element={<AdminBusiness />} />
          <Route path="business/:id" element={<AdminBusiness />} />
          <Route path="verein" element={<AdminVerein />} />
          <Route path="maps" element={<Navigate to="/admin" replace />} />
          <Route path="security" element={<SecurityMonitoringDashboard />} />
          <Route path="cloudflare" element={<CloudflareDashboard />} />

          {/* Content section -- unified list + per-type views */}
          <Route path="content" element={<ContentListPanel />} />
          <Route path="content-map" element={<ContentTypeMap />} />
          <Route path="content/organizations" element={<OrganisationsWorkspace />} />
          {/* Personalities gets a Personencheck dashboard header above the
            generic list; static path wins over content/:type. */}
          <Route path="knowledge-editorial" element={<AdminKnowledgeEditorial />} />
          <Route path="content/personalities" element={<PersonalitiesAdmin />} />
          {/* Milestones reuse the generic list but add an "AI suggestions"
            action above it; static path wins over content/:type. */}
          <Route path="content/milestones" element={<MilestonesAdmin />} />
          <Route path="content/unified_tags" element={<AdminTags />} />
          <Route path="taxonomies" element={<AdminTaxonomies />} />
          <Route path="content/redirects" element={<AdminRedirects />} />
          <Route
            path="content/redirects/manual"
            element={<ContentListPanel contentTypeId="redirects" />}
          />
          <Route path="content/:type" element={<ContentTypeRoute />} />
          {/* /admin/pages duplicated /admin/content/cms_pages (what nav points at);
            kept as a redirect for old bookmarks. */}
          <Route path="pages" element={<Navigate to="/admin/content/cms_pages" replace />} />
          <Route path="media" element={<MediaLibrary />} />
          <Route path="media/:id" element={<MediaDetailPage />} />

          {/* Legacy import URLs retain bookmarks while Sources owns the tools. */}
          <Route
            path="imports/email-ingestions"
            element={<Navigate to="/admin/automation/pipelines?tab=sources&sub=email" replace />}
          />
          <Route
            path="imports/data"
            element={<Navigate to="/admin/automation/pipelines?tab=sources&sub=imports" replace />}
          />
          <Route path="imports/*" element={<Navigate to="/admin/automation/pipelines" replace />} />
          <Route path="imports" element={<Navigate to="/admin/automation/pipelines" replace />} />
          <Route path="workflows" element={<Navigate to="/admin/automation/pipelines" replace />} />
          {/* Folded into the Automation area; query strings survive the redirect. */}
          <Route
            path="pipelines"
            element={<RedirectWithSearch to="/admin/automation/pipelines" />}
          />
          <Route
            path="data-sources"
            element={<RedirectWithSearch to="/admin/automation/sources" />}
          />
          <Route
            path="ingestion-rules"
            element={<Navigate to="/admin/automation/pipelines?tab=sources&sub=imports" replace />}
          />
          <Route
            path="pipelines/dashboard"
            element={<Navigate to="/admin/automation/pipelines" replace />}
          />
          <Route
            path="scraping"
            element={<Navigate to="/admin/automation/pipelines?tab=sources&sub=sources" replace />}
          />

          {/* Review & Workflow section -- unified dashboard */}
          <Route path="review" element={<ReviewRedirect />} />
          <Route path="governance" element={<AdminGovernance />} />
          <Route path="diagnostics" element={<AdminDiagnostics />} />
          <Route path="editorial-tools" element={<AdminPlacesEditorial />} />
          <Route path="inbox" element={<GovernanceRedirect mode="triage" />} />
          <Route path="automation" element={<AdminAutomation section="overview" />} />
          <Route path="automation/list" element={<AdminAutomation section="list" />} />
          <Route path="automation/sources" element={<AdminAutomation section="sources" />} />
          <Route path="automation/pipelines" element={<AdminAutomation section="pipelines" />} />
          <Route path="process-map" element={<RedirectWithSearch to="/admin/automation" />} />
          <Route path="feedback" element={<AdminFeedback />} />
          <Route
            path="moderation"
            element={<Navigate to="/admin/inbox?tab=moderation" replace />}
          />
          <Route path="audit" element={<AuditLog />} />
          <Route path="search-intelligence" element={<AdminSearchIntelligence />} />
          <Route path="design" element={<AdminDesignSystem />} />
          <Route path="handbook" element={<AdminHandbook />} />
          <Route path="styleguide" element={<AdminStyleguide />} />
          <Route path="links" element={<Navigate to="/admin/automation" replace />} />
          <Route
            path="affiliates"
            element={<Navigate to="/admin/affiliate?tab=partners" replace />}
          />
          <Route
            path="submissions"
            element={<Navigate to="/admin/inbox?tab=submissions" replace />}
          />

          {/* Content type admin pages */}
          {/* Standalone quality pages folded into the hub (P5) — review lives in the inbox. */}
          <Route path="content/venue-quality" element={<Navigate to="/admin/quality" replace />} />
          <Route path="quality" element={<GovernanceRedirect mode="engines" />} />
          <Route path="trash" element={<AdminTrash />} />
          <Route path="graph" element={<ContentGraph />} />
          <Route
            path="content/liveness"
            element={<Navigate to="/admin?queue=liveness" replace />}
          />
          <Route
            path="content/event-quality"
            element={<Navigate to="/admin?queue=event-quality" replace />}
          />
          <Route path="content/city-quality" element={<Navigate to="/admin/quality" replace />} />
          <Route
            path="content/personality-quality"
            element={<Navigate to="/admin/quality" replace />}
          />
          <Route path="content/personalities/:id/datasheet" element={<PersonalityDataSheet />} />
          {/* Legacy — milestone curation moved to the generic CMS. Keep one release. */}
          <Route
            path="personalities/milestones"
            element={<Navigate to="/admin/content/milestones" replace />}
          />
          <Route path="postfach" element={<AdminMailbox />} />
          <Route
            path="content/marketplace-quality"
            element={<Navigate to="/admin/quality" replace />}
          />
          <Route
            path="content/village-quality"
            element={<Navigate to="/admin/quality" replace />}
          />
          <Route
            path="content/community_groups/requests"
            element={<Navigate to="/admin?queue=group-requests" replace />}
          />
          <Route
            path="content/group-requests"
            element={<Navigate to="/admin/content/community_groups/requests" replace />}
          />
          {/* Hotel CRUD now lives in the Business console's Hotels tab. */}
          <Route
            path="hotels"
            element={<Navigate to="/admin/content/organizations?tab=hotels" replace />}
          />
          <Route
            path="villages"
            element={<Navigate to="/admin/content/queer_villages" replace />}
          />
          <Route path="cultural-graph" element={<CulturalGraphAdmin />} />
          <Route path="geography" element={<AdminGeography />} />

          {/* System section */}
          <Route path="users" element={<AdminUsers />} />
          <Route path="trust" element={<AdminTrust />} />
          <Route path="redirects" element={<Navigate to="/admin/content/redirects" replace />} />
          <Route path="email" element={<CrmLegacyRedirect section="marketing" />} />
          <Route
            path="email-templates"
            element={
              <RedirectWithSearch
                to="/admin/postfach"
                query={{ view: 'crm', section: 'marketing', tab: 'templates' }}
              />
            }
          />

          {/* Settings -- taxonomy management pages */}
          <Route path="settings" element={<Navigate to="/admin/content/unified_tags" replace />} />
          <Route
            path="settings/venue-services"
            element={<Navigate to="/admin/content/venue_services" replace />}
          />
          <Route
            path="settings/event-types"
            element={<Navigate to="/admin/content/event_types" replace />}
          />
          <Route
            path="settings/event-amenities"
            element={<Navigate to="/admin/content/event_amenities" replace />}
          />
          <Route
            path="settings/event-services"
            element={<Navigate to="/admin/content/event_services" replace />}
          />
          <Route
            path="settings/accessibility"
            element={<Navigate to="/admin/content/accessibility_attributes" replace />}
          />
          <Route
            path="settings/target-groups"
            element={<Navigate to="/admin/content/target_groups" replace />}
          />
          <Route
            path="settings/professions"
            element={<Navigate to="/admin/content/professions" replace />}
          />

          {/* Legacy routes -- redirect to new paths */}
          <Route path="venues" element={<Navigate to="/admin/content/organizations" replace />} />
          <Route path="duplicates" element={<GovernanceRedirect mode="merge" />} />
          <Route path="events" element={<Navigate to="/admin/content/events" replace />} />
          <Route path="tags" element={<Navigate to="/admin/content/unified_tags" replace />} />
          <Route path="cities" element={<Navigate to="/admin/quality" replace />} />
          <Route path="countries" element={<Navigate to="/admin/content/countries" replace />} />
          <Route
            path="personalities"
            element={<Navigate to="/admin/content/personalities" replace />}
          />
          <Route path="quests" element={<Navigate to="/admin/content/guides" replace />} />
          <Route path="places-editorial" element={<GovernanceRedirect mode="editorial" />} />
          <Route
            path="marketplace"
            element={<Navigate to="/admin/content/marketplace_listings" replace />}
          />
          <Route
            path="marketplace/guides"
            element={<Navigate to="/admin/content/guides" replace />}
          />
          <Route path="venue-guides" element={<Navigate to="/admin/content/guides" replace />} />
          <Route
            path="groups"
            element={<Navigate to="/admin/content/community_groups" replace />}
          />
          <Route path="news-authors" element={<AdminNewsAuthors />} />
          <Route path="news-authors/articles" element={<AdminNewsAuthorArticles />} />
          <Route path="news-sources" element={<AdminNewsSources />} />
          <Route path="cms" element={<Navigate to="/admin/content" replace />} />
          <Route
            path="import-hub"
            element={<Navigate to="/admin/automation/pipelines" replace />}
          />
          <Route path="festivals" element={<Navigate to="/admin/events" replace />} />
          <Route
            path="venue-services"
            element={<Navigate to="/admin/settings/venue-services" replace />}
          />
          <Route
            path="event-types"
            element={<Navigate to="/admin/settings/event-types" replace />}
          />
          <Route
            path="event-amenities"
            element={<Navigate to="/admin/settings/event-amenities" replace />}
          />
          <Route
            path="event-services"
            element={<Navigate to="/admin/settings/event-services" replace />}
          />
          <Route
            path="accessibility-attributes"
            element={<Navigate to="/admin/settings/accessibility" replace />}
          />
          <Route
            path="target-groups"
            element={<Navigate to="/admin/settings/target-groups" replace />}
          />

          {/* Unknown /admin/* — React Router ranks "*" lowest, so this can
            never shadow content/:type. Without it the shell renders an
            empty content area, which reads as a broken page. */}
          <Route path="*" element={<AdminNotFound />} />
        </Route>

        {/* ── Locale-aware public routes ── */}
        {/* /:locale? makes the locale segment optional — /venues and /de/venues both work */}
        <Route path="/:locale?" element={<LocaleRouter />}>
          <Route index element={<Index />} />
          {/* Declared FIRST among the locale parent's children on purpose.
          React Router expands the optional `:locale?`, so /p/about
          scores `/:locale/about` (locale="p" → About) and `/p/:slug`
          (slug="about" → CMSPage) identically (17). The tie breaks
          toward the earlier-declared sibling, so every CMS slug that
          also names a top-level route (about, contact, help, blog,
          press, …) rendered NotFound via LocaleRouter's unknown-locale
          branch. Unlike the `submit/<slug>` fix below, CMS slugs are DB
          rows and can't be enumerated into static paths, so ordering is
          the lever: from here `p/:slug` wins every /p/* tie, and its
          static first segment means it can steal nothing else.
          Guarded by src/__tests__/cmsPageRouting.test.tsx. */}
          <Route path="p/:slug" element={<CMSPage />} />
          {/* Win optional-locale ties such as /tags/support versus /:locale/support.
              Dedicated /tags/health and other static hubs still rank higher. */}
          <Route path="tags/:tagName" element={<TagDetail />} />
          <Route path="venues" element={<Venues />} />
          {/* Section-name slugs collide with /venues/:slug — redirect to top-level pages */}
          <Route path="venues/hotels" element={<Navigate to="/hotels" replace />} />
          <Route path="venues/events" element={<Navigate to="/events" replace />} />
          <Route path="venues/news" element={<Navigate to="/news" replace />} />
          <Route path="venues/marketplace" element={<Navigate to="/marketplace" replace />} />
          <Route path="venues/travel" element={<Navigate to="/travel" replace />} />
          <Route path="venues/groups" element={<Navigate to="/meet/groups" replace />} />
          <Route path="venues/resources" element={<Navigate to="/tags" replace />} />
          {/* Legacy routes — canonical lives under /me/*. Keep one release. */}
          <Route path="venues/leaderboard" element={<Navigate to="/me/progress" replace />} />
          <Route path="venues/passport" element={<Navigate to="/me/progress" replace />} />
          <Route path="guides" element={<Guides />} />
          <Route
            path="kinks"
            element={<LocalizedRedirect to="/tags/sex-relationships#kinks-features" />}
          />
          <Route path="guides/:slug" element={<GuideDetail />} />
          <Route path="venues/guides" element={<LocalizedRedirect to="/guides?entity=venue" />} />
          <Route path="venues/guides/:slug" element={<SlugAliasRedirect toBase="guides" />} />
          <Route path="venues/:slug" element={<EntityDetail source="venue" />} />
          <Route path="organizations" element={<Organizations />} />
          <Route path="organizations/:slug" element={<EntityDetail source="organization" />} />
          {/* Spots: one directory and one URL for places and organisations. */}
          <Route path="spots" element={<Spots />} />
          <Route path="spots/:slug" element={<SpotDetail />} />
          <Route path="history" element={<HistoryTimeline />} />
          <Route path="history/:slug" element={<EntityDetail source="milestone" />} />
          <Route path="milestones" element={<Navigate to="/history" replace />} />
          <Route path="events" element={<Events />} />
          <Route path="events/guides" element={<LocalizedRedirect to="/guides?entity=event" />} />
          <Route path="events/guides/:slug" element={<SlugAliasRedirect toBase="guides" />} />
          <Route path="events/cruises" element={<Cruises />} />
          <Route path="events/tours" element={<Tours />} />
          <Route path="events/tours/:id" element={<TourDetail />} />
          <Route path="events/retreats" element={<Retreats />} />
          <Route path="events/retreats/:id" element={<TourDetail />} />
          <Route path="travel/tours" element={<LocalizedRedirect to="/events/tours" />} />
          <Route path="events/:slug" element={<EventDetail />} />
          <Route path="days" element={<Observances />} />
          <Route path="culture" element={<CultureSymbols />} />
          <Route path="culture/visual" element={<VisualCulture />} />
          <Route path="culture/:slug" element={<CulturalNodeDetail />} />
          <Route path="days/:slug" element={<ObservanceDetail />} />
          <Route path="pride" element={<PridePage />} />
          <Route path="pride/:year" element={<PridePage />} />
          <Route path="marketplace" element={<Marketplace />} />
          <Route path="marketplace/share" element={<MarketplaceShare />} />
          <Route path="marketplace/missions" element={<Navigate to="/me/progress" replace />} />
          <Route path="marketplace/categories" element={<MarketplaceCategories />} />
          <Route path="marketplace/category/:slug" element={<MarketplaceCategory />} />
          <Route path="marketplace/collection/:slug" element={<MarketplaceCollection />} />
          <Route
            path="marketplace/guides"
            element={<LocalizedRedirect to="/guides?entity=marketplace" />}
          />
          <Route path="marketplace/guides/:slug" element={<SlugAliasRedirect toBase="guides" />} />
          <Route path="marketplace/merchants/:domain" element={<MarketplaceMerchant />} />
          {/* The index MUST stay above `marketplace/:slug` — the
              catch-all would otherwise swallow `/marketplace/brands`
              and render "item not found", which is what it did for as
              long as this route was missing. */}
          <Route path="marketplace/brands" element={<MarketplaceBrands />} />
          <Route path="marketplace/brands/:slug" element={<MarketplaceBrand />} />
          <Route path="marketplace/:slug" element={<MarketplaceItemDetail />} />
          <Route path="wishlists" element={<Wishlists />} />
          <Route path="wishlists/:slug" element={<Wishlist />} />
          <Route path="hotels" element={<Hotels />} />
          <Route path="hotels/:slug" element={<HotelDetail />} />
          <Route path="villages" element={<LocalizedRedirect to="/travel" />} />
          <Route path="villages/:slug" element={<QueerVillageDetail />} />
          <Route path="place/:slug" element={<PlaceDetail />} />
          <Route path="festivals" element={<Festivals />} />
          <Route path="festivals/:slug" element={<FestivalDetail />} />
          {/* Intent Router. Top-level nav names the JOB, not the table.
            Slug rules, both load-bearing and asserted by
            src/config/__tests__/navigation.test.ts and
            src/__tests__/intentNavRouting.test.tsx:
              1. Never a 2-letter first segment — stripLocale() in
                 src/lib/locale.ts strips ANY [a-z]{2} leading segment,
                 so `/go` would be silently rewritten to `/` by the
                 header, the bottom nav, RouteFade and getSubmitCta.
              2. Any future child must be a STATIC two-segment path
                 (`rights/compare`), never `:tab?` — otherwise `/X/Y`
                 ties with the `/:locale/Y` branch and LocaleRouter
                 renders NotFound for an unknown "locale". */}
          <Route path="going-out" element={<GoingOut />} />
          <Route path="styleguide" element={<Styleguide />} />
          {/* /rights folded into the Knowledge hub as
              /tags/rights-by-country (2026-11-01). NOT /tags/rights —
              that slug is a live glossary term. The old URLs stay as
              redirects so inbound links (and #topic fragments) work. */}
          <Route path="rights" element={<LocalizedRedirect to="/tags/rights-by-country" />} />
          <Route
            path="rights/sources"
            element={<LocalizedRedirect to="/tags/rights-by-country/sources" />}
          />
          <Route
            path="rights/trans"
            element={<LocalizedRedirect to="/tags/rights-by-country/trans" />}
          />
          <Route
            path="methodology"
            element={<LocalizedRedirect to="/tags/rights-by-country/methodology" />}
          />
          <Route
            path="equality-score"
            element={<LocalizedRedirect to="/tags/rights-by-country/methodology" />}
          />
          {/* /support was the org-directory slice of /help wrapped in
            intent chrome: same hook, same `role: 'support'` filter, and its
            own crisis band was just a link to /help. Its two unique pieces
            (coverage note, "know the law") now live on /help. The URL stays
            so the Support track keeps its identity and inbound links work. */}
          <Route path="support" element={<LocalizedRedirect to="/help" />} />
          {/* /shop was /marketplace twice. Two of its three sections were
            duplicates — an occasions grid pointing at the same ?tags=occ-*
            filters the marketplace control bar exposes, and the very same
            <DepartmentBento /> instance — while /marketplace's unfiltered
            landing was already the editorial front door. /marketplace is the
            superset: it owns all ten deep routes, marketplace_slug_redirects,
            the `marketplace` search entity and the M-yellow bullet. Same shape
            as /support → /help above. The nav still says "Shop"; labels are
            decoupled from paths.

            public/_redirects 301s this at the edge, but that is a Cloudflare
            Pages feature and is inert in local dev, `vite preview` and the PR
            e2e run — and it is unprefixed-only, so this route is also the ONLY
            layer that carries /de/shop → /de/marketplace. `shop` stays declared
            before `shop/*` so the static sibling wins the /shop tie. */}
          <Route path="shop" element={<LocalizedRedirect to="/marketplace" />} />
          {/* /places retired: it duplicated /cities and the Travelling
            intent, kept client-side viewMode state instead of routes
            (no deep links, broken Back), and shipped dead filters. The
            edge rule `/places/* → /city/:splat` in public/_redirects is
            untouched and still handles legacy sub-paths. */}
          <Route path="places" element={<LocalizedRedirect to="/travel" />} />
          <Route path="travel" element={<Travel />} />
          {/* Booking and planning are steps of the trip finder on /travel now.
              /travel/book keeps its query: useLegacyTravelParams translates it. */}
          <Route path="travel/book" element={<LocalizedRedirect to="/travel" />} />
          <Route path="travel/plan" element={<LocalizedRedirect to="/travel?door=know" />} />
          {/* /trips list folded into the /hub office (Plans module). The
          /trips/:id workspace + discover/shared stay top-level. */}
          <Route path="trips" element={<LocalizedRedirect to="/hub/plans" />} />
          <Route path="trips/invitations" element={<TripInvitationsPage />} />
          <Route path="trips/inbox" element={<LocalizedRedirect to="/hub/plans" />} />
          <Route path="trips/discover" element={<Navigate to="/travel" replace />} />
          <Route path="trips/shared/:token" element={<SharedTripPage />} />
          <Route path="trips/:tripId/today" element={<TripSubrouteRedirect view="today" />} />
          <Route path="trips/:tripId/booklet" element={<TripSubrouteRedirect view="booklet" />} />
          <Route path="trips/:tripId" element={<TripWorkspace />} />
          {/* Legacy trip sub-tabs (e.g. /trips/:id/packing from old
            notification links) fold into the workspace. */}
          <Route path="trips/:tripId/*" element={<TripSubrouteRedirect view="plan" />} />
          <Route path="bookings" element={<LocalizedRedirect to="/hub/plans" />} />
          <Route path="map" element={<MapPage />} />
          <Route path="explore/connections" element={<ConnectionsExplorer />} />
          <Route path="flights" element={<Navigate to="/travel" replace />} />
          <Route path="cities" element={<Cities />} />
          {/* No countries hub of its own: /travel lists them. Was a hard 404. */}
          <Route path="countries" element={<LocalizedRedirect to="/travel" />} />
          {/* The compare tool lives under the SINGULAR segment because
          public/_redirects 301s every `/cities/:slug` to `/city/:slug`
          before React ever runs — a plural-namespaced page there is
          unreachable in production (it 301'd into /city/compare, which
          the edge then hard-404'd as a missing city row). The plural
          route below only exists for the localized paths
          (/de/cities/compare), which the _redirects rule never sees. */}
          <Route path="city/compare" element={<CitiesCompare />} />
          <Route path="cities/compare" element={<LocalizedRedirect to="/city/compare" />} />
          <Route path="city/:slug" element={<CityDetail />} />
          <Route path="country/:slug" element={<CountryDetail />} />
          {/* /users folded into the /community hub (Members tab). */}
          <Route path="users" element={<LocalizedRedirect to="/meet/members" />} />
          <Route path="personalities" element={<Personalities />} />
          <Route path="personalities/:slug" element={<PersonalityDetail />} />
          {/* /competitions is a HUB; each comparable type has its own
              page. The six sub-routes below are STATIC two-segment
              paths, never `competitions/:category` — a param in the
              second position ties with `/:locale/<X>` at rank 17 and
              resolves into LocaleRouter's unknown-locale → NotFound
              branch. Views within a page stay a `?view=` query param
              for the same reason. Slugs mirror
              src/lib/competitionCategories.ts and are asserted against
              it by competitionRoutes.test.ts. */}
          <Route path="competitions" element={<Competitions />} />
          <Route
            path="competitions/types/:categorySlug"
            element={<ManagedCompetitionCategoryPage />}
          />
          <Route
            path="competitions/drag-series"
            element={<CompetitionCategoryPage category="drag_series" />}
          />
          <Route
            path="competitions/drag-kings"
            element={<CompetitionCategoryPage category="drag_king" />}
          />
          <Route
            path="competitions/drag-pageants"
            element={<CompetitionCategoryPage category="drag_pageant" />}
          />
          <Route
            path="competitions/trans-pageants"
            element={<CompetitionCategoryPage category="trans_pageant" />}
          />
          <Route
            path="competitions/gay-titles"
            element={<CompetitionCategoryPage category="gay_title" />}
          />
          <Route
            path="competitions/leather-titles"
            element={<CompetitionCategoryPage category="leather_title" />}
          />
          {/* Legacy URL schemes still crawled — alias to canonical routes. */}
          <Route path="personality/:slug" element={<SlugAliasRedirect toBase="personalities" />} />
          <Route path="geography/:slug" element={<SlugAliasRedirect toBase="city" />} />
          <Route path="organizer/:slug" element={<SlugAliasRedirect toBase="organizations" />} />
          <Route path="tag/:slug" element={<SlugAliasRedirect toBase="tags" />} />
          <Route path="profession/:slug" element={<ProfessionRedirect />} />
          <Route path="shop/*" element={<LocalizedRedirect to="/marketplace" />} />
          <Route path="produkt/:slug" element={<LocalizedRedirect to="/marketplace" />} />
          <Route path="home" element={<LocalizedRedirect to="/" />} />
          {/* Bare <Navigate> here dropped location.search, discarding
              the ?redirect= these aliases exist to carry. */}
          <Route path="login" element={<AuthAliasRedirect />} />
          <Route path="signin" element={<AuthAliasRedirect />} />
          <Route path="dashboard" element={<LocalizedRedirect to="/hub" />} />
          <Route path="directory" element={<LocalizedRedirect to="/meet" />} />
          <Route path="users/:slug" element={<SlugAliasRedirect toBase="user" />} />
          <Route path="wiki/:slug" element={<SlugAliasRedirect toBase="tags" />} />
          <Route path="europe" element={<LocalizedRedirect to="/cities" />} />
          <Route path="africa" element={<LocalizedRedirect to="/cities" />} />
          <Route path="quests" element={<LocalizedRedirect to="/guides?format=quest" />} />
          <Route path="quests/:slug" element={<SlugAliasRedirect toBase="guides" />} />
          <Route path="tags" element={<KnowledgeIndex />} />
          <Route path="knowledge/places" element={<KnowledgePlaces />} />
          <Route path="knowledge/identity" element={<KnowledgeSection section="identity" />} />
          <Route
            path="knowledge/culture-community"
            element={<KnowledgeSection section="culture" />}
          />
          <Route path="knowledge/rights-society" element={<KnowledgeSection section="rights" />} />
          <Route path="knowledge/safety-support" element={<KnowledgeSection section="safety" />} />
          {/* Same component: the category comes from the PATH. Three
              spellings of that filter used to coexist (?cat=, ?category=
              and this route); the query forms are now legacy inputs
              that resolve to a redirect. */}
          <Route path="tags/c/:categorySlug" element={<TagsIndex />} />
          {/* Static segment, declared before the :tagName catch-all.
              React Router ranks static over dynamic regardless of
              order, but relying on that silently would break the
              day someone creates a tag slugged "interactions" —
              none exists today and this route is what reserves it. */}
          {/* Static, so it beats tags/:tagName below. */}
          <Route path="tags/rights-by-country" element={<RightsIntent />} />
          <Route path="tags/rights-by-country/sources" element={<RightsSources />} />
          <Route path="tags/rights-by-country/methodology" element={<RightsMethodology />} />
          <Route path="tags/rights-by-country/trans" element={<TransRights />} />
          <Route path="tags/travel" element={<LocalizedRedirect to="/travel" />} />
          <Route path="tags/interactions" element={<SubstanceInteractionsPage />} />
          <Route path="tags/sti-guide" element={<StiGuidePage />} />
          <Route path="tags/health" element={<HealthPage />} />
          <Route path="tags/sex-relationships" element={<SexRelationshipsPage />} />
          {/* The topic hubs are gone — 8 curated tag clusters that
              duplicated what the taxonomy already expresses. 301'd in
              public/_redirects; this SPA route is the fallback. */}
          <Route path="tags/topic/:slug" element={<Navigate to="/tags" replace />} />
          <Route path="professions/:professionName" element={<ProfessionDetail />} />
          {/* Legacy redirects → /tags */}
          <Route path="resources" element={<Navigate to="/tags" replace />} />
          <Route path="resources/topic/:slug" element={<Navigate to="/tags" replace />} />
          <Route path="resources/c/:categorySlug" element={<Navigate to="/tags" replace />} />
          <Route path="resources/:tagName" element={<ResourcesTagRedirect />} />
          <Route path="ressources" element={<Navigate to="/tags" replace />} />
          <Route path="ressources/:tagName" element={<Navigate to="/tags" replace />} />
          <Route path="donate" element={<Donate />} />
          <Route path="verein" element={<Verein />} />
          <Route path="about-hub" element={<CMSRoutePage slug="about-hub" />} />
          <Route path="claim-or-register" element={<ClaimOrRegister />} />
          <Route path="about" element={<About />} />
          <Route path="technical" element={<Technical />} />
          <Route path="app" element={<AppInstall />} />
          <Route path="contact" element={<Contact />} />
          <Route path="email-updates" element={<EmailUpdates />} />
          <Route path="vision" element={<CMSRoutePage slug="vision" />} />
          <Route path="values" element={<CMSRoutePage slug="values" />} />
          <Route path="press" element={<CMSRoutePage slug="press" />} />
          <Route path="blog" element={<CMSRoutePage slug="blog" />} />
          <Route path="sustainability" element={<CMSRoutePage slug="sustainability" />} />
          <Route path="legal" element={<CMSRoutePage slug="legal" />} />
          <Route path="terms" element={<CMSRoutePage slug="terms" />} />
          <Route path="privacy" element={<CMSRoutePage slug="privacy" />} />
          <Route path="cookies" element={<CMSRoutePage slug="cookies" />} />
          <Route path="dmca" element={<CMSRoutePage slug="dmca" />} />
          <Route path="code-licence" element={<CMSRoutePage slug="code-licence" />} />
          <Route path="data-licence" element={<CMSRoutePage slug="data-licence" />} />
          <Route path="trademarks" element={<CMSRoutePage slug="trademarks" />} />
          <Route path="code-of-conduct" element={<CMSRoutePage slug="code-of-conduct" />} />
          <Route path="security-policy" element={<CMSRoutePage slug="security-policy" />} />
          <Route path="governance" element={<CMSRoutePage slug="governance" />} />
          <Route path="contributing" element={<CMSRoutePage slug="contributing" />} />
          <Route path="news" element={<News />} />
          {/* Shows and episodes. An EPISODE keeps its /news/:slug
              page — 8,000+ of those URLs are already indexed, so a
              second episode space would only fight them for the
              canonical. */}
          <Route path="podcasts" element={<Podcasts />} />
          <Route path="podcasts/:slug" element={<PodcastShow />} />
          <Route path="news/all" element={<NewsArchive />} />
          <Route path="news/me" element={<Navigate to="/me/progress" replace />} />
          <Route path="news/story/:slug" element={<NewsStoryDetail />} />
          <Route path="news/:slug" element={<NewsDetail />} />
          <Route path="search" element={<SearchResults />} />
          {/* Legacy group URLs resolve into the unified People area. */}
          <Route path="groups" element={<LocalizedRedirect to="/meet/groups" />} />
          <Route
            path="groups/invite/:token"
            element={<LocalizedParamRedirect toBase="/meet/groups/invite" param="token" />}
          />
          <Route
            path="groups/:groupId"
            element={<LocalizedParamRedirect toBase="/meet/groups" param="groupId" />}
          />
          <Route path="my-groups" element={<LocalizedRedirect to="/meet/groups?tab=mine" />} />
          <Route path="accessibility" element={<CMSRoutePage slug="accessibility" />} />
          {/* /messages — the inbox on its own page (moved out of /hub
          2026-11-22). DB-stored open_target strings ('/messages?conversation=…')
          resolve here directly. The old addresses redirect with their query
          string intact. */}
          <Route path="messages" element={<Messages />} />
          <Route path="inbox" element={<LocalizedRedirect to="/messages" />} />
          <Route path="mailbox" element={<LocalizedRedirect to="/messages" />} />
          {/* /favorites folded into /hub (Saved module). */}
          <Route path="favorites" element={<LocalizedRedirect to="/hub/saved" />} />
          <Route path="feed" element={<LocalizedRedirect to="/hub/feed" />} />
          <Route path="posts/:postId" element={<PostDetail />} />
          {/* atproto OAuth redirect_uri — must match public/oauth/client-metadata.json. */}
          <Route path="oauth/callback" element={<BlueskyCallback />} />
          <Route path="friends" element={<LocalizedRedirect to="/hub/friends" />} />
          <Route path="community" element={<LocalizedRedirect to="/hub/feed" />} />
          <Route path="community/feed" element={<LocalizedRedirect to="/hub/feed" />} />
          <Route path="community/members" element={<LocalizedRedirect to="/meet/members" />} />
          <Route path="community/friends" element={<LocalizedRedirect to="/hub/friends" />} />
          <Route path="community/groups" element={<LocalizedRedirect to="/meet/groups" />} />
          {/* /hub — one home for community, connection, and the personal
          workspace. Static routes prevent the optional /:locale? parent
          from capturing "hub" as an unknown locale. */}
          <Route path="hub" element={<HubPage module="overview" />} />
          <Route path="hub/feed" element={<HubPage module="feed" />} />
          <Route path="hub/friends" element={<Community tab="friends" />} />
          {/* Public discovery moved out of the Hub to /meet (2026-11-22,
          docs/plans/2026-11-22-hub-meet-ia-design.md). */}
          <Route path="hub/people" element={<LocalizedRedirect to="/meet" />} />
          <Route path="hub/members" element={<LocalizedRedirect to="/meet/members" />} />
          <Route path="hub/groups" element={<LocalizedRedirect to="/meet/groups" />} />
          <Route
            path="hub/groups/invite/:token"
            element={<LocalizedParamRedirect toBase="/meet/groups/invite" param="token" />}
          />
          <Route
            path="hub/groups/:groupId"
            element={<LocalizedParamRedirect toBase="/meet/groups" param="groupId" />}
          />
          <Route path="hub/dating" element={<LocalizedRedirect to="/meet/dating" />} />
          <Route
            path="hub/dating/onboarding"
            element={<LocalizedRedirect to="/meet/dating/onboarding" />}
          />
          <Route
            path="hub/dating/:userId"
            element={<LocalizedParamRedirect toBase="/user" param="userId" suffix="/dating" />}
          />
          <Route path="hub/travel" element={<LocalizedRedirect to="/meet/travel" />} />
          <Route path="hub/nearby" element={<LocalizedRedirect to="/meet/nearby" />} />
          {/* /meet — public discovery: places and people you can find. Static
          routes so the optional /:locale? parent cannot capture "meet". */}
          <Route path="meet" element={<People />} />
          <Route path="meet/members" element={<Community tab="members" />} />
          <Route path="meet/groups" element={<Community tab="groups" />} />
          <Route path="meet/groups/invite/:token" element={<GroupInviteAccept />} />
          <Route path="claim/:token" element={<ClaimInvitation />} />
          <Route path="meet/groups/:groupId" element={<GroupDetail />} />
          <Route path="meet/dating" element={<Cruising />} />
          <Route path="meet/dating/onboarding" element={<IntimateOnboard />} />
          <Route
            path="meet/dating/:userId"
            element={<LocalizedParamRedirect toBase="/user" param="userId" suffix="/dating" />}
          />
          <Route path="meet/travel" element={<TravelMeet />} />
          <Route path="meet/nearby" element={<PeopleMode tab="nearby" />} />
          <Route path="hub/messages" element={<LocalizedRedirect to="/messages" />} />
          <Route path="hub/plans" element={<HubPage module="plans" />} />
          <Route path="hub/listings" element={<HubPage module="listings" />} />
          <Route path="hub/saved" element={<HubPage module="saved" />} />
          <Route path="hub/progress" element={<HubPage module="progress" />} />
          <Route path="hub/settings" element={<SettingsRedirect />} />
          {/* Retired module paths → their consolidated home. LocalizedRedirect
          preserves the query string (e.g. ?conversation=). */}
          <Route path="hub/calendar" element={<LocalizedRedirect to="/hub/plans" />} />
          <Route path="hub/trips" element={<LocalizedRedirect to="/hub/plans" />} />
          <Route path="hub/contacts" element={<LocalizedRedirect to="/messages" />} />
          <Route path="hub/news" element={<LocalizedRedirect to="/hub/saved" />} />
          {/* /me folded into /hub; identity tabs live on the unified
          public profile (/user/:id/:tab) via MeRedirect. */}
          <Route path="me" element={<LocalizedRedirect to="/hub" />} />
          <Route path="me/saved" element={<LocalizedRedirect to="/hub/saved" />} />
          <Route path="me/trips" element={<LocalizedRedirect to="/hub/plans" />} />
          {/* #1974's /me/calendar folds into the hub Plans module. */}
          <Route path="me/calendar" element={<LocalizedRedirect to="/hub/plans" />} />
          <Route path="me/travel" element={<MeRedirect tab="travel" />} />
          <Route path="me/groups" element={<LocalizedRedirect to="/messages" />} />
          <Route path="me/contributions" element={<MeRedirect tab="activity" />} />
          <Route path="me/progress" element={<LocalizedRedirect to="/hub/progress" />} />
          <Route path="me/passport" element={<LocalizedRedirect to="/hub/progress" />} />
          <Route path="me/missions" element={<LocalizedRedirect to="/hub/progress" />} />
          <Route path="me/leaderboard" element={<LocalizedRedirect to="/hub/progress" />} />
          <Route path="me/settings" element={<SettingsRedirect />} />
          <Route path="me/account" element={<LocalizedRedirect to="/settings/security" />} />
          <Route path="me/tiers" element={<LocalizedRedirect to="/hub/progress" />} />
          {/* Every preference lives on /settings; the section is a path segment. */}
          {/* Literal paths, not settings/:section — `/:locale?/privacy` would
          otherwise read /settings/privacy as locale "settings". */}
          <Route path="settings" element={<SettingsPage />} />
          <Route path="settings/profile" element={<SettingsPage section="profile" />} />
          <Route path="settings/identity" element={<SettingsPage section="identity" />} />
          <Route path="settings/body" element={<SettingsPage section="body" />} />
          <Route path="settings/dating" element={<SettingsPage section="dating" />} />
          <Route path="settings/intimate" element={<LocalizedRedirect to="/settings/dating" />} />
          <Route path="settings/privacy" element={<SettingsPage section="privacy" />} />
          <Route path="settings/security" element={<SettingsPage section="security" />} />
          <Route path="settings/notifications" element={<SettingsPage section="notifications" />} />
          <Route path="settings/travel" element={<SettingsPage section="travel" />} />
          <Route path="settings/display" element={<SettingsPage section="display" />} />
          <Route path="settings/verification" element={<LocalizedRedirect to="/settings/data" />} />
          <Route path="settings/data" element={<SettingsPage section="data" />} />
          <Route path="settings/membership" element={<LocalizedRedirect to="/settings/data" />} />
          <Route path="settings/:section" element={<SettingsPage />} />
          <Route path="profile/settings" element={<SettingsRedirect />} />
          {/* Legacy People routes preserve inbound links while Hub remains
          the single canonical shell. */}
          <Route path="people" element={<LocalizedRedirect to="/meet" />} />
          <Route path="dating" element={<LocalizedRedirect to="/meet/dating" />} />
          <Route path="people/feed" element={<LocalizedRedirect to="/hub/feed" />} />
          <Route path="people/members" element={<LocalizedRedirect to="/meet/members" />} />
          <Route path="people/friends" element={<LocalizedRedirect to="/hub/friends" />} />
          <Route path="people/groups" element={<LocalizedRedirect to="/meet/groups" />} />
          <Route
            path="people/groups/invite/:token"
            element={<LocalizedParamRedirect toBase="/meet/groups/invite" param="token" />}
          />
          <Route
            path="people/groups/:groupId"
            element={<LocalizedParamRedirect toBase="/meet/groups" param="groupId" />}
          />
          <Route path="people/dating" element={<LocalizedRedirect to="/meet/dating" />} />
          <Route
            path="people/dating/onboarding"
            element={<LocalizedRedirect to="/meet/dating/onboarding" />}
          />
          <Route
            path="people/dating/:userId"
            element={<LocalizedParamRedirect toBase="/user" param="userId" suffix="/dating" />}
          />
          <Route path="people/travel" element={<LocalizedRedirect to="/meet/travel" />} />
          <Route path="people/nearby" element={<LocalizedRedirect to="/meet/nearby" />} />
          <Route path="intimate" element={<LocalizedRedirect to="/meet/dating" />} />
          <Route path="discover" element={<LocalizedRedirect to="/meet/dating" />} />
          <Route path="cruising" element={<LocalizedRedirect to="/meet/nearby?layers=spots" />} />
          <Route
            path="intimate/onboard"
            element={<LocalizedRedirect to="/meet/dating/onboarding" />}
          />
          <Route
            path="intimate/u/:userId"
            element={<LocalizedParamRedirect toBase="/user" param="userId" suffix="/dating" />}
          />
          {/* Kink checklist tool — static paths (see people/* locale note). */}
          <Route path="tools/checklist" element={<KinkChecklist />} />
          <Route path="tools/checklist/s/:code" element={<KinkShareView />} />
          {/* Workbook runner. Lives beside the checklist so it inherits
              the same posture: sign-in + intimate opt-in gated, absent
              from every sitemap, no search_documents row. Discovery is
              the TagWorkbooks band on /tags/:slug. */}
          <Route path="tools/workbook/:slug" element={<WorkbookRunner />} />
          {/* Hand-typed shortcut (404 reports) → the checklist tool. */}
          <Route path="kink" element={<LocalizedRedirect to="/tools/checklist" />} />
          <Route path="profile/tiers" element={<LocalizedRedirect to="/hub/progress" />} />
          <Route path="profile/footprint" element={<Navigate to="/me/travel" replace />} />
          <Route path="profile/footprint/:userId/public" element={<FootprintRedirect />} />
          <Route path="user/:userId/:tab?" element={<ProfilePage />} />
          <Route path="u/:username" element={<UsernameRedirect />} />
          <Route path="sitemap" element={<Sitemap />} />
          <Route path="feedback" element={<FeedbackBoard />} />
          <Route path="sos" element={<SosGuide />} />
          <Route path="sos/:alertId" element={<SosAlertPage />} />
          <Route path="help" element={<HelpHotlines />} />
          <Route path="help/:country" element={<HelpHotlines />} />
          {/* Legacy crisis URL. public/_redirects 301s it, but that is a
          Cloudflare Pages feature and is inert anywhere else (local
          dev, `vite preview`, the PR e2e run) — so the route exists
          too. A dead crisis link must not depend on the host layer. */}
          <Route path="help-hotlines" element={<LocalizedRedirect to="/help" />} />
          <Route path="submit" element={<ContributePage />} />
          {/* Explicit static route per submission type. The locale
          layout parent is `/:locale?`; React Router expands the
          optional segment, so /submit/news scores `/:locale/news`
          (locale="submit") identically to `/submit/:contentType` and
          the earlier sibling (news / feedback) wins the tie — making
          LocaleRouter treat "submit" as an unknown locale and render
          NotFound. A fully-static two-segment path outranks the locale
          branch deterministically, so every submit slug resolves to
          the form. Generated from the registry so future colliding
          slugs stay covered. The `:contentType` route below still
          handles unknown types ("Unknown submission type"). */}
          {[...SUBMISSION_ROUTE_TYPES, 'feedback', 'scan'].map((slug) => (
            <Route key={slug} path={`submit/${slug}`} element={<ContributePage type={slug} />} />
          ))}
          <Route path="submit/:contentType" element={<ContributePage />} />
          {/* `p/:slug` moved to the top of this list — see note there. */}
          <Route path="share-target" element={<ShareTarget />} />
          {/* Inner catch-all: paths like /de/unknown or /en/typo
          fall through to NotFound instead of rendering nothing
          inside the locale layout. */}
          <Route path="*" element={<HandleOrNotFound />} />
        </Route>

        <Route path="*" element={<HandleOrNotFound />} />
      </Routes>
    ),
    [],
  );

  return (
    <>
      {/* Screen reader route change announcements (a11y: WCAG 4.1.3) */}
      <div
        aria-live="polite"
        aria-atomic="true"
        role="status"
        className="absolute w-px h-px overflow-hidden whitespace-nowrap"
        style={{ clip: 'rect(0 0 0 0)', clipPath: 'inset(50%)' }}
      >
        {routeAnnouncement}
      </div>
      <main
        id="main-content"
        ref={mainRef}
        tabIndex={-1}
        // overflow-x-clip: a viewport-level guard against horizontal page scroll
        // at 320px (WCAG 1.4.10). `clip` (not hidden/auto) doesn't establish a
        // scroll container, so position:sticky inside pages and the -mx-4
        // edge-bleed scroll strips keep working; it only trims stray X overflow.
        className="flex-1 relative z-[1] outline-none overflow-x-clip"
      >
        {/* Content arrives quietly; Suspense owns actual loading feedback.
            The keyed error boundary resets for each destination. */}
        <RouteFade>
          <ErrorBoundary key={location.pathname} section="route">
            <Suspense
              fallback={
                <PageContainer data-route-loading>
                  <PageLoadingState
                    count={2}
                    label={t('common.loadingPage', 'Loading this station')}
                  />
                </PageContainer>
              }
            >
              {routeTable}
            </Suspense>
          </ErrorBoundary>
        </RouteFade>
      </main>
    </>
  );
};
