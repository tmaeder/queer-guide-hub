/**
 * Admin archetype registry — the artifact that makes the thesis auditable.
 *
 * `Admin Archetypes.dc.html` argues: *"Admin is not forty designs. It is one
 * shell and eight content archetypes, each with a fixed header grammar: route
 * line, title, filter row, primary action. Every admin route below resolves to
 * one of them."*
 *
 * That claim is only worth anything if it can be checked, so it lives here as
 * data rather than as prose. `adminArchetypes.test.ts` asserts that every
 * element-bearing route in `src/routes.tsx` appears exactly once
 * below, and that anything not resolving to a frame carries an explicit
 * `exempt` with a written reason. A new admin route fails the build until
 * somebody decides which frame it is.
 *
 * The honest score today is **23 of 41 clean, 12 with a stated caveat, 6
 * exemptions with reasons** — recorded rather than rounded up, because a
 * registry that quietly rounds "nearly" to "yes" is worth less than no
 * registry. All 41 routes ARE accounted for; "caveated" means the frame fits
 * but the route carries something extra the frame does not describe.
 *
 * This prose had drifted from the assertion it describes: it read 24/11/5
 * while `adminArchetypes.test.ts` asserted 23/11/6, so the Twenty CRM
 * retirement and an earlier exemption moved the counts without moving the
 * sentence. The test is the source of truth; this line now matches it.
 *
 * This file is deliberately inert: registering a route changes nothing on its
 * own. `AdminShell` reads it to decide whether a page still needs the legacy
 * breadcrumb + area-hint band, so migration is one route at a time and the app
 * is shippable at every commit.
 */

/** The eight content archetypes, verbatim from the design document. */
import { trimTrailingSlashes } from '@/lib/trimTrailingSlashes';

export const ARCHETYPES = {
  A: { name: 'Index', brief: 'Filterable table of records with bulk actions and saved views.' },
  B: { name: 'Record editor', brief: 'Field form, left tab rail, quality panel docked right.' },
  C: { name: 'Compare', brief: 'Two records side by side, conflicts marked, one merge action.' },
  D: { name: 'Ops monitor', brief: 'Stage line, run history, live log. Read-mostly.' },
  E: {
    name: 'Analytics board',
    brief: 'Line chart drawn as track, plus one ranked list that implies an action.',
  },
  F: { name: 'Inbox', brief: 'List, thread, action rail. Every item ends in a decision.' },
  G: {
    name: 'Tree + canvas',
    brief: 'Hierarchy on the left, spatial or graph view on the right.',
  },
  H: { name: 'Registry', brief: 'Named rules or tokens with a state toggle and a fired-count.' },
} as const;

export type ArchetypeKey = keyof typeof ARCHETYPES;

export type AdminArchetypeEntry = {
  /** Route path relative to /admin, matching the router in src/routes.tsx. */
  path: string;
  /** The frame this route renders in. `null` only alongside an `exempt`. */
  archetype: ArchetypeKey | null;
  /** Header title. Falls back to the nav label when omitted. */
  title?: string;
  /**
   * Frames this route ALSO hosts behind its own tabs. Recorded so a route that
   * is genuinely more than one thing says so, instead of being filed under its
   * loudest tab and quietly making the eight-frame claim false.
   */
  subFrames?: ArchetypeKey[];
  /** Why this route has no frame. Required whenever `archetype` is null. */
  exempt?: string;
  /** Why this assignment is imperfect. Does not exempt it from having a frame. */
  caveat?: string;
  /**
   * The page actually renders `AdminArchetypeHeader` today.
   *
   * Assignment and adoption are SEPARATE on purpose. The registry can describe
   * all forty routes immediately — that is what makes the thesis auditable —
   * while the shell only retires a route's legacy breadcrumb + area-hint band
   * once that route emits its own header. Conflating the two would hide the
   * breadcrumbs on 35 unmigrated pages the moment the registry landed, which
   * is precisely the big-bang this design exists to avoid.
   *
   * Flip one flag per migration PR.
   *
   * **`adopted` means the HEADER, not the frame — and for many routes the frame
   * is not adoptable at all.** Measured 2026-09-12: 27 pages render
   * `AdminArchetypeHeader`, and exactly 3 render any `Admin*Frame`
   * (`AdminAutomation` → Registry, `AdminEntityTable` → Index, and
   * `ContentListPanel`, header-only by its own comment). That is not 24 pages of
   * pending mechanical work. The frames divide in two:
   *
   * - **Layout-only**, so adoptable: `AdminRegistryFrame` (title + children),
   *   `AdminOpsFrame` (all slots optional), `AdminTreeCanvasFrame` (tree +
   *   canvas), `AdminRecordFrame` (tabRail + children).
   * - **Content-shape-specific**, so NOT adoptable without redesigning the page:
   *   `AdminCompareFrame` requires `leftHeader`/`rightHeader`/`rows: CompareRow[]`
   *   but `/admin/duplicates` is a LIST of pairs, not one side-by-side compare;
   *   `AdminAnalyticsFrame` requires `chart` AND `rankedList` but `AdminAnalytics`
   *   is three tabs of stat grids with no chart at all (`BarChart3` there is a
   *   lucide icon) and no ranked list, and `AdminAffiliate` /`AdminEventQuality` /
   *   `AdminSearchIntelligence` have the same shape; `AdminInboxFrame` requires
   *   `list` AND `thread` but `AdminTrash` is Cards with no thread pane, as are
   *   `AdminLiveness` / `AdminPlacesEditorial` / `AdminGroupRequests`.
   *
   * So a route can carry an archetype it can never render. Forcing those pages
   * into their frame means inventing a chart, a thread pane or a compare pair —
   * a product decision, not a migration. Either redesign the page deliberately,
   * or relax the frame's required props; do not contort the content to fit.
   */
  adopted?: true;
};

