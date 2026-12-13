/**
 * Plain-language labels for an automation: what it does and how often.
 *
 * Registry names and descriptions are written by and for engineers (and ~1 in
 * 5 descriptions is the placeholder "Auto-registered from pg_cron"). These
 * helpers derive one short sentence from the slug, target function and area,
 * so a reader sees "Fetches new events from Eventbrite · every 30 min" instead
 * of "ev_fill_eventbrite · source-eventbrite · *\/30 * * * *". Rules run in
 * order; the first match wins. Anything unmatched falls back to the registry
 * description, then to the humanised slug — never to an empty line.
 */
import { classifyDomain, type DomainId, type ProcessAutomation } from './processMapModel';

const NOUN: Record<DomainId, string> = {
  news: 'news articles',
  events: 'events',
  venues: 'venues',
  marketplace: 'shop listings',
  places: 'cities and countries',
  people: 'people profiles',
  tags: 'glossary tags',
  community: 'items',
  system: 'records',
};

const PLACEHOLDER = /^auto-registered|^registered from pg_cron/i;

const titleCase = (s: string) =>
  s
    .split(/[-_ ]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');

/** "event_city_link" → "Event city link" */
export function humanizeSlug(slug: string): string {
  const s = slug.replace(/[_-]+/g, ' ').trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Name of the external source a fetcher reads from. */
function sourceName(a: ProcessAutomation): string | null {
  const t = a.target ?? '';
  if (t.startsWith('source-')) return titleCase(t.slice('source-'.length));
  const m = a.slug.match(/_fill_(.+)$/);
  if (m) return titleCase(m[1]);
  const w = a.slug.match(/^(.+?)_(weekly_sync|sync_continue|scan_continue)$/);
  if (w) return titleCase(w[1]);
  return null;
}

/** What is being cleaned up, from the slug minus the cleanup verb. */
function cleanupObject(slug: string): string {
  const s = slug
    .replace(/(^|_)(purge|prune|retention|cleanup|gc|expired|old)(_|$)/g, '_')
    .replace(/_+/g, ' ')
    .trim();
  return s || 'old';
}

type Rule = [RegExp, (a: ProcessAutomation, n: string) => string];

const RULES: Rule[] = [
  [/drain_normalize/, (_a, n) => `Brings new ${n} into one common format`],
  [/drain_validate|geo_validate/, (_a, n) => `Checks new ${n} against the basic rules`],
  [/drain_dedup/, (_a, n) => `Checks whether new ${n} are already on the site`],
  [/drain_quality/, (_a, n) => `Scores the quality of new ${n}`],
  [/drain_relevance/, (_a, n) => `Checks whether new ${n} are LGBTQ+ relevant`],
  [/drain_review|review_sweep/, (_a, n) => `Decides which new ${n} can go live automatically`],
  [
    /drain_commit|commit_drain|commit_backlog|drain_propagate/,
    (_a, n) => `Publishes approved ${n}`,
  ],
  [/reconcile_committed/, () => 'Marks staging records that are already live'],
  [/auto_reject/, () => 'Rejects staging records nobody reviewed for 60 days'],
  [/(purge|prune|retention|cleanup|_gc$)/, (a) => `Deletes old ${cleanupObject(a.slug)} data`],
  [/reap/, () => 'Cleans up runs that got stuck'],
  [/trust_recompute|trust/, (_a, n) => `Recalculates trust scores of ${n}`],
  [/completeness/, (_a, n) => `Recalculates how complete ${n} are`],
  [/coverage_radar|coverage/, (_a, n) => `Finds gaps in the ${n} coverage`],
  [/liveness/, (_a, n) => `Checks whether ${n} are still on`],
  [/corroboration/, (_a, n) => `Cross-checks ${n} facts between sources`],
  [
    /link_checker|url_checker|validate_links|watched_urls/,
    (_a, n) => `Checks ${n} links for dead pages`,
  ],
  [/existence/, (_a, n) => `Checks whether ${n} still exist`],
  [/autoapprove/, () => 'Approves review items the system is very sure about'],
  [
    /close_unactionable|close_distinct|automatic_resolution/,
    () => 'Closes review items nobody can act on',
  ],
  [/^review_|_review_|autotriage/, (_a, n) => `Pre-sorts open reviews of ${n}`],
  [/dedup|duplicate|plural_merge/, (_a, n) => `Finds and merges duplicate ${n}`],
  [/reindex|^search_|search_term|facet/, () => 'Keeps the site search up to date'],
  [/cluster_news|news_story/, () => 'Groups news articles about the same story'],
  [
    /^email_|welcome|claim_reminders|instruction_mail/,
    (a) =>
      `Sends ${humanizeSlug(a.slug.replace(/^email_|_dispatch.*$/g, '')).toLowerCase()} emails`,
  ],
  [/^push_/, () => 'Sends push notifications'],
  [/dm_digest/, () => 'Sends the direct-message digest'],
  [/bluesky/, () => 'Posts and answers on Bluesky'],
  [/keyword_alerts/, () => 'Sends saved news-search alerts'],
  [/trip_nudges|reminder/, () => 'Sends reminders to members'],
  [/logo/, (_a, n) => `Finds and checks logos for ${n}`],
  [
    /image|imagery|phash|artwork|social_card|commons/,
    (_a, n) => `Finds and processes images for ${n}`,
  ],
  [
    /geocode|geo_address|timezone|centroid|coord|location_completion/,
    (_a, n) => `Adds map coordinates and addresses to ${n}`,
  ],
  [/translate|i18n/, (_a, n) => `Translates ${n}`],
  [/(^|_)tags?(_|$)/, (_a, n) => `Assigns tags to ${n}`],
  [/description/, (_a, n) => `Writes or cleans up descriptions of ${n}`],
  [
    /agentic_enrich|enrich|classify|categoriz|taxonomy|extract/,
    (_a, n) => `Adds missing details to ${n} with AI`,
  ],
  [/_link$|_link_|relink|^link_/, (_a, n) => `Connects ${n} to related records`],
  [/quality/, (_a, n) => `Recalculates quality scores of ${n}`],
  [
    /counts_refresh|_refresh$|recount|snapshot/,
    (a) =>
      `Updates ${humanizeSlug(a.slug.replace(/_(refresh|snapshot)$/, '')).toLowerCase()} figures`,
  ],
  [
    /health|drift|invariant|guard|alerts|audit|accuracy/,
    () => 'Watches for problems and raises alerts',
  ],
];

export function plainWhat(a: ProcessAutomation): string {
  const n = NOUN[classifyDomain(a)];
  const target = a.target ?? '';

  if (
    /^(source-|scrape-|import-)/.test(target) ||
    /_fill_|^source_|weekly_sync$|sync_continue$|scan_continue$/.test(a.slug)
  ) {
    const src = sourceName(a);
    return src ? `Fetches new ${n} from ${src}` : `Fetches new ${n} from external sources`;
  }
  if (/^(pipeline-executor)$/.test(target)) return `Starts the ${n} import pipeline`;
  if (/workflow-dispatcher/.test(target)) return 'Moves every running pipeline one step forward';
  if (/job-runner/.test(target)) return 'Runs queued jobs and records the result';

  for (const [re, fn] of RULES) if (re.test(a.slug)) return fn(a, n);

  const desc = a.description?.trim();
  if (desc && !PLACEHOLDER.test(desc)) {
    const first = desc.split(/(?<=[.!?])\s|:\s/)[0];
    if (first.length <= 110) return first.replace(/\.$/, '');
  }
  return humanizeSlug(a.slug);
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const pad = (n: string) => n.padStart(2, '0');

/** Cron expression → "every 5 min", "daily at 03:15 UTC", … Raw text when unsure. */
export function plainSchedule(expr: string | null | undefined): string | null {
  if (!expr) return null;
  const e = expr.trim();
  const secs = e.match(/^(\d+)\s*seconds?$/i);
  if (secs) return `every ${secs[1]} s`;
  const f = e.split(/\s+/);
  if (f.length !== 5) return e;
  const [min, hour, dom, mon, dow] = f;
  const isNum = (s: string) => /^\d+$/.test(s);
  const step = (s: string) => s.match(/^\*\/(\d+)$/)?.[1] ?? s.match(/^\d+-\d+\/(\d+)$/)?.[1];

  if (dom === '*' && mon === '*' && dow === '*') {
    if (min === '*' && hour === '*') return 'every minute';
    if (step(min) && hour === '*') return `every ${step(min)} min`;
    if (isNum(min) && hour === '*') return `hourly at :${pad(min)}`;
    if (isNum(min) && step(hour)) return `every ${step(hour)} h`;
    if (isNum(min) && isNum(hour)) return `daily at ${pad(hour)}:${pad(min)} UTC`;
    if (isNum(min) && /^\d+(,\d+)+$/.test(hour)) return `${hour.split(',').length}× a day`;
  }
  if (isNum(min) && isNum(hour) && dom === '*' && mon === '*' && isNum(dow))
    return `${DAYS[Number(dow) % 7]}s at ${pad(hour)}:${pad(min)} UTC`;
  if (isNum(min) && isNum(hour) && isNum(dom) && mon === '*' && dow === '*')
    return `monthly on day ${dom}, ${pad(hour)}:${pad(min)} UTC`;
  return e;
}

/** The registry description, unless it is the auto-registration placeholder. */
export function usefulDescription(a: ProcessAutomation): string | null {
  const d = a.description?.trim();
  return d && !PLACEHOLDER.test(d) ? d : null;
}
