/**
 * Process map model — turns the live `admin_process_map()` snapshot into the
 * stage graph rendered at /admin/automation.
 *
 * The stages are hand-curated (they describe how the system is DESIGNED); the
 * automations and queue depths attached to them are live. Every automation is
 * assigned to exactly one stage and one domain by name/target heuristics —
 * see `classifyStage` / `classifyDomain`. An automation the rules do not
 * recognise lands in "Link & complete", never silently nowhere.
 */
import type { LucideIcon } from '@/components/icons';
import {
  Timer,
  Zap,
  Workflow,
  Download,
  Filter,
  ShieldCheck,
  Copy,
  Sparkles,
  UserCheck,
  Inbox,
  Upload,
  Database,
  Search,
  Gauge,
  GitMerge,
  Image,
  Link2,
  Mail,
  Wrench,
} from '@/components/icons';

export interface ProcessAutomation {
  slug: string;
  name: string;
  description: string | null;
  enabled: boolean;
  schedule: string | null;
  last_run_at: string | null;
  last_run_status: string | null;
  consecutive_failures: number;
  lifecycle_state: string | null;
  action_type: string | null;
  trigger_type: string | null;
  uses_job: boolean;
  target: string | null;
}

export interface ProcessMetrics {
  staging_unnormalized: number;
  staging_validate: number;
  staging_dedup: number;
  staging_enrich: number;
  staging_review_human: number;
  staging_commit_ready: number;
  runtime_queued: number;
  runtime_running: number;
  reindex_queue: number;
  reindex_last: { ran_at?: string; reindexed?: number; remaining?: number } | null;
  review_open: number;
  dedup_open: number;
}

export interface ProcessSnapshot {
  generated_at: string;
  automations: ProcessAutomation[];
  metrics: ProcessMetrics;
}

export type StageId =
  | 'schedule'
  | 'runtime'
  | 'orchestration'
  | 'source'
  | 'normalize'
  | 'validate'
  | 'dedup'
  | 'enrich'
  | 'review'
  | 'human'
  | 'commit'
  | 'content'
  | 'search'
  | 'quality'
  | 'dedup_sweep'
  | 'media'
  | 'linking'
  | 'comms'
  | 'maintenance';

export type DomainId =
  | 'news'
  | 'events'
  | 'venues'
  | 'marketplace'
  | 'places'
  | 'people'
  | 'tags'
  | 'community'
  | 'system';

export const DOMAINS: { id: DomainId; label: string }[] = [
  { id: 'news', label: 'News' },
  { id: 'events', label: 'Events' },
  { id: 'venues', label: 'Venues & hotels' },
  { id: 'marketplace', label: 'Marketplace' },
  { id: 'places', label: 'Places' },
  { id: 'people', label: 'People & history' },
  { id: 'tags', label: 'Tags & glossary' },
  { id: 'community', label: 'Community & mail' },
  { id: 'system', label: 'System' },
];

export interface StageMetric {
  value: number;
  label: string;
}

export interface StageDef {
  id: StageId;
  label: string;
  /** One line under the title on the node. */
  short: string;
  /** "How it works", shown in the detail panel. */
  explain: string;
  icon: LucideIcon;
  /** Grid position (5 columns × 4 lanes); the canvas turns it into pixels. */
  col: number;
  row: number;
  /** Position on the main ingest path (1 = first), shown as a numbered badge. */
  step?: number;
  /** Where to act on this stage. */
  link?: { to: string; label: string };
  metric?: (m: ProcessMetrics) => StageMetric | null;
}