export const ADMIN_ARCHETYPES: AdminArchetypeEntry[] = [
  // ── Not archetypes ────────────────────────────────────────────────────
  { path: '(index)', archetype: 'F', title: 'Review queue', adopted: true },
  {
    path: 'design',
    archetype: null,
    exempt:
      'It edits the tokens every frame renders with. A broken frame would make the tool that ' +
      'fixes it unusable, so this route stays outside the system on purpose. It also sits under ' +
      'the one eslint block that re-states the admin rules WITHOUT the colour selector (the ' +
      'branding editor legitimately holds neutral hex defaults), so a frame placed here would ' +
      'silently lose that guard. Adopts AdminArchetypeHeader only.',
  },
  {
    path: '*',
    archetype: null,
    exempt: 'The admin 404 is shell chrome, not content. Restyled in place.',
  },
  {
    path: 'marketing',
    archetype: null,
    exempt:
      'A launcher: one card per marketing tool, each opening the tool on its own page. It ' +
      'holds no records, runs, rules or decisions, so none of the eight frames describes it. ' +
      'Adopts AdminArchetypeHeader only.',
  },
  {
    path: 'handbook',
    archetype: null,
    title: 'Handbook',
    adopted: true,
    exempt:
      'A document to read: pages of docs/handbook with a contents list and search. It holds no ' +
      'records, runs, rules or decisions. Adopts AdminArchetypeHeader only.',
  },
  {
    path: 'review',
    archetype: null,
    exempt:
      'ReviewRedirect renders no UI — it resolves the legacy /admin/review entry point and ' +
      'navigates. An element-bearing redirect is still a redirect.',
  },

  // ── A · Index (the archetype the claim lives or dies on) ───────────────
  { path: 'taxonomies', archetype: 'A', title: 'Taxonomies', adopted: true },
  { path: 'content', archetype: 'A', title: 'Content', adopted: true },
  { path: 'content/:type', archetype: 'A', adopted: true },
  { path: 'content/redirects', archetype: 'A', title: 'Redirects', adopted: true },
  { path: 'content/redirects/manual', archetype: 'A', adopted: true },
  { path: 'content/personalities', archetype: 'A', title: 'Personalities', adopted: true },
  { path: 'content/milestones', archetype: 'A', title: 'Milestones', adopted: true },
  { path: 'users', archetype: 'A', title: 'Users', adopted: true },
  {
    path: 'news-sources',
    archetype: 'A',
    title: 'News Sources',
    caveat: 'Feed index with publisher linking and ingestion diagnostics.',
  },
  {
    path: 'news-authors/articles',
    archetype: 'A',
    title: 'Author articles',
    caveat: 'Exact-byline article index reached from author management.',
  },
  {
    path: 'news-authors',
    archetype: 'A',
    title: 'News Authors',
    caveat: 'RPC-backed byline index with an article drilldown and name-management dialogs.',
  },
  { path: 'content/organizations', archetype: 'A', title: 'Organisations', adopted: true },
  { path: 'business', archetype: 'A', title: 'Organisations', adopted: true },
  {
    path: 'verein',
    archetype: 'A',
    title: 'Association members',
    caveat: 'Confidential member register; admission decisions inline, behind a feature flag.',
  },
  { path: 'audit', archetype: 'A', title: 'Audit log', adopted: true },
  {
    path: 'media',
    archetype: 'A',
    title: 'Media',
    adopted: true,
    caveat: 'Index frame with a GRID view rather than a table — see the note on A below.',
  },
  {
    path: 'content/unified_tags',
    archetype: 'A',
    title: 'Tags',
    adopted: true,
    caveat:
      'The canonical CMS list, with collection tools and controlled vocabularies in separate sections.',
  },

  // ── B · Record editor ─────────────────────────────────────────────────
  { path: 'business/:id', archetype: 'B', adopted: true },
  { path: 'media/:id', archetype: 'B', adopted: true },
  {
    path: 'content/personalities/:id/datasheet',
    archetype: null,
    exempt:
      'A PRINT document, not a console page. It is styled by the .pds stylesheet for paper output ' +
      'and already carries a correct <h1>; its source even holds an eslint-disable saying "Admin ' +
      'chrome (route eyebrow, back link) must not appear in the PDF". Adopting the archetype ' +
      'header would put a route line and a back link into a printed datasheet. Filed as B with a ' +
      'caveat when the registry was first written — corrected on reaching it, which is what the ' +
      'per-route migration pass is for.',
  },

  // ── C · Compare ───────────────────────────────────────────────────────
  {
    path: 'duplicates',
    archetype: 'C',
    title: 'Duplicates',
    adopted: true,
    caveat:
      'The only C ROUTE, but there are seven more hand-rolled diff layouts embedded elsewhere ' +
      '(import-hub SideBySideComparison / DuplicatePairCard / MergeDialog, triage FieldDiffView, ' +
      'VocabMerge, design PublishDiffDialog, pipeline PipelineDiffDialog + RunCompareDialog). ' +
      'Collapsing those onto this frame is the single largest dedup win in the programme.',
  },

  // ── D · Ops monitor ───────────────────────────────────────────────────
  { path: 'cloudflare', archetype: 'D', title: 'Cloudflare', adopted: true },
  { path: 'automation/sources', archetype: 'H', title: 'Sources', adopted: true },
  { path: 'security', archetype: 'D', title: 'Security', adopted: true },
  {
    path: 'automation/pipelines',
    archetype: 'D',
    title: 'Pipelines',
    subFrames: ['G', 'A', 'E'],
    adopted: true,
    caveat:
      'ONE route, FOUR archetypes: 13 tabs spanning the monitor (D), the builder canvas (G), the ' +
      'sources/staging tables (A) and the coverage charts (E). Registered with subFrames rather ' +
      'than filed under D alone, because pretending it resolves to one frame is precisely the ' +
      'kind of rounding that would make the eight-frame claim a lie. Splitting it on ?tab= is ' +
      'possible later; useTabParam already segments it.',
  },

  // ── E · Analytics board ───────────────────────────────────────────────
  { path: 'editorial-tools', archetype: 'F', title: 'Editorial tools', adopted: true },
  { path: 'diagnostics', archetype: 'H', title: 'Engine diagnostics', adopted: true },
  { path: 'analytics', archetype: 'E', title: 'Analytics', adopted: true },
  { path: 'affiliate', archetype: 'E', title: 'Affiliate', adopted: true },
  {
    path: 'search-intelligence',
    archetype: 'E',
    title: 'Search intelligence',
    adopted: true,
    caveat:
      'Only its Analytics and IngestionQuality tabs are E. Synonyms/Suggestions are H and Setup ' +
      'is a plain form.',
  },

  // ── F · Inbox ─────────────────────────────────────────────────────────
  { path: 'governance', archetype: 'F', title: 'Governance' },
  {
    path: 'knowledge-editorial',
    archetype: 'F',
    title: 'Knowledge reviews',
    adopted: true,
    caveat:
      'Legacy entry links redirect to the canonical CMS editorial tab; the collection redirects to the central review queue.',
  },
  // The three old paths stay registered because they still RESOLVE (as
  // search-preserving redirects), and both e2e/a11y-admin.spec.ts and
  // e2e/admin-route-baseline.spec.ts derive their route lists from this
  // registry — dropping them here silently drops their coverage.
  { path: 'inbox', archetype: 'F', title: 'Inbox' },
  {
    path: 'ownership',
    archetype: 'F',
    title: 'Ownership review',
    caveat:
      'Each ownership claim is a card that ends in approve or reject with verification notes. ' +
      'It has no thread pane: the claim card already shows the evidence the decision needs.',
  },
  { path: 'postfach', archetype: 'F', title: 'Contact center', adopted: true },
  { path: 'places-editorial', archetype: 'F', title: 'Places editorial', adopted: true },
  {
    path: 'feedback',
    archetype: 'F',
    title: 'Feedback',
    adopted: true,
    caveat: 'Queue tab is F; the Kanban and Roadmap tabs are A with a board view.',
  },

  // ── G · Tree + canvas ─────────────────────────────────────────────────
  { path: 'geography', archetype: 'G', title: 'Geography', adopted: true },
  { path: 'graph', archetype: 'G', title: 'Content graph', adopted: true },
  { path: 'content-map', archetype: 'G', title: 'Content map', adopted: true },
  { path: 'automation', archetype: 'G', title: 'Automation', adopted: true },

  // ── H · Registry ──────────────────────────────────────────────────────
  {
    path: 'email',
    archetype: 'H',
    title: 'Email',
    adopted: true,
    caveat: 'H workspace with a B rich editor in the Templates tab.',
  },
  { path: 'automation/list', archetype: 'H', title: 'Automations', adopted: true },
  {
    path: 'trust',
    archetype: 'H',
    title: 'Trust & safety',
    subFrames: ['F'],
    caveat:
      'Its Rules tab is a registry of named thresholds; its Suspicious accounts tab is an ' +
      'F-shaped review list with no thread pane, and the change log is a read-only history.',
    adopted: true,
  },
  {
    path: 'quality',
    archetype: 'H',
    title: 'Quality',
    adopted: true,
    caveat:
      'Genuinely ambiguous E vs H. Filed as H: QUALITY_GATES are named rules, the pending count ' +
      'is the fired-count, and the link-to-queue takes the toggle slot. E would demand a chart ' +
      'this page has no data for.',
  },
  {
    path: 'styleguide',
    archetype: 'H',
    title: 'Styleguide & Voice',
    adopted: true,
    caveat:
      'Rules, terminology and examples are all H — named rules carrying an is_active toggle, ' +
      'which is the frame verbatim. The fourth tab is not: Publish is a compiled-prompt preview ' +
      'plus a version history, which is D. Recorded rather than filed under its loudest tab, ' +
      'because three quarters of a page matching a frame is what `subFrames` and this field ' +
      'exist to say out loud.',
    subFrames: ['D'],
  },
  {
    path: 'trash',
    archetype: 'F',
    title: 'Trash',
    adopted: true,
    caveat:
      'F rather than A: every row ends in a decision (restore, or let the snapshot expire) and ' +
      'there is nothing to filter or bulk-edit. It has no thread pane, because the "thread" for ' +
      'a deleted row is the snapshot itself and showing raw jsonb would not help anyone decide.',
  },
];

