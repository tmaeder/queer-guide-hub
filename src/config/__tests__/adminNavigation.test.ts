import { describe, it, expect } from 'vitest';
import {
  adminNavSections,
  getNavItemByRoute,
  getBreadcrumbsForRoute,
  getAllCountTables,
  resolveItemMinRole,
  getRouteMinRole,
  ADMIN_ROUTE_ROLE_OVERRIDES,
} from '../adminNavigation';
import { roleAtLeast } from '../adminRoles';
import { ADMIN_QUEUES } from '../adminQueues';
import { TAXONOMY_CATALOG } from '../taxonomyCatalog';
import { contentTypeRegistry } from '../contentTypes';

describe('adminNavSections shape', () => {
  it('has cockpit, content, marketing, data, system sections', () => {
    expect(adminNavSections.map((s) => s.id)).toEqual([
      'cockpit',
      'content',
      'marketing',
      'data',
      'system',
    ]);
  });

  it('gathers the marketing tools in Marketing without loosening their admin tier', () => {
    const marketing = adminNavSections.find((s) => s.id === 'marketing')!;
    expect(marketing.items.map((i) => i.route)).toEqual(['/admin/marketing']);
    for (const route of marketing.items.map((i) => i.route)) {
      expect(getRouteMinRole(route), route).toBe('admin');
    }
  });

  it('keeps one destination per workspace and preserves editor access to tags', () => {
    const items = adminNavSections.flatMap((section) => section.items);
    expect(items.filter((item) => item.label === 'Feedback').map((item) => item.route)).toEqual([
      '/admin/feedback?tab=triage',
    ]);
    expect(getNavItemByRoute('/admin/content/unified_tags')).toBeDefined();
    expect(getNavItemByRoute('/admin/content/festival_events')?.label).toBe('Festival editions');
    expect(getBreadcrumbsForRoute('/admin/marketing').map((c) => c.label)).toEqual([
      'Admin Console',
      'Marketing',
    ]);
    expect(getRouteMinRole('/admin/news-sources')).toBe('moderator');
    expect(getRouteMinRole('/admin/content/news_sources')).toBe('admin');
    expect(getNavItemByRoute('/admin/taxonomies')).toBeDefined();
  });

  it('retires settings navigation while preserving vocabulary role floors', () => {
    expect(getNavItemByRoute('/admin/settings')).toBeUndefined();
    expect(getRouteMinRole('/admin/content/unified_tags')).toBe('editor');
    expect(getRouteMinRole('/admin/settings')).toBe('moderator');
    expect(getRouteMinRole('/admin/governance')).toBe('moderator');
  });

  it('keeps knowledge review in the canonical CMS and protects legacy redirects', () => {
    expect(getNavItemByRoute('/admin/knowledge-editorial')).toBeUndefined();
    expect(getRouteMinRole('/admin/knowledge-editorial')).toBe('moderator');
  });

  it('places editorial is reached through Governance rather than a separate sidebar destination', () => {
    const items = adminNavSections.flatMap((section) => section.items);
    expect(items.filter((item) => item.route === '/admin')).toHaveLength(1);
    expect(items.some((item) => item.route === '/admin/places-editorial')).toBe(false);
  });

  it('reaches email, affiliate and claims through CRM and protects direct routes', () => {
    const items = adminNavSections.flatMap((section) => section.items);
    expect(items.filter((item) => item.route === '/admin/postfach')).toHaveLength(1);
    expect(
      items.some((item) =>
        ['/admin/email', '/admin/ownership', '/admin/affiliate'].includes(item.route),
      ),
    ).toBe(false);
    expect(getRouteMinRole('/admin/ownership')).toBe('admin');
    expect(getRouteMinRole('/admin/affiliate')).toBe('admin');
    expect(getNavItemByRoute('/admin/email-templates')).toBeUndefined();
    expect(getRouteMinRole('/admin/email')).toBe('admin');
    expect(getRouteMinRole('/admin/email-templates')).toBe('admin');
  });

  it('every item has unique id within its section', () => {
    for (const section of adminNavSections) {
      const ids = section.items.map((i) => i.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('every route is unique across the whole tree', () => {
    const routes = adminNavSections.flatMap((s) => s.items.map((i) => i.route));
    expect(new Set(routes).size).toBe(routes.length);
  });

  it('exposes each visible type directly in Content at its route permission floor', () => {
    const content = adminNavSections.find((section) => section.id === 'content')!;
    for (const config of Object.values(contentTypeRegistry)) {
      const route = `/admin/content/${config.id}`;
      const item = content.items.find((item) => item.route === route);
      if (
        [
          'countries',
          'cities',
          'queer_villages',
          'hotels',
          'marketplace_brands',
          'redirects',
          'feedback',
          'news_sources',
          'cultural_edges',
          'cultural_assignments',
        ].includes(config.id) ||
        (config.id !== 'unified_tags' && TAXONOMY_CATALOG.some((t) => t.id === config.id))
      ) {
        expect(item).toBeUndefined();
        continue;
      }
      expect(item, config.id).toBeDefined();
      expect(resolveItemMinRole(item!, content), config.id).toBe(getRouteMinRole(route));
    }
    expect(getNavItemByRoute('/admin/content-map')?.label).toBe('Content map');
    expect(getRouteMinRole('/admin/content/redirects')).toBe('admin');
    expect(getRouteMinRole('/admin/graph')).toBe('admin');
    expect(getNavItemByRoute('/admin/content-map')?.alsoMatches).toContain('/admin/graph');
    expect(getNavItemByRoute('/admin/taxonomies')?.alsoMatches).toContain(
      '/admin/content/unified_tags',
    );
    expect(getNavItemByRoute('/admin/content/unified_tags')?.editorOnly).toBe(true);
  });

  // getBreadcrumbsForRoute links a section crumb to section.items[0].route.
  // If that item outranks the section, everyone who can see the section gets a
  // breadcrumb that 403s.
  it('no section leads with an item stricter than the section itself', () => {
    for (const section of adminNavSections) {
      const first = section.items[0];
      const sectionRole = section.minRole ?? 'editor';
      expect(
        roleAtLeast(sectionRole, resolveItemMinRole(first, section)),
        `${section.id} leads with ${first.id}, which needs a higher role than the section`,
      ).toBe(true);
    }
  });

  it('every group renders more than one row', () => {
    for (const section of adminNavSections) {
      const counts = new Map<string, number>();
      for (const item of section.items) {
        if (item.group) counts.set(item.group, (counts.get(item.group) ?? 0) + 1);
      }
      for (const [group, n] of counts) {
        expect(n, `${section.id} › ${group} is a subheader over a single row`).toBeGreaterThan(1);
      }
    }
  });
});

describe('getNavItemByRoute', () => {
  it('folds sources, pipelines and the process map into one Automation item', () => {
    expect(getNavItemByRoute('/admin/automation')).toMatchObject({
      id: 'automation',
      label: 'Automation',
    });
    expect(getRouteMinRole('/admin/automation')).toBe('moderator');
    expect(getRouteMinRole('/admin/automation/sources')).toBe('admin');
    expect(getBreadcrumbsForRoute('/admin/automation/sources').map((crumb) => crumb.label)).toEqual(
      ['Admin Console', 'Data & automation', 'Automation'],
    );
  });
  it('finds an item by its exact route', () => {
    const item = getNavItemByRoute('/admin/content/organizations');
    expect(item?.id).toBe('organizations');
    expect(item?.countTable).toBe('organizations');
  });

  it('returns undefined for unknown route', () => {
    expect(getNavItemByRoute('/admin/nope')).toBeUndefined();
  });
});

describe('getBreadcrumbsForRoute', () => {
  it("starts with the 'Admin Console' crumb", () => {
    const crumbs = getBreadcrumbsForRoute('/admin');
    expect(crumbs[0]).toEqual({ label: 'Admin Console', route: '/admin' });
  });

  it('builds [Admin Console, Section, Item] for a deep route', () => {
    const crumbs = getBreadcrumbsForRoute('/admin/content/organizations');
    expect(crumbs.map((c) => c.label)).toEqual(['Admin Console', 'Content', 'Organisations']);
  });

  it("omits section crumb for cockpit's /admin overview", () => {
    const crumbs = getBreadcrumbsForRoute('/admin');
    // Cockpit's section crumb is suppressed; only Admin Console + Overview.
    expect(crumbs.map((c) => c.label)).toEqual(['Admin Console', 'Review queue']);
  });

  it('uses the most specific item for nested content pages', () => {
    expect(getBreadcrumbsForRoute('/admin/content/events/123').map((c) => c.label)).toEqual([
      'Admin Console',
      'Content',
      'Events',
    ]);
    expect(getBreadcrumbsForRoute('/admin/content/community_groups/requests').at(-1)?.label).toBe(
      'Groups',
    );
  });

  it('does not match a destination that only shares a text prefix', () => {
    expect(getBreadcrumbsForRoute('/admin/users-extra')).toEqual([
      { label: 'Admin Console', route: '/admin' },
    ]);
  });

  // The reachability property, swept over the whole tree rather than the two
  // hand-picked routes above. The public bar shipped two trails whose middle
  // crumbs carried no href (#3409) and a mobile ellipsis that hid three more
  // behind a non-interactive span (#3433); this is the admin analogue, and it
  // is a sweep because a defect of that shape arrives one route at a time.
  it('every crumb above the current page is a live link, on every route', () => {
    const routes = adminNavSections.flatMap((s) => s.items.map((i) => i.route));
    expect(routes.length).toBeGreaterThan(20);

    for (const route of routes) {
      const trail = getBreadcrumbsForRoute(route);
      for (const crumb of trail.slice(0, -1)) {
        expect(crumb.route, `${route}: crumb "${crumb.label}" has no destination`).toBeTruthy();
        // A crumb pointing at an unregistered path is a dead link that reads
        // exactly like a live one.
        expect(
          crumb.route === '/admin' || routes.includes(crumb.route!),
          `${route}: crumb "${crumb.label}" -> ${crumb.route} is not a nav route`,
        ).toBe(true);
      }
      // Positive control: the page you are ON must not be a link, so the
      // assertion above cannot pass by everything being linked.
      expect(trail.at(-1)!.route, `${route}: the current page must not link`).toBeUndefined();
    }
  });

  it('returns just the root crumb when nothing matches', () => {
    const crumbs = getBreadcrumbsForRoute('/totally/unrelated');
    expect(crumbs).toEqual([{ label: 'Admin Console', route: '/admin' }]);
  });
});

describe('getAllCountTables', () => {
  it('returns every item that has countTable configured', () => {
    const tables = getAllCountTables();
    expect(tables.length).toBeGreaterThan(5);
    for (const t of tables) {
      expect(typeof t.id).toBe('string');
      expect(typeof t.table).toBe('string');
    }
  });

  it('returns at least organisations and events', () => {
    const tables = getAllCountTables();
    const tableNames = tables.map((t) => t.table);
    expect(tableNames).toContain('organizations');
    expect(tableNames).toContain('events');
  });
});

describe('getRouteMinRole', () => {
  it('resolves a plain content route to the Content floor', () => {
    // Positive control. A suite where everything came back 'admin' would satisfy
    // every "not reachable by an editor" assertion below while gating nothing
    // correctly, so the permissive cases have to be pinned too.
    expect(getRouteMinRole('/admin/content/cities')).toBe('editor');
    expect(getRouteMinRole('/admin/content/events')).toBe('editor');
  });

  it('inherits the nearest nav item by longest prefix', () => {
    expect(getRouteMinRole('/admin/settings')).toBe('moderator');
    expect(getRouteMinRole('/admin/business/some-uuid')).toBe('admin');
  });

  it('falls back to the console floor for an unmapped admin route', () => {
    expect(getRouteMinRole('/admin/nothing-here')).toBe('editor');
  });

  /**
   * The regression this block exists for.
   *
   * `/admin/settings` is moderator, and its comment claimed that covered "every
   * /admin/settings/* sub-page, via longest-prefix". Each of those sub-pages is a
   * <Navigate> to /admin/content/<vocab>, whose longest nav prefix is
   * /admin/content → editor, so the gate protected the redirect stubs and nothing
   * behind them. `getRouteMinRole` had no test of any kind.
   */
  const VOCABULARIES = [
    'venue_services',
    'event_types',
    'event_amenities',
    'event_services',
    'accessibility_attributes',
    'target_groups',
    'professions',
  ] as const;

  it.each(VOCABULARIES)('vocabulary %s is not reachable by an editor', (vocab) => {
    const min = getRouteMinRole(`/admin/content/${vocab}`);
    expect(min).toBe('moderator');
    expect(roleAtLeast('editor', min)).toBe(false);
    expect(roleAtLeast('moderator', min)).toBe(true);
  });

  it('gates the Business-console tables at the tier the console itself carries', () => {
    // /admin/business is adminOnly; these are the raw lists behind its own tabs.
    for (const t of ['hotels', 'marketplace_brands', 'organizations']) {
      const min = getRouteMinRole(`/admin/content/${t}`);
      expect(min).toBe('admin');
      expect(roleAtLeast('moderator', min)).toBe(false);
    }
    expect(getRouteMinRole('/admin/business')).toBe('admin');
  });

  it('never lets an override LOOSEN a route below its nav-derived floor', () => {
    // Asserted as a property over the whole table, so a future entry cannot
    // quietly open a page the nav tree already restricts.
    for (const [route, override] of Object.entries(ADMIN_ROUTE_ROLE_OVERRIDES)) {
      expect(roleAtLeast(getRouteMinRole(route), override)).toBe(true);
    }
  });

  it('every registry content type resolves at a deliberate tier', () => {
    // `content/:type` is a wildcard: adding a table to the registry publishes an
    // admin CRUD page for it whether or not anything links to it. Pinning the
    // editor-level set means a new type shows up in this diff and forces a
    // decision rather than defaulting open.
    const editorLevel = Object.keys(contentTypeRegistry)
      .filter((key) => getRouteMinRole(`/admin/content/${key}`) === 'editor')
      .sort();
    expect(editorLevel).toEqual([
      'cities',
      'cms_pages',
      'community_groups',
      'countries',
      'cruises',
      'events',
      'feedback',
      'festival_events',
      'festivals',
      'guides',
      // Same tier as /admin/geography, where landmarks are created, and as the
      // RLS on geo_places / geo_landmark_profiles (admin, moderator, editor).
      'landmarks',
      'marketplace_listings',
      'milestones',
      'news_articles',
      'personalities',
      'queer_villages',
      'retreats',
      'tours',
      'unified_tags',
    ]);
  });
});

describe('nav and queue role agreement', () => {
  it('keeps join decisions moderator-only while editors can manage the groups list', () => {
    expect(getRouteMinRole('/admin/content/community_groups')).toBe('editor');
    expect(getRouteMinRole('/admin/content/community_groups/requests')).toBe('moderator');
    expect(getRouteMinRole('/admin/content/group-requests')).toBe('moderator');
    expect(
      adminNavSections
        .flatMap((section) => section.items)
        .some((item) => item.id === 'group-requests'),
    ).toBe(false);
  });
  /**
   * A queue you cannot see must not be a page you can open.
   *
   * `adminQueues.minRole` gates whether the cockpit shows the queue row;
   * `getRouteMinRole` gates whether the page opens. Three disagreed —
   * /admin/quality, /admin/content/group-requests and /admin/content/liveness
   * each declared `moderator` on the queue while resolving to `editor` as a
   * route, so the work was reachable by exactly the users it was hidden from.
   */
  it('no queue is stricter than the route it points at', () => {
    const mismatches = ADMIN_QUEUES.filter((q) => {
      // Every inbox queue shares the /admin/inbox route; only distinct pages can
      // disagree with their own gate.
      if (q.route.startsWith('/admin/inbox')) return false;
      return !roleAtLeast(getRouteMinRole(q.route.split(/[?#]/)[0]), q.minRole);
    }).map((q) => `${q.route}: queue=${q.minRole} route=${getRouteMinRole(q.route)}`);

    expect(mismatches).toEqual([]);
  });

  it('checks a non-trivial number of queues (guards a vacuous filter)', () => {
    const checked = ADMIN_QUEUES.filter((q) => !q.route.startsWith('/admin/inbox'));
    expect(checked.length).toBeGreaterThanOrEqual(4);
  });
});