export const STAGES: StageDef[] = [
  {
    id: 'schedule',
    label: 'Schedule',
    short: 'pg_cron fires every automation',
    explain:
      'Every automation is a row in the registry with a cron schedule. pg_cron fires it on time. Most automations no longer call anything directly: they put a job into the job runtime. Pure SQL jobs run right here inside the database.',
    icon: Timer,
    col: 0,
    row: 0,
    link: { to: '/admin/automation/list', label: 'See all automations' },
  },
  {
    id: 'runtime',
    label: 'Job runtime',
    short: 'Queues jobs and waits for the answer',
    explain:
      'The job runtime holds a queue of jobs. Every 30 seconds the job-runner edge function claims due jobs, calls the target function, waits for its answer and records success or failure. Three failures in a row auto-pause an automation.',
    icon: Zap,
    col: 1,
    row: 0,
    metric: (m) => ({
      value: m.runtime_queued + m.runtime_running,
      label: 'jobs queued / running',
    }),
  },
  {
    id: 'orchestration',
    label: 'Orchestration',
    short: 'DAG pipelines and domain queues',
    explain:
      'Multi-step pipelines (news, events, venues, marketplace …) are DAGs run by the pipeline executor, stepped forward every minute by the workflow dispatcher. Domain queues wake stage workers only when there is work.',
    icon: Workflow,
    col: 2,
    row: 0,
    link: { to: '/admin/automation/pipelines', label: 'Open pipeline tools' },
  },
  {
    id: 'source',
    label: 'Fetch sources',
    short: 'Feeds, APIs and scrapers',
    explain:
      'Source functions fetch raw records from feeds, APIs and websites (RSS, Ticketmaster, OSM, shops …). Cheap pre-filters drop obviously off-topic items. Everything that passes is written to the staging table, never straight to the live site.',
    icon: Download,
    col: 0,
    row: 1,
    step: 1,
    link: { to: '/admin/automation/sources', label: 'See all sources' },
  },
  {
    id: 'normalize',
    label: 'Normalize',
    short: 'One shape, geocoded',
    explain:
      'Raw records are mapped into one common shape (title, dates, address, links …) and geocoded. Records that still lack a normalized form wait here.',
    icon: Filter,
    col: 1,
    row: 1,
    step: 2,
    metric: (m) => ({ value: m.staging_unnormalized, label: 'not yet normalized' }),
  },
  {
    id: 'validate',
    label: 'Validate',
    short: 'Hard rules before anything costs money',
    explain:
      'Deterministic checks: is there a title, a location, a plausible date? Hard errors reject the record. Warnings can send it to human review later.',
    icon: ShieldCheck,
    col: 2,
    row: 1,
    step: 3,
    metric: (m) => ({ value: m.staging_validate, label: 'waiting for validation' }),
  },
  {
    id: 'dedup',
    label: 'Find duplicates',
    short: 'Is this already on the site?',
    explain:
      'Each record is compared with existing content (same URL, same name and address, same title and date). A match becomes an update of the existing record instead of a second copy.',
    icon: Copy,
    col: 3,
    row: 1,
    step: 4,
    metric: (m) => ({ value: m.staging_dedup, label: 'waiting for dedup' }),
  },
  {
    id: 'enrich',
    label: 'Enrich (AI)',
    short: 'Tags, summaries, relevance, quality',
    explain:
      'Language models add tags, summaries and a relevance check, and a quality score is computed. Paid steps run only after the cheap checks have passed, and spend is capped by a central daily budget.',
    icon: Sparkles,
    col: 4,
    row: 1,
    step: 5,
    metric: (m) => ({ value: m.staging_enrich, label: 'waiting for enrichment' }),
  },
  {
    id: 'review',
    label: 'Review gate',
    short: 'Auto-approve or ask a human',
    explain:
      'Confident, clean records are approved automatically. Uncertain ones go to the human inbox. Automated review sweeps also close stale or unactionable items.',
    icon: UserCheck,
    col: 4,
    row: 2,
    step: 6,
  },
  {
    id: 'human',
    label: 'Human inbox',
    short: 'Where people decide',
    explain:
      'Everything a machine could not decide on its own: staging records, proposed field changes and possible duplicates. An approval here lets the record continue to commit.',
    icon: Inbox,
    col: 4,
    row: 3,
    link: { to: '/admin/inbox', label: 'Open inbox' },
    metric: (m) => ({
      value: m.staging_review_human + m.review_open + m.dedup_open,
      label: 'open decisions',
    }),
  },
  {
    id: 'commit',
    label: 'Commit',
    short: 'Write to the live tables',
    explain:
      'Approved records are written to the live tables in one atomic step per batch. Re-running a commit never creates a second copy.',
    icon: Upload,
    col: 3,
    row: 2,
    step: 7,
    metric: (m) => ({ value: m.staging_commit_ready, label: 'approved, not yet live' }),
  },
  {
    id: 'content',
    label: 'Live content',
    short: 'Venues, events, news, places …',
    explain:
      'The published records visitors see. Every change here triggers the follow-up processes: the search index, quality checks, duplicate sweeps, images and notifications.',
    icon: Database,
    col: 2,
    row: 2,
    step: 8,
    link: { to: '/admin/graph', label: 'Open content graph' },
  },
  {
    id: 'search',
    label: 'Search index',
    short: 'Keeps search in sync',
    explain:
      'Changes to live content are queued. A drain job applies up to 400 reindexes per minute to the search table, and a worker adds vector embeddings for semantic search.',
    icon: Search,
    col: 1,
    row: 2,
    link: { to: '/admin/search-intelligence', label: 'Open search intelligence' },
    metric: (m) => ({ value: m.reindex_queue, label: 'waiting for reindex' }),
  },
  {
    id: 'quality',
    label: 'Quality & truth',
    short: 'Re-checks and corrects live content',
    explain:
      'Scheduled engines re-verify live content: is the event still on, is the link alive, do sources agree, how complete and trustworthy is a record? They update scores and flag problems.',
    icon: Gauge,
    col: 2,
    row: 3,
    link: { to: '/admin/governance?mode=engines', label: 'Open quality engines' },
  },
  {
    id: 'dedup_sweep',
    label: 'Duplicate sweep',
    short: 'Finds copies among live records',
    explain:
      'A nightly sweep scores possible duplicates among live records. Certain pairs are merged (reversibly), unclear ones go to the human inbox.',
    icon: GitMerge,
    col: 3,
    row: 3,
  },
  {
    id: 'media',
    label: 'Images & logos',
    short: 'Mirror, check, upscale',
    explain:
      'Images and logos are fetched, mirrored to our storage, measured and repaired. Broken or unusable images are flagged.',
    icon: Image,
    col: 1,
    row: 3,
  },
  {
    id: 'linking',
    label: 'Link & complete',
    short: 'Connects and fills gaps',
    explain:
      'Background jobs connect records (event to venue, city to country, tags to content) and fill missing fields from open data. Anything not covered by a more specific stage is listed here.',
    icon: Link2,
    col: 0,
    row: 2,
  },
  {
    id: 'comms',
    label: 'Notifications',
    short: 'Email, push, social',
    explain:
      'Messages to people: transactional and digest emails, push notifications, alerts and social posts. Each is sent at most once.',
    icon: Mail,
    col: 0,
    row: 3,
  },
  {
    id: 'maintenance',
    label: 'Maintenance',
    short: 'Cleanup, retention, self-checks',
    explain:
      'Housekeeping: purge old logs and runs, enforce retention, reap stuck runs, refresh admin counters and watch the automation system itself.',
    icon: Wrench,
    col: 4,
    row: 0,
  },
];

