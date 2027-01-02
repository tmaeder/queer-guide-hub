/**
 * Executable route-to-reference contract for the subway design-system rollout.
 *
 * A route module must match exactly one family. This is intentionally separate
 * from navigation and SEO metadata: it answers a visual question — which of the
 * supplied design templates owns this page — and makes an unclassified page a
 * test failure instead of an invisible exception.
 */
export type PageDesignFamily =
  | 'home'
  | 'directory'
  | 'single'
  | 'place'
  | 'discovery'
  | 'travel'
  | 'community'
  | 'messaging'
  | 'marketplace'
  | 'account'
  | 'submission'
  | 'static'
  | 'safety'
  | 'print'
  | 'admin';

export interface PageDesignContract {
  reference: string;
  routeMotion: 'journey' | 'none';
  loading: 'track' | 'static';
}

export const PAGE_DESIGN_CONTRACTS: Record<PageDesignFamily, PageDesignContract> = {
  home: { reference: 'Front Page.dc.html', routeMotion: 'journey', loading: 'track' },
  directory: { reference: 'Entity Templates.dc.html', routeMotion: 'journey', loading: 'track' },
  single: {
    reference: 'Content Singles Spec.dc.html',
    routeMotion: 'journey',
    loading: 'track',
  },
  place: { reference: 'Place Templates.dc.html', routeMotion: 'journey', loading: 'track' },
  discovery: {
    reference: 'Discovery Templates.dc.html',
    routeMotion: 'journey',
    loading: 'track',
  },
  travel: { reference: 'Travel Templates.dc.html', routeMotion: 'journey', loading: 'track' },
  community: {
    reference: 'Community Templates.dc.html',
    routeMotion: 'journey',
    loading: 'track',
  },
  messaging: {
    reference: 'Messaging and Plans Templates.dc.html',
    routeMotion: 'journey',
    loading: 'track',
  },
  marketplace: {
    reference: 'Marketplace Templates.dc.html',
    routeMotion: 'journey',
    loading: 'track',
  },
  account: { reference: 'Account Templates.dc.html', routeMotion: 'journey', loading: 'track' },
  submission: {
    reference: 'Account Templates.dc.html',
    routeMotion: 'journey',
    loading: 'track',
  },
  static: { reference: 'Static Templates.dc.html', routeMotion: 'journey', loading: 'track' },
  safety: { reference: 'Static Templates.dc.html', routeMotion: 'none', loading: 'static' },
  print: { reference: 'Trip Booklet.dc.html', routeMotion: 'journey', loading: 'track' },
  admin: { reference: 'Admin Archetypes.dc.html', routeMotion: 'none', loading: 'track' },
};

const DIRECTORY_PAGES = new Set([
  'Cities',
  'Competitions',
  'Cruises',
  'Tours',
  'Retreats',
  'CultureSymbols',
  'Events',
  'Festivals',
  'Guides',
  'HistoryTimeline',
  'Hotels',
  'Marketplace',
  'News',
  'NewsArchive',
  'Observances',
  'Organizations',
  'Personalities',
  'Podcasts',
  // /spots is the combined Places + Organizations directory; both of its
  // halves already sit in this family.
  'Spots',
  // /stolpersteine: every Stolperstein landmark, grouped by country and city.
  'Stolpersteine',
  'TagsIndex',
  'KnowledgeIndex',
  'KnowledgePlaces',
  'UserDirectory',
  'Venues',
  'Wishlists',
]);

const SINGLE_PAGES = new Set([
  'CompetitionCategoryPage',
  // The DB-driven twin of the line above. `/competitions/types/:categorySlug`
  // renders a category managed in the CMS, where the six hardcoded
  // `/competitions/<name>` routes each pass a literal `category` prop. Same
  // family: the data source changed, not the layout.
  'ManagedCompetitionCategoryPage',
  'EntityDetail',
  // /spots/:slug renders EntityDetail for a venue or an organisation.
  'SpotDetail',
  'EventDetail',
  'TourDetail',
  'FestivalDetail',
  'GuideDetail',
  'HotelDetail',
  'MilestoneDetail',
  'NewsDetail',
  'NewsStoryDetail',
  'ObservanceDetail',
  'OrganizationDetail',
  'PersonalityDetail',
  'PodcastShow',
  'ProfessionDetail',
  // `/spots/:slug` renders EntityDetail as a venue or an organisation.
  'SpotDetail',
  'TagDetail',
  'VenueDetail',
]);