const BY_PATH = new Map(ADMIN_ARCHETYPES.map((e) => [e.path, e]));

/** Registry entry for a live pathname, following dynamic segments. */
function entryForRoute(pathname: string): AdminArchetypeEntry | undefined {
  const rest = trimTrailingSlashes(pathname.replace(/^\/admin\/?/, ''));
  return BY_PATH.get(rest === '' ? '(index)' : rest) ?? matchDynamic(rest);
}

/**
 * The frame a live pathname renders in, or null when the route is exempt or
 * unregistered. This is the ASSIGNMENT — it says nothing about whether the
 * page has been migrated yet.
 */
export function getArchetypeForRoute(pathname: string): ArchetypeKey | null {
  return entryForRoute(pathname)?.archetype ?? null;
}

/**
 * Whether this route emits `AdminArchetypeHeader` today.
 *
 * `AdminShell` calls this during render to decide whether to keep the legacy
 * breadcrumb + area-hint band. Deliberately a PURE function of the pathname
 * rather than a context flag written from a child's effect:
 * `react-hooks/set-state-in-effect` is an ERROR across the admin tree, and a
 * render-phase read has no ordering hazard.
 */
export function hasAdoptedFrame(pathname: string): boolean {
  return entryForRoute(pathname)?.adopted === true;
}

// Some standalone tools share header navigation without adopting a full frame.
export function hasAdminHeader(pathname: string): boolean {
  return (
    hasAdoptedFrame(pathname) ||
    ['/admin/marketing', '/admin/design', '/admin/news-sources', '/admin/news-authors'].includes(
      pathname,
    )
  );
}

/** Registered routes carrying a param segment, matched positionally. */
function matchDynamic(rest: string): AdminArchetypeEntry | undefined {
  const parts = rest.split('/');
  for (const entry of ADMIN_ARCHETYPES) {
    if (!entry.path.includes(':')) continue;
    const pattern = entry.path.split('/');
    if (pattern.length !== parts.length) continue;
    if (pattern.every((seg, i) => seg.startsWith(':') || seg === parts[i])) return entry;
  }
  return undefined;
}

/** `B · RECORD EDITOR — /admin/content/venues/schwuz`, the header's route line. */
export function getArchetypeRouteLine(pathname: string): string | null {
  const key = getArchetypeForRoute(pathname);
  if (!key) return null;
  return `${key} · ${ARCHETYPES[key].name.toUpperCase()} — ${pathname}`;
}