/** `BottomR` is a second bottom handle at 75 % width, to keep two edges apart. */
export type Side = 'Top' | 'Bottom' | 'Left' | 'Right' | 'BottomR';

export const LANES: { row: number; label: string }[] = [
  { row: 0, label: 'What starts the work' },
  { row: 1, label: 'Ingest: from source to checked record' },
  { row: 2, label: 'Review and publish' },
  { row: 3, label: 'Keep live content correct' },
];

export interface StageEdgeDef {
  source: StageId;
  target: StageId;
  label?: string;
  /** A feedback/correction loop, drawn dashed. */
  loop?: boolean;
  /** Force the sides an edge leaves/enters, to route it around other boxes. */
  from?: Side;
  to?: Side;
}

export const STAGE_EDGES: StageEdgeDef[] = [
  { source: 'schedule', target: 'runtime' },
  { source: 'runtime', target: 'orchestration' },
  { source: 'schedule', target: 'maintenance', from: 'Top', to: 'Top' },
  { source: 'runtime', target: 'source', label: 'runs' },
  { source: 'orchestration', target: 'source', label: 'starts' },
  { source: 'source', target: 'normalize' },
  { source: 'normalize', target: 'validate' },
  { source: 'validate', target: 'dedup' },
  { source: 'dedup', target: 'enrich' },
  { source: 'enrich', target: 'review' },
  { source: 'review', target: 'commit', label: 'auto' },
  { source: 'review', target: 'human', label: 'unsure' },
  { source: 'human', target: 'commit', label: 'approved', to: 'BottomR' },
  { source: 'commit', target: 'content' },
  { source: 'content', target: 'search' },
  { source: 'content', target: 'linking', from: 'Top', to: 'Top' },
  { source: 'content', target: 'quality' },
  { source: 'content', target: 'dedup_sweep' },
  { source: 'dedup_sweep', target: 'human', label: 'unsure' },
  { source: 'content', target: 'media' },
  { source: 'content', target: 'comms', from: 'Bottom', to: 'Bottom' },
];