const PLACE_PAGES = new Set(['CityDetail', 'CountryDetail', 'PlaceDetail', 'QueerVillageDetail']);

const STATIC_PAGES = new Set([
  'ClaimOrRegister',
  'About',
  'AppInstall',
  'Brand',
  'CMSRoutePage',
  'Contact',
  'Donate',
  'ExtensionInstall',
  'Verein',
  'FeedbackBoard',
  'NotFound',
  'Page',
  'ShareTarget',
  'SharedRedirectReport',
  'SharedMediaFolder',
  'Sitemap',
  'Styleguide',
  'Technical',
]);

const SAFETY_PAGES = new Set([
  'HelpHotlines',
  'SosAlertPage',
  'SosGuide',
  'HealthPage',
  'KnowledgeSection',
  'SexRelationshipsPage',
  'SubstanceInteractionsPage',
  'StiGuidePage',
]);

function basename(modulePath: string): string {
  return modulePath.split('/').pop() ?? '';
}

export function pageDesignFamilyForModule(modulePath: string): PageDesignFamily | null {
  if (
    modulePath.startsWith('./pages/admin/') ||
    modulePath.startsWith('./components/admin/') ||
    modulePath.startsWith('./components/cms/')
  ) {
    return 'admin';
  }

  if (modulePath === './pages/Index') return 'home';
  if (modulePath === './pages/PatternLibrary') return 'static';
  if (modulePath.includes('/trips/TripBookletPage')) return 'print';
  if (modulePath.startsWith('./pages/trips/')) return 'travel';
  if (modulePath.startsWith('./pages/marketplace/')) return 'marketplace';
  if (modulePath.startsWith('./pages/profile/')) return 'account';
  if (modulePath.startsWith('./pages/onboarding/')) return 'account';
  if (modulePath.startsWith('./pages/intimate/') || modulePath.startsWith('./pages/tools/')) {
    return 'community';
  }
  if (
    modulePath.startsWith('./pages/people/') ||
    modulePath.startsWith('./pages/hub/') ||
    // Hub modules routed directly (e.g. /hub/listings) belong to the hub.
    modulePath.startsWith('./components/hub/') ||
    // /@handle profile links and /posts/:id permalinks.
    modulePath.startsWith('./pages/social/')
  ) {
    return 'community';
  }
  if (modulePath.startsWith('./pages/rights/')) {
    return basename(modulePath) === 'TransRights' ? 'safety' : 'static';
  }
  if (modulePath.startsWith('./pages/intent/')) return 'discovery';
  if (modulePath.startsWith('./pages/explore/')) return 'discovery';
  if (modulePath.startsWith('./pages/cities/')) return 'place';
  if (modulePath.startsWith('./pages/travel/')) return 'travel';

  const name = basename(modulePath);
  if (DIRECTORY_PAGES.has(name))
    return name.startsWith('Marketplace') ? 'marketplace' : 'directory';
  if (SINGLE_PAGES.has(name)) return 'single';
  if (PLACE_PAGES.has(name)) return 'place';
  if (STATIC_PAGES.has(name)) return 'static';
  if (SAFETY_PAGES.has(name)) return 'safety';

  if (name.startsWith('Marketplace') || name === 'Wishlist') return 'marketplace';
  if (
    [
      'Auth',
      'AuthCallback',
      'ClaimInvitation',
      'ClaimUsername',
      'EmailUpdates',
      'ResetPassword',
      'Settings',
      'RedirectMemberWorkspace',
    ].includes(name)
  ) {
    return 'account';
  }
  if (
    ['Community', 'Cruising', 'GroupDetail', 'GroupInviteAccept', 'Groups', 'Messages'].includes(
      name,
    )
  ) {
    return 'community';
  }
  if (['Map', 'Pride', 'Travel'].includes(name)) return 'travel';
  // `Cruising` is map-led but is NOT travel: it is the authenticated people +
  // spots discovery surface that /meet/dating, /intimate and /discover all
  // redirect into, so it takes the Discovery template alongside SearchPage
  // and ./pages/explore/ rather than the Travel one Map uses.
  if (['SearchPage', 'Cruising'].includes(name)) return 'discovery';
  if (['SubmitForm', 'ContributePage'].includes(name)) return 'submission';

  return null;
}