/* ── Classification ─────────────────────────────────────────────────────── */

const has = (re: RegExp, ...values: (string | null | undefined)[]) =>
  values.some((v) => !!v && re.test(v));

export function classifyStage(
  a: Pick<ProcessAutomation, 'slug' | 'target' | 'action_type'>,
): StageId {
  const s = a.slug;
  const t = a.target ?? '';

  if (
    has(/(purge|prune|retention|reap|_gc$|^expire_|cleanup)/, s) ||
    has(
      /^(admin_|automation_cron|cron_|check_pipeline|data_ops|escalate_pipeline|sync_supabase|github_|gate_snapshots|source_quality_alerts|data_invariants|data_normalization)/,
      s,
    ) ||
    has(/(_counts_refresh|_top_refresh|worklist_refresh)$/, s)
  )
    return 'maintenance';

  if (
    a.action_type === 'queue_domain' ||
    has(/^(pipeline-executor|workflow-dispatcher|job-runner|pipeline-dlq-consumer)$/, t) ||
    has(/(_ingestion_queue$|^ingestion_queue_|^weekly_data_source_sync|_recovery$|_pilot$)/, s)
  )
    return 'orchestration';

  if (
    has(/^(source-|scrape-|import-)/, t) ||
    has(
      /^(airport-service-refresh|shared-mobility-refresh|enrich-worldbank-population|marketplace-sync-merchants|marketplace-fx-sync|start_gayout_weekly_sync|start_weekly_source_sync)$/,
      t,
    ) ||
    has(/(_fill_|_weekly_sync$|_sync_continue$|_scan_continue$|^source_)/, s)
  )
    return 'source';

  if (
    has(/^(pipeline-normalize|pipeline-geocode|backfill-venue-cities)$/, t) ||
    has(/(drain_normalize|geocode|geo_address)/, s)
  )
    return 'normalize';
  if (has(/^(pipeline-validate|pipeline-geo-validate)$/, t)) return 'validate';
  if (has(/^pipeline-deduplicate$/, t)) return 'dedup';
  if (
    has(
      /(drain_commit|commit_drain|commit_backlog|drain_propagate|reconcile_committed|auto_promote)/,
      s,
    )
  )
    return 'commit';
  if (
    has(/^(pipeline-review-gate|review-automation|review-research|review-city-identity)$/, t) ||
    has(/(^review_|_review_|autoapprove|autotriage|auto_reject|_drain_review$)/, s)
  )
    return 'review';
  if (has(/(dedup|duplicate|plural_merge|_merge$)/, s)) return 'dedup_sweep';
  if (
    has(/(^search_|reindex|cluster_news|news_story|facet|search_term|thin_page)/, s) ||
    has(/^search_/, t)
  )
    return 'search';
  if (
    has(
      /(^email_|^push_|dm_digest|bluesky|welcome|trip_nudges|keyword_alerts|reminder|^redirect_|username_claim|invite)/,
      s,
    )
  )
    return 'comms';
  if (has(/(image|logo|imagery|phash|social_card|artwork|commons)/, s, t)) return 'media';
  if (
    has(
      /(enrich|agentic|llm|relevance|quality-score|quality-enhance|categorize|taxonomy|description|translate|tag-backfill|extract|classify|editorial|podcast-text|knowledge)/,
      t,
    ) ||
    has(/(_drain_quality$|_drain_relevance)/, s)
  )
    return 'enrich';
  if (
    has(
      /(recompute|trust|completeness|coverage|liveness|corroboration|existence|quality|invariant|link_checker|url_checker|health|drift|audit|accuracy|stale|closure|verify|guard|snapshot|radar|validate_links|reliability)/,
      s,
    )
  )
    return 'quality';
  return 'linking';
}

export function classifyDomain(a: Pick<ProcessAutomation, 'slug' | 'target'>): DomainId {
  const v = `${a.slug} ${a.target ?? ''}`;
  if (/(^|[ _-])(news|podcast)|cluster_news/.test(v)) return 'news';
  if (
    /(^ev_|^event|festival|observance|recurrence|multilingual_event|outxout|gayout|qcal|kalender)/.test(
      v,
    )
  )
    return 'events';
  if (
    /(^vn_|^venue|hotel|amenity|spots|geo_address|staging_geocode|restrooms|prideplaces|lavenderatlas)/.test(
      v,
    )
  )
    return 'venues';
  if (/(^mp_|marketplace|affiliate|brand)/.test(v)) return 'marketplace';
  if (/(^city|countr|village|^geo_|worldbank|airport|shared_mobility|ilga|tgeu|cities_)/.test(v))
    return 'places';
  if (/(personalit|personhood|milestone)/.test(v)) return 'people';
  if (/(^tag_|kink|recount_tag|profession|knowledge)/.test(v)) return 'tags';
  if (
    /(feedback|^cm_|community|^user_|username|^email_|^push_|dm_digest|welcome|trip_|trip-|group|bluesky|presence|messages|mailbox|inbox|redirect)/.test(
      v,
    )
  )
    return 'community';
  return 'system';
}

/* ── Health ─────────────────────────────────────────────────────────────── */

export type AutomationHealth = 'failing' | 'off' | 'running' | 'ok' | 'never';

const RETIRED_LIFECYCLES = new Set(['retired', 'completed', 'consolidated']);

export function automationHealth(a: ProcessAutomation): AutomationHealth {
  // Switched off by the system after repeated failures: that needs a person,
  // it is not a deliberate pause.
  if (!a.enabled) {
    // A row someone retired after it auto-paused keeps last_run_status
    // 'auto_paused'; the lifecycle says it is meant to be off.
    if (a.lifecycle_state && RETIRED_LIFECYCLES.has(a.lifecycle_state)) return 'off';
    return a.last_run_status === 'auto_paused' ? 'failing' : 'off';
  }
  if (a.last_run_status === 'error' || a.consecutive_failures > 0) return 'failing';
  if (a.last_run_status === 'running') return 'running';
  if (!a.last_run_at) return 'never';
  return 'ok';
}

const HEALTH_ORDER: AutomationHealth[] = ['failing', 'running', 'ok', 'never', 'off'];

export interface StageSummary {
  automations: ProcessAutomation[];
  active: number;
  failing: number;
  off: number;
  lastRunAt: string | null;
  /** A run started within the last 15 minutes. */
  recentlyActive: boolean;
}

const RECENT_MS = 15 * 60_000;

export function summarizeStages(
  automations: ProcessAutomation[],
  domain: DomainId | null,
  now = Date.now(),
): Record<StageId, StageSummary> {
  const out = Object.fromEntries(
    STAGES.map((s) => [
      s.id,
      { automations: [], active: 0, failing: 0, off: 0, lastRunAt: null, recentlyActive: false },
    ]),
  ) as unknown as Record<StageId, StageSummary>;

  for (const a of automations) {
    if (domain && classifyDomain(a) !== domain) continue;
    const sum = out[classifyStage(a)];
    sum.automations.push(a);
    const h = automationHealth(a);
    if (a.enabled) sum.active++;
    else sum.off++;
    if (h === 'failing') sum.failing++;
    if (a.enabled && a.last_run_at) {
      if (!sum.lastRunAt || a.last_run_at > sum.lastRunAt) sum.lastRunAt = a.last_run_at;
      if (now - new Date(a.last_run_at).getTime() < RECENT_MS) sum.recentlyActive = true;
    }
  }
  for (const sum of Object.values(out)) {
    sum.automations.sort(
      (x, y) =>
        HEALTH_ORDER.indexOf(automationHealth(x)) - HEALTH_ORDER.indexOf(automationHealth(y)) ||
        x.name.localeCompare(y.name),
    );
  }
  return out;
}

/** Target function/table of an automation, from its registry `action` JSON. */
export function targetFromAction(action: Record<string, unknown> | null): string | null {
  if (!action) return null;
  const str = (v: unknown) => (typeof v === 'string' && v ? v : null);
  const job = action.job as Record<string, unknown> | undefined;
  const command = str(action.command) ?? '';
  return (
    str(job?.function) ??
    str(action.function) ??
    str(action.fn) ??
    command.match(/functions\/v1\/([a-z0-9-]+)/)?.[1] ??
    command.match(/select public\.([a-z_]+)/)?.[1] ??
    str(action.table)
  );
}
