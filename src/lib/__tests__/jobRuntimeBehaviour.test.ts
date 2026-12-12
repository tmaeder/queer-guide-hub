/**
 * Behaviour of the job runtime migrations, run verbatim against PGlite.
 *
 * The stubs (fixtures/jobRuntimeStubs.sql) carry production copies of the run
 * row's BEFORE trigger and of admin_automation_effective_command, so these
 * tests exercise the real interaction: a finished job must drive
 * consecutive_failures and auto-pause through the existing trigger, and an
 * enqueue command must never be wrapped as an HTTP dispatcher.
 *
 * The cases share one database and run in order; each states what it relies on.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../../..');
const MIG_A = resolve(ROOT, 'supabase/migrations/99991797004762_job_runtime.sql');
const MIG_B = resolve(ROOT, 'supabase/migrations/99991797004764_job_runtime_event_sources.sql');
const MIG_C = resolve(ROOT, 'supabase/migrations/99991797014272_job_runtime_source_fills.sql');
const MIG_D = resolve(ROOT, 'supabase/migrations/99991797014285_job_runtime_scanners.sql');
const MIG_E = resolve(
  ROOT,
  'supabase/migrations/99991797014286_job_runtime_prideplaces_continue.sql',
);
const MIG_F = resolve(ROOT, 'supabase/migrations/99991797014288_job_runtime_truth_engines.sql');
const MIG_G = resolve(ROOT, 'supabase/migrations/99991797014289_job_runtime_images_logos.sql');
const MIG_H = resolve(ROOT, 'supabase/migrations/99991797014290_job_runtime_news_processing.sql');
const MIG_I = resolve(ROOT, 'supabase/migrations/99991797014291_job_runtime_link_checkers.sql');
const MIG_J = resolve(ROOT, 'supabase/migrations/99991797014292_job_runtime_redirect_service.sql');
const MIG_K = resolve(ROOT, 'supabase/migrations/99991797023709_job_runtime_content_repair.sql');
const MIG_L = resolve(ROOT, 'supabase/migrations/99991797023711_job_runtime_stage_drains.sql');
const MIG_M = resolve(
  ROOT,
  'supabase/migrations/99991797023712_job_runtime_enrichment_workers.sql',
);
const MIG_N = resolve(ROOT, 'supabase/migrations/99991797023713_job_runtime_ops_refreshes.sql');
const MIG_O = resolve(ROOT, 'supabase/migrations/99991797023715_job_runtime_member_messaging.sql');
const MIG_P = resolve(ROOT, 'supabase/migrations/99991797023716_job_runtime_repair_backfills.sql');
const MIG_Q = resolve(ROOT, 'supabase/migrations/99991797023718_job_runtime_dag_engine.sql');
const MIG_R = resolve(ROOT, 'supabase/migrations/99991797022327_job_runtime_fanout_split.sql');
const MIG_S = resolve(ROOT, 'supabase/migrations/99991797022651_job_runtime_review_jev.sql');
const MIG_T = resolve(
  ROOT,
  'supabase/migrations/99991797063165_job_runtime_organisation_description.sql',
);
const MIG_U = resolve(ROOT, 'supabase/migrations/99991797067400_job_runtime_direct_http.sql');
const MIG_V = resolve(ROOT, 'supabase/migrations/99991797067402_job_runtime_review_research.sql');
const MIG_W = resolve(ROOT, 'supabase/migrations/99991797088161_job_runtime_revive_dormant.sql');
const MIG_X = resolve(ROOT, 'supabase/migrations/99991797088162_job_runtime_workflow_starts.sql');
const MIG_Y = resolve(ROOT, 'supabase/migrations/99991797087843_job_runtime_last_edge_jobs.sql');
const MIG_Z = resolve(
  ROOT,
  'supabase/migrations/99991797087845_job_runtime_sql_helper_dispatchers.sql',
);
const STUBS = resolve(__dirname, 'fixtures/jobRuntimeStubs.sql');

let db: PGlite;
/** A JSON row read by known field names; leaves are passed to expect(), Number() or String(). */
interface Row {
  readonly [key: string]: Row;
}
const one = async (q: string, p: unknown[] = []): Promise<Row> =>
  ((await db.query(q, p)).rows[0] ?? {}) as Row;
const all = async (q: string, p: unknown[] = []): Promise<Row[]> =>
  (await db.query(q, p)).rows as Row[];
const enqueue = async (slug: string) =>
  (await one(`select public.job_enqueue_automation($1) id`, [slug])).id;
const claim = (worker = 'w1', limit = 4, cap?: number) =>
  cap == null
    ? all(`select * from public.job_claim($1, $2)`, [worker, limit])
    : all(`select * from public.job_claim($1, $2, $3)`, [worker, limit, cap]);
const runOf = (jobId: unknown) =>
  one(
    `select r.* from public.admin_automation_runs r join public.runtime_jobs j on j.automation_run_id = r.id where j.id = $1`,
    [jobId],
  );
const automation = (slug: string) =>
  one(`select * from public.admin_automations where slug = $1`, [slug]);

function legacyCommand(fn: string, body: string, timeout: number) {
  return commandWithBody(fn, `'${body}'::jsonb`, timeout);
}

/** A legacy command whose body is an arbitrary SQL expression. */
function commandWithBody(fn: string, bodySql: string, timeout: number) {
  return `\n  SELECT net.http_post(\n    url := 'https://x.supabase.co/functions/v1/${fn}',\n    headers := jsonb_build_object('Content-Type','application/json'),\n    body := ${bodySql},\n    timeout_milliseconds := ${timeout}\n  );\n`;
}

/** A backstop drain: the post runs only while the gate allows it. */
function gatedCommand(gate: string, fn: string, body: string, timeout: number) {
  return `DO $backstop$ BEGIN IF ${gate} THEN EXECUTE ' SELECT net.http_post( url := ''https://x.supabase.co/functions/v1/${fn}'', headers := jsonb_build_object(''Content-Type'',''application/json''), body := ''${body}''::jsonb, timeout_milliseconds := ${timeout} ); '; END IF; END $backstop$;`;
}

beforeAll(async () => {
  db = await PGlite.create();
  await db.exec(readFileSync(STUBS, 'utf8'));
  const seeds: [string, string, string][] = [
    [
      'ev_fill_haz_ch',
      'source-haz-ch',
      legacyCommand('source-haz-ch', '{"batch_size":500}', 120000),
    ],
    ['ev_fill_qcal', 'source-qcal', legacyCommand('source-qcal', '{"batch_size":400}', 400000)],
    ['ev_fill_may17', 'source-may17', legacyCommand('source-may17', '{}', 120000)],
    // Drifted: posts to a function the adoption list does not name for it.
    [
      'ev_fill_gay_ch',
      'source-something-else',
      legacyCommand('source-something-else', '{"batch_size":60}', 150000),
    ],
    // Second family (99991797014272).
    [
      'vn_fill_osm',
      'source-osm-venue',
      legacyCommand('source-osm-venue', '{"batch_size":120}', 120000),
    ],
    [
      'source_tripsit',
      'source-tripsit',
      commandWithBody('source-tripsit', "jsonb_build_object('triggered_by', 'cron')", 55000),
    ],
    // A non-literal argument: must be refused, never evaluated.
    [
      'source_aids_ch',
      'source-aids-ch',
      commandWithBody('source-aids-ch', "jsonb_build_object('who', current_user)", 55000),
    ],
    // A literal object followed by more expression: must be refused.
    [
      'source_observance_events',
      'source-observance-events',
      commandWithBody(
        'source-observance-events',
        "jsonb_build_object('a', 'b') || (select jsonb_build_object('n', count(*)) from cron.job)",
        120000,
      ),
    ],
    // Third family (99991797014285): the per-minute scanners.
    [
      'news_fill_rss',
      'source-rss-news',
      legacyCommand('source-rss-news', '{"max_feeds_per_run":1}', 150000),
    ],
    [
      'prideplaces_weekly_sync',
      'source-prideplaces',
      legacyCommand('source-prideplaces', '{"action":"start","batch_size":4}', 115000),
    ],
    // Truth engines (99991797014288).
    [
      'city_qid_gap_link',
      'city-factual-backfill',
      legacyCommand(
        'city-factual-backfill',
        '{"phase":"link","scope":"qid_gap","batch_limit":20}',
        240000,
      ),
    ],
    [
      'city_agentic_enrich',
      'city-agentic-enrich',
      legacyCommand('city-agentic-enrich', '{"batch_limit": 5}', 120000),
    ],
    // Images and logos (99991797014289): two automations share enrich-logos,
    // and one slug carries hyphens.
    [
      'enrich_logos_venues',
      'enrich-logos',
      legacyCommand('enrich-logos', '{"table": "venues", "batch_size": 100}', 250000),
    ],
    [
      'enrich_logos_events',
      'enrich-logos',
      legacyCommand('enrich-logos', '{"table": "events", "batch_size": 100}', 250000),
    ],
    [
      'backfill-cities-images',
      'backfill-cities-images',
      legacyCommand('backfill-cities-images', '{"batch_size":50}', 120000),
    ],
    // News post-processing (99991797014290).
    [
      'news_geo_link_sweep',
      'geo-link-content',
      legacyCommand(
        'geo-link-content',
        '{"content_type":"news_articles","batch":true,"batch_limit":300}',
        60000,
      ),
    ],
    // Link and source checkers (99991797014291): one posts an empty body.
    [
      'refresh_watched_urls',
      'refresh-watched-urls',
      legacyCommand('refresh-watched-urls', '{}', 55000),
    ],
    // Redirect service (99991797014292).
    [
      'redirect_webhooks_dispatch',
      'redirect-webhooks-dispatch',
      legacyCommand('redirect-webhooks-dispatch', '{}', 60000),
    ],
    // Content repair (99991797023709): bodies built from number and boolean
    // literals, one command guarded by `where exists`, one already carrying
    // its run-begin prefix in the registry.
    [
      'event_description_editorial',
      'event-description-cleanup',
      `select net.http_post(url:='https://x.supabase.co/functions/v1/event-description-cleanup', headers:=jsonb_build_object('Content-Type','application/json'), body:=jsonb_build_object('stage','editorial','batch_size',20,'source_repair',true),timeout_milliseconds:=60000) where exists(select 1 from public.admin_automations where slug='event_description_editorial' and enabled);`,
    ],
    [
      'geo_address_drain',
      'backfill-venue-cities',
      "SELECT public.admin_automation_run_begin('geo_address_drain', 1); " +
        commandWithBody(
          'backfill-venue-cities',
          "jsonb_build_object('mode', 'postal', 'batch_size', 5)",
          120000,
        ),
    ],
    // Organisation description cleanup (99991797063165): production's own
    // command shape, multi-line with a `where exists` guard.
    ...(['pending', 'editorial'] as const).map((stage): [string, string, string] => [
      `organisation_description_${stage}`,
      'organisation-description-cleanup',
      `
      select net.http_post(
        url:='https://x.supabase.co/functions/v1/organisation-description-cleanup',
        headers:=jsonb_build_object('Content-Type','application/json'),
        body:=jsonb_build_object('stage','${stage}','batch_size',${stage === 'pending' ? 100 : 20}),timeout_milliseconds:=60000
      ) where exists(select 1 from public.admin_automations where slug='organisation_description_${stage}' and enabled);
    `,
    ]),
    // A function call in a value position: must still be refused.
    [
      'venue_geocode_reverse',
      'backfill-venue-cities',
      commandWithBody(
        'backfill-venue-cities',
        "jsonb_build_object('mode', 'reverse_city', 'batch_size', nullif(40, 0))",
        55000,
      ),
    ],
    // Stage drains (99991797023711): backstops whose post sits inside a gated
    // DO block, with the body written in doubled quotes.
    [
      'news_drain_validate',
      'pipeline-validate',
      gatedCommand(
        "public.ingestion_domain_backstop_allowed('news')",
        'pipeline-validate',
        '{"targetTable":"news_articles","batch_size":300}',
        120000,
      ),
    ],
    [
      'mp_drain_relevance_backlog',
      'marketplace-relevance',
      gatedCommand(
        "public.ingestion_domain_backstop_allowed('marketplace')",
        'marketplace-relevance',
        '{"order":"oldest","daily_cap":4000,"batch_size":40}',
        150000,
      ),
    ],
    // A drain listed as gated whose live command has no gate: must stay on cron.
    [
      'city_drain_dedup',
      'pipeline-deduplicate',
      legacyCommand('pipeline-deduplicate', '{"targetTable":"cities","batch_size":100}', 120000),
    ],
    [
      'pipeline_dlq_consumer',
      'pipeline-dlq-consumer',
      legacyCommand('pipeline-dlq-consumer', '{"limit":50}', 55000),
    ],
    // Enrichment workers (99991797023712): two sweeps share one function.
    [
      'tag_enrichment_sweep',
      'tag-enrichment-sweep',
      commandWithBody(
        'tag-enrichment-sweep',
        "jsonb_build_object('batch_limit', 15, 'cat_limit', 20, 'triggered_by', 'cron')",
        55000,
      ),
    ],
    [
      'tag_prose_pass',
      'tag-enrichment-sweep',
      commandWithBody(
        'tag-enrichment-sweep',
        "jsonb_build_object('mode', 'prose', 'batch_limit', 10, 'triggered_by', 'cron')",
        55000,
      ),
    ],
    // Posts once per table: four calls in one command. The adopt function
    // refuses it; 99991797022327 splits it into one row per table.
    [
      'classify_new_content',
      'backfill-llm-enrich',
      `SELECT net.http_post(url := 'https://x.supabase.co/functions/v1/backfill-llm-enrich', body := jsonb_build_object('target', t, 'batch_size', 10), timeout_milliseconds := 120000) FROM unnest(ARRAY['venues','events','personalities','marketplace']) AS t`,
    ],
    // The same fan-out shape on a row no migration names: stays on cron.
    [
      'fanout_probe',
      'backfill-llm-enrich',
      `SELECT net.http_post(url := 'https://x.supabase.co/functions/v1/backfill-llm-enrich', body := jsonb_build_object('target', t, 'batch_size', 10), timeout_milliseconds := 120000) FROM unnest(ARRAY['venues','events']) AS t`,
    ],
    // Two functions in one statement; 99991797022327 splits it.
    [
      'news_orphan_reclaim',
      'pipeline-enrich-news',
      `SELECT public.automation_http_post(url := 'https://x.supabase.co/functions/v1/pipeline-enrich-news', body := '{"batch_size":20,"concurrency":4}'::jsonb, timeout_milliseconds := 60000), public.automation_http_post(url := 'https://x.supabase.co/functions/v1/pipeline-quality-enhance', body := '{"batch_size":24,"concurrency":6}'::jsonb, timeout_milliseconds := 170000);`,
    ],
    // Ops refreshes (99991797023713).
    [
      'shared_mobility_refresh',
      'shared-mobility-refresh',
      commandWithBody(
        'shared-mobility-refresh',
        "jsonb_build_object('triggered_by', 'cron')",
        50000,
      ),
    ],
    // Member messaging (99991797023715): two push jobs share one function.
    [
      'push_realtime',
      'push-dispatcher',
      legacyCommand('push-dispatcher', '{"kind":"realtime"}', 60000),
    ],
    [
      'push_doc_expiry',
      'push-dispatcher',
      legacyCommand('push-dispatcher', '{"kind": "doc_expiry"}', 60000),
    ],
    // Repair and backfill (99991797023716): two outxout jobs share a function.
    [
      'outxout_official_dates_continue',
      'outxout-official-dates',
      legacyCommand('outxout-official-dates', '{"mode":"resume"}', 120000),
    ],
    [
      'outxout_official_dates_weekly',
      'outxout-official-dates',
      legacyCommand('outxout-official-dates', '{"mode":"weekly"}', 120000),
    ],
    [
      'logo_quality_repair',
      'logo-quality-repair',
      commandWithBody(
        'logo-quality-repair',
        "jsonb_build_object('table','all','batch_size',4,'source_repair',true)",
        250000,
      ),
    ],
    // DAG engine (99991797023718): the sole stepper for every pipeline.
    [
      'workflow_dispatcher_1min',
      'workflow-dispatcher',
      legacyCommand('workflow-dispatcher', '{"action":"dispatch"}', 55000),
    ],
    // review_jev (99991797022651): the run id rode in the body from a DO block.
    [
      'review_jev',
      'review-automation',
      `do $dispatch$declare v_run_id bigint;begin select 1 into v_run_id; if v_run_id is not null then perform public.automation_http_post(url:='https://x.supabase.co/functions/v1/review-automation', body:=jsonb_build_object('batch',8,'dry_run',false,'run_id',v_run_id),timeout_milliseconds:=240000); end if;end $dispatch$;`,
    ],
    // Posts once per running scan row with a per-row body (99991797014286).
    [
      'prideplaces_scan_continue',
      'source-prideplaces',
      `select net.http_post(url := 'https://x.supabase.co/functions/v1/source-prideplaces', body := jsonb_build_object('action','continue','run_id',r.id), timeout_milliseconds := 115000) from public.prideplaces_scan_runs r where r.status = 'running'`,
    ],
  ];
  for (const [slug, , cmd] of seeds) {
    const jobname = slug.replace(/_/g, '-');
    await db.query(
      `insert into public.admin_automations (slug, name, enabled, schedule, action)
       values ($1, $1, true, '25 2 * * *', jsonb_build_object('type','cron','jobname',$2::text,'command',$3::text))`,
      [slug, jobname, cmd],
    );
    await db.query(
      `select cron.schedule($1, '25 2 * * *', public.admin_automation_effective_command($2, $3))`,
      [jobname, slug, cmd],
    );
  }
  // Edge rows (99991797067400): action.type 'edge', no action.command, and an
  // unwrapped raw post in cron.job, as production stores them.
  const edgeSeeds: [string, string, string][] = [
    [
      'amenity_truth_backfill',
      'amenity-truth-backfill',
      legacyCommand(
        'amenity-truth-backfill',
        '{"sources":["extract","llm"],"batch_limit":30,"daily_cap":200,"only_fillable":true}',
        110000,
      ),
    ],
    [
      'feedback_auto_dispatch',
      'feedback-auto-dispatch',
      commandWithBody('feedback-auto-dispatch', "jsonb_build_object('limit', 5)", 30000),
    ],
    // A body the adopt function refuses: the copied command must be removed.
    [
      'worldbank_population_refresh',
      'enrich-worldbank-population',
      commandWithBody(
        'enrich-worldbank-population',
        "jsonb_build_object('since', now()::text)",
        120000,
      ),
    ],
    // Deliberately left on cron: must stay untouched.
    [
      'marketplace_translate_titles',
      'marketplace-translate',
      commandWithBody('marketplace-translate', "jsonb_build_object('limit',250)", 60000),
    ],
  ];
  for (const [slug, fn, cmd] of edgeSeeds) {
    await db.query(
      `insert into public.admin_automations (slug, name, enabled, schedule, action)
       values ($1, $1, true, '8 */3 * * *', jsonb_build_object('type','edge','fn',$2::text,'jobname',$1::text))`,
      [slug, fn],
    );
    await db.query(`select cron.schedule($1, '8 */3 * * *', $2)`, [slug, cmd]);
  }
  // Review workers (99991797067402): type 'cron' rows with no action.command,
  // the DO-block dispatch living only in cron.job.
  const reviewSeeds: [string, string][] = [
    [
      'review_research',
      `do $dispatch$ declare v_run_id bigint; begin v_run_id:=public.admin_automation_run_begin('review_research',1); perform public.automation_http_post(url:='https://x.supabase.co/functions/v1/review-research',headers:=jsonb_build_object('Content-Type','application/json'),body:=jsonb_build_object('batch',4,'run_id',v_run_id),timeout_milliseconds:=240000); end $dispatch$;`,
    ],
    [
      'review_city_identity',
      `do $dispatch$ declare v_run_id bigint; begin v_run_id:=public.admin_automation_run_begin('review_city_identity',1); perform public.automation_http_post(url:='https://x.supabase.co/functions/v1/review-city-identity',headers:=jsonb_build_object('Content-Type','application/json'),body:=jsonb_build_object('batch',12,'resolve',3),timeout_milliseconds:=240000); end $dispatch$;`,
    ],
  ];
  for (const [slug, cmd] of reviewSeeds) {
    await db.query(
      `insert into public.admin_automations (slug, name, enabled, schedule, action)
       values ($1, $1, true, '2-59/5 * * * *', jsonb_build_object('type','cron','jobname',$1::text))`,
      [slug],
    );
    await db.query(`select cron.schedule($1, '2-59/5 * * * *', $2)`, [slug, cmd]);
  }
  // Last edge jobs (99991797087843): the news keyword alert stub.
  await db.query(
    `insert into public.admin_automations (slug, name, enabled, schedule, action)
     values ('news_keyword_alerts_daily', 'news_keyword_alerts_daily', true, '0 7 * * *',
             '{"type":"edge","jobname":"news_keyword_alerts_daily"}')`,
  );
  await db.query(`select cron.schedule('news_keyword_alerts_daily', '0 7 * * *', $1)`, [
    `SELECT net.http_post( url := 'https://x.supabase.co/functions/v1/news-keyword-alerts', headers := jsonb_build_object('Content-Type','application/json'), body := '{"frequency":"daily"}'::jsonb, timeout_milliseconds := 55000 );`,
  ]);
  // SQL helper dispatchers (99991797087845): the cron calls a helper that
  // posts, in production's three registry shapes.
  for (const [slug, jobname, action, cmd] of [
    [
      'social_card_refresh',
      'social_card_refresh',
      '{"type":"run_function","jobname":"social_card_refresh","function":"run_social_card_refresh"}',
      ' select public.run_social_card_refresh(); ',
    ],
    [
      'marketplace_image_optimize',
      'marketplace-image-optimize',
      '{"type":"cron","command":"SELECT public.dispatch_marketplace_image_optimizer();","jobname":"marketplace-image-optimize"}',
      'SELECT public.dispatch_marketplace_image_optimizer();',
    ],
    // Its helper does not exist here: must be left alone.
    [
      'marketplace_tag_backfill',
      'marketplace_tag_backfill',
      '{"fn":"run_marketplace_tag_backfill","type":"rpc","jobname":"marketplace_tag_backfill"}',
      'SELECT public.run_marketplace_tag_backfill();',
    ],
  ] as const) {
    await db.query(
      `insert into public.admin_automations (slug, name, enabled, schedule, action)
       values ($1, $1, true, '*/2 * * * *', $2::jsonb)`,
      [slug, action],
    );
    await db.query(`select cron.schedule($1, '*/2 * * * *', $2)`, [jobname, cmd]);
  }
  // Revived dormant jobs (99991797088161): edge rows, raw cron posts.
  for (const [slug, cmd] of [
    [
      'venue_relevance_backfill',
      `select net.http_post( url := 'https://x.supabase.co/functions/v1/classify-relevance-backfill', headers := jsonb_build_object('Content-Type','application/json'), body := '{"entity_type":"venue","batch_size":50}'::jsonb, timeout_milliseconds := 120000);`,
    ],
    [
      'marketplace_relevance_rescore_weekly',
      `SELECT net.http_post(url := 'https://x.supabase.co/functions/v1/marketplace-relevance-rescore', headers := jsonb_build_object('Content-Type','application/json'), body := jsonb_build_object('limit',150,'rescore_before',(now()-interval '30 days')::text));`,
    ],
  ] as const) {
    await db.query(
      `insert into public.admin_automations (slug, name, enabled, schedule, action)
       values ($1, $1, true, '20 2 * * *', jsonb_build_object('type','edge','jobname',$1::text))`,
      [slug],
    );
    await db.query(`select cron.schedule($1, '20 2 * * *', $2)`, [slug, cmd]);
  }
  // Workflow starts (99991797088162): type 'cron' rows whose cron calls
  // enqueue_workflow, and the workflow registry they name.
  await db.query(
    `insert into public.workflow_definitions (name, edge_function, default_payload, max_concurrency, timeout_seconds) values
       ('news-pipeline', 'pipeline-executor', '{"action":"start","automated":true,"pipeline_name":"news-ingestion"}', 2, 300),
       ('marketplace-fx-sync', 'marketplace-fx-sync', '{}', 1, 120),
       ('geo-link-content', 'renamed-function', '{}', 3, 120)`,
  );
  for (const [slug, jobname, wf, payload] of [
    ['wf_news_pipeline', 'wf-news-pipeline', 'news-pipeline', `'{"automated": true}'::jsonb`],
    ['wf_marketplace_fx_sync', 'wf-marketplace-fx-sync', 'marketplace-fx-sync', `'{}'::jsonb`],
    [
      'wf_geo_link_content',
      'wf-geo-link-content',
      'geo-link-content',
      `'{"batch_all": true, "batch_limit": 200}'::jsonb`,
    ],
  ] as const) {
    const cmd = `SELECT public.admin_automation_run_begin('${slug}', 1); SELECT public.enqueue_workflow('${wf}', ${payload});`;
    await db.query(
      `insert into public.admin_automations (slug, name, enabled, schedule, action)
       values ($1, $1, true, '0 * * * *', jsonb_build_object('type','cron','jobname',$2::text))`,
      [slug, jobname],
    );
    await db.query(`select cron.schedule($1, '0 * * * *', $2)`, [jobname, cmd]);
  }
  const a = readFileSync(MIG_A, 'utf8');
  const b = readFileSync(MIG_B, 'utf8');
  const c = readFileSync(MIG_C, 'utf8');
  const d = readFileSync(MIG_D, 'utf8');
  const e = readFileSync(MIG_E, 'utf8');
  const f = readFileSync(MIG_F, 'utf8');
  const g = readFileSync(MIG_G, 'utf8');
  const h = readFileSync(MIG_H, 'utf8');
  const i = readFileSync(MIG_I, 'utf8');
  const j = readFileSync(MIG_J, 'utf8');
  const k = readFileSync(MIG_K, 'utf8');
  const l = readFileSync(MIG_L, 'utf8');
  const m = readFileSync(MIG_M, 'utf8');
  const n = readFileSync(MIG_N, 'utf8');
  const o = readFileSync(MIG_O, 'utf8');
  const pp = readFileSync(MIG_P, 'utf8');
  const q = readFileSync(MIG_Q, 'utf8');
  const rr = readFileSync(MIG_R, 'utf8');
  const ss = readFileSync(MIG_S, 'utf8');
  const tt = readFileSync(MIG_T, 'utf8');
  const uu = readFileSync(MIG_U, 'utf8');
  const vv = readFileSync(MIG_V, 'utf8');
  const ww = readFileSync(MIG_W, 'utf8');
  const xx = readFileSync(MIG_X, 'utf8');
  const yy = readFileSync(MIG_Y, 'utf8');
  const zz = readFileSync(MIG_Z, 'utf8');
  await db.query(
    `update public.admin_automations set conditions = '{"voice":"compact"}' where slug = 'city_agentic_enrich'`,
  );
  await db.exec(a);
  await db.exec(b);
  await db.exec(c);
  await db.exec(d);
  await db.exec(e);
  await db.exec(f);
  await db.exec(g);
  await db.exec(h);
  await db.exec(i);
  await db.exec(j);
  await db.exec(k);
  await db.exec(l);
  await db.exec(m);
  await db.exec(n);
  await db.exec(o);
  await db.exec(pp);
  await db.exec(q);
  await db.exec(rr);
  await db.exec(ss);
  await db.exec(tt);
  await db.exec(uu);
  await db.exec(vv);
  await db.exec(yy);
  await db.exec(zz);
  await db.exec(ww);
  await db.exec(xx);
  // Applied twice on purpose: a migration must compose with itself.
  await db.exec(a);
  await db.exec(b);
  await db.exec(c);
  await db.exec(d);
  await db.exec(e);
  await db.exec(f);
  await db.exec(g);
  await db.exec(h);
  await db.exec(i);
  await db.exec(j);
  await db.exec(k);
  await db.exec(l);
  await db.exec(m);
  await db.exec(n);
  await db.exec(o);
  await db.exec(pp);
  await db.exec(q);
  await db.exec(rr);
  await db.exec(ss);
  await db.exec(tt);
  await db.exec(uu);
  await db.exec(vv);
  await db.exec(yy);
  await db.exec(zz);
  await db.exec(ww);
  await db.exec(xx);
}, 60_000);

afterAll(async () => {
  await db?.close();
});

describe('adoption', () => {
  it('derives the job spec from the live command and keeps it for rollback', async () => {
    const a = await automation('ev_fill_haz_ch');
    expect(a.action.job).toEqual({
      kind: 'invoke_function',
      function: 'source-haz-ch',
      body: { batch_size: 500 },
      timeout_ms: 120000,
    });
    expect(a.action.legacy_command).toContain('net.http_post');
    expect(a.action.command).toBe("select public.job_enqueue_automation('ev_fill_haz_ch')");
    const cron = await one(`select command from cron.job where jobname = 'ev-fill-haz-ch'`);
    expect(cron.command).toBe(a.action.command);
  });

  it('skips a command that does not post to the named function', async () => {
    expect('job' in (await automation('ev_fill_gay_ch')).action).toBe(false);
  });

  it('adopts a source fill whose body is jsonb_build_object over literals', async () => {
    const a = await automation('source_tripsit');
    expect(a.action.job).toEqual({
      kind: 'invoke_function',
      function: 'source-tripsit',
      body: { triggered_by: 'cron' },
      timeout_ms: 55000,
    });
    const cron = await one(`select command from cron.job where jobname = 'source-tripsit'`);
    expect(cron.command).toBe("select public.job_enqueue_automation('source_tripsit')");
    expect((await automation('vn_fill_osm')).action.job.body).toEqual({ batch_size: 120 });
  });

  it('refuses a body expression that is not literals only', async () => {
    for (const slug of ['source_aids_ch', 'source_observance_events']) {
      const a = await automation(slug);
      expect('job' in a.action).toBe(false);
      expect(a.action.command).toContain('net.http_post');
    }
  });

  it('adopts the per-minute scanner ahead of the default priority', async () => {
    const a = await automation('news_fill_rss');
    expect(a.action.job).toEqual({
      kind: 'invoke_function',
      function: 'source-rss-news',
      body: { max_feeds_per_run: 1 },
      timeout_ms: 150000,
      priority: 10,
    });
    const weekly = await automation('prideplaces_weekly_sync');
    expect(weekly.action.job.body).toEqual({ action: 'start', batch_size: 4 });
    expect('priority' in weekly.action.job).toBe(false);
  });

  it('adopts the prideplaces continuation with a per-firing body', async () => {
    const a = await automation('prideplaces_scan_continue');
    expect(a.action.job).toEqual({
      kind: 'invoke_function',
      function: 'source-prideplaces',
      body: { action: 'continue', batch_size: 4 },
      body_fn: 'job_body_prideplaces_continue',
      timeout_ms: 115000,
    });
    expect(a.action.legacy_command).toContain('prideplaces_scan_runs');
    const cron = await one(
      `select command from cron.job where jobname = 'prideplaces-scan-continue'`,
    );
    expect(cron.command).toBe("select public.job_enqueue_automation('prideplaces_scan_continue')");
  });

  it('enqueues nothing while no scan is waiting, and the oldest free scan when one is', async () => {
    const runs = async () =>
      Number(
        (
          await one(
            `select count(*) n from public.admin_automation_runs where automation_slug = 'prideplaces_scan_continue'`,
          )
        ).n,
      );
    const before = await runs();
    expect(await enqueue('prideplaces_scan_continue')).toBeNull();
    await db.query(`insert into public.prideplaces_scan_runs (id, status, lease_until, created_at) values
      ('00000000-0000-4000-8000-000000000001', 'running', now() + interval '5 minutes', now() - interval '2 hours'),
      ('00000000-0000-4000-8000-000000000002', 'running', null, now() - interval '1 hour'),
      ('00000000-0000-4000-8000-000000000003', 'running', now() - interval '1 minute', now()),
      ('00000000-0000-4000-8000-000000000004', 'completed', null, now() - interval '3 hours')`);
    const id = await enqueue('prideplaces_scan_continue');
    expect(id).not.toBeNull();
    const job = await one(`select payload from public.runtime_jobs where id = $1`, [id]);
    expect(job.payload.body).toEqual({
      action: 'continue',
      batch_size: 4,
      run_id: '00000000-0000-4000-8000-000000000002',
    });
    expect(await runs()).toBe(before + 1);
    await db.query(
      `delete from public.admin_automation_runs where id = (select automation_run_id from public.runtime_jobs where id = $1)`,
      [id],
    );
    await db.query(`delete from public.runtime_jobs where id = $1`, [id]);
    await db.query(`delete from public.prideplaces_scan_runs`);
  });

  it('adopts the truth engines and keeps the voice lever', async () => {
    const qid = await automation('city_qid_gap_link');
    expect(qid.action.job).toEqual({
      kind: 'invoke_function',
      function: 'city-factual-backfill',
      body: { phase: 'link', scope: 'qid_gap', batch_limit: 20 },
      timeout_ms: 240000,
    });
    const city = await automation('city_agentic_enrich');
    expect(city.action.job.function).toBe('city-agentic-enrich');
    // The voice lever lives in conditions and survives adoption.
    expect(city.conditions).toEqual({ voice: 'compact' });
  });

  it('adopts the image and logo jobs, keeping each body apart on a shared function', async () => {
    const venues = await automation('enrich_logos_venues');
    const events = await automation('enrich_logos_events');
    expect(venues.action.job.function).toBe('enrich-logos');
    expect(venues.action.job.body).toEqual({ table: 'venues', batch_size: 100 });
    expect(events.action.job.body).toEqual({ table: 'events', batch_size: 100 });
    const cities = await automation('backfill-cities-images');
    expect(cities.action.command).toBe(
      "select public.job_enqueue_automation('backfill-cities-images')",
    );
    // One open job per automation, not per function: both logo jobs can be open at once.
    const v = await enqueue('enrich_logos_venues');
    const e = await enqueue('enrich_logos_events');
    expect(v).not.toBeNull();
    expect(e).not.toBeNull();
    for (const id of [v, e]) {
      await db.query(
        `delete from public.admin_automation_runs where id = (select automation_run_id from public.runtime_jobs where id = $1)`,
        [id],
      );
      await db.query(`delete from public.runtime_jobs where id = $1`, [id]);
    }
  });

  it('adopts the news post-processing jobs', async () => {
    expect((await automation('news_geo_link_sweep')).action.job).toEqual({
      kind: 'invoke_function',
      function: 'geo-link-content',
      body: { content_type: 'news_articles', batch: true, batch_limit: 300 },
      timeout_ms: 60000,
    });
  });

  it('adopts a checker whose body is an empty object', async () => {
    expect((await automation('refresh_watched_urls')).action.job).toEqual({
      kind: 'invoke_function',
      function: 'refresh-watched-urls',
      body: {},
      timeout_ms: 55000,
    });
  });

  it('adopts the redirect service jobs', async () => {
    const a = await automation('redirect_webhooks_dispatch');
    expect(a.action.job).toEqual({
      kind: 'invoke_function',
      function: 'redirect-webhooks-dispatch',
      body: {},
      timeout_ms: 60000,
    });
    const cron = await one(
      `select command from cron.job where jobname = 'redirect-webhooks-dispatch'`,
    );
    expect(cron.command).toBe(a.action.command);
  });

  it('keeps number and boolean literals typed in a content repair body', async () => {
    const a = await automation('event_description_editorial');
    expect(a.action.job).toEqual({
      kind: 'invoke_function',
      function: 'event-description-cleanup',
      body: { stage: 'editorial', batch_size: 20, source_repair: true },
      timeout_ms: 60000,
    });
    expect(a.action.legacy_command).toContain('where exists');
    const geo = await automation('geo_address_drain');
    expect(geo.action.job.body).toEqual({ mode: 'postal', batch_size: 5 });
    expect(geo.action.command).toBe("select public.job_enqueue_automation('geo_address_drain')");
  });

  it('adopts both organisation description stages with their own bodies', async () => {
    for (const [stage, batch] of [
      ['pending', 100],
      ['editorial', 20],
    ] as const) {
      const a = await automation(`organisation_description_${stage}`);
      expect(a.action.job).toEqual({
        kind: 'invoke_function',
        function: 'organisation-description-cleanup',
        body: { stage, batch_size: batch },
        timeout_ms: 60000,
      });
      expect(a.action.command).toBe(
        `select public.job_enqueue_automation('organisation_description_${stage}')`,
      );
      expect(a.action.legacy_command).toContain('where exists');
    }
  });

  it('adopts an edge row whose call lived only in cron.job', async () => {
    const a = await automation('amenity_truth_backfill');
    expect(a.action.type).toBe('edge');
    expect(a.action.job).toEqual({
      kind: 'invoke_function',
      function: 'amenity-truth-backfill',
      body: { sources: ['extract', 'llm'], batch_limit: 30, daily_cap: 200, only_fillable: true },
      timeout_ms: 110000,
    });
    expect(a.action.legacy_command).toContain('/functions/v1/amenity-truth-backfill');
    expect(a.action.command).toBe("select public.job_enqueue_automation('amenity_truth_backfill')");
    const cron = await one(`select command from cron.job where jobname = 'amenity_truth_backfill'`);
    expect(cron.command).toBe(a.action.command);
    const f = await automation('feedback_auto_dispatch');
    expect(f.action.job.body).toEqual({ limit: 5 });
  });

  it('leaves a skipped edge row exactly as it was', async () => {
    const w = await automation('worldbank_population_refresh');
    expect(w.action).toEqual({
      type: 'edge',
      fn: 'enrich-worldbank-population',
      jobname: 'worldbank_population_refresh',
    });
    const t = await automation('marketplace_translate_titles');
    expect('command' in t.action || 'job' in t.action).toBe(false);
    const cron = await one(
      `select command from cron.job where jobname = 'marketplace_translate_titles'`,
    );
    expect(cron.command).toContain('net.http_post');
  });

  it('adopts the review workers without a run_id in the body', async () => {
    for (const [slug, fn, body] of [
      ['review_research', 'review-research', { batch: 4 }],
      ['review_city_identity', 'review-city-identity', { batch: 12, resolve: 3 }],
    ] as const) {
      const a = await automation(slug);
      expect(a.action.job).toEqual({
        kind: 'invoke_function',
        function: fn,
        body,
        timeout_ms: 240000,
      });
      expect(a.action.legacy_command).toContain(`/functions/v1/${fn}'`);
      expect(a.action.command).toBe(`select public.job_enqueue_automation('${slug}')`);
      const cron = await one(`select command from cron.job where jobname = $1`, [slug]);
      expect(cron.command).toBe(a.action.command);
    }
  });

  it('adopts helper dispatchers from the helper body, gated where the helper was', async () => {
    const s = await automation('social_card_refresh');
    expect(s.action.job).toEqual({
      kind: 'invoke_function',
      function: 'social-card-refresh',
      body: { mode: 'both', batch: 40 },
      timeout_ms: 120000,
    });
    expect(s.action.legacy_command).toContain('run_social_card_refresh(');
    expect(
      (await one(`select command from cron.job where jobname = 'social_card_refresh'`)).command,
    ).toBe("select public.job_enqueue_automation('social_card_refresh')");

    const o = await automation('marketplace_image_optimize');
    expect(o.action.job.body_fn).toBe('job_body_marketplace_image_optimize');
    expect(o.action.job.body).toEqual({ batch_size: 30, entity_type: 'marketplace_listing' });
    // Nothing waits: no job and no run row.
    expect(await enqueue('marketplace_image_optimize')).toBeNull();
    await db.query(
      `with a as (insert into public.image_assets (status, optimization_status)
                  values ('active', 'pending') returning id)
       insert into public.image_asset_links (asset_id, entity_type)
       select id, 'marketplace_listing' from a`,
    );
    const jobId = await enqueue('marketplace_image_optimize');
    expect(jobId).not.toBeNull();
    await db.query(`delete from public.runtime_jobs where id = $1`, [jobId]);
    await db.query(`delete from public.image_asset_links`);
    await db.query(`delete from public.image_assets`);

    // The helper is missing, so the post cannot be verified: left on cron.
    const t = await automation('marketplace_tag_backfill');
    expect('job' in t.action).toBe(false);
  });

  it('adopts the news keyword alert stub and leaves an unexpected command alone', async () => {
    const n = await automation('news_keyword_alerts_daily');
    expect(n.action.job).toEqual({
      kind: 'invoke_function',
      function: 'news-keyword-alerts',
      body: { frequency: 'daily' },
      timeout_ms: 55000,
    });
    // This seed's translate command lacks source_type, so it is not the
    // expected dispatch and stays on cron.
    const t = await automation('marketplace_translate_titles');
    expect('job' in t.action).toBe(false);
  });

  it('revives a dormant job with a per-enqueue body', async () => {
    const v = await automation('venue_relevance_backfill');
    expect(v.action.job).toEqual({
      kind: 'invoke_function',
      function: 'classify-relevance-backfill',
      body: { entity_type: 'venue', batch_size: 50 },
      timeout_ms: 240000,
    });
    const r = await automation('marketplace_relevance_rescore_weekly');
    expect(r.action.job.body).toEqual({ limit: 150 });
    expect(r.action.job.body_fn).toBe('job_body_marketplace_rescore_before');
    const jobId = await enqueue('marketplace_relevance_rescore_weekly');
    const job = await one(`select payload from public.runtime_jobs where id = $1`, [jobId]);
    expect(job.payload.body.limit).toBe(150);
    const before = Date.parse(String(job.payload.body.rescore_before));
    expect(Date.now() - before).toBeGreaterThan(29 * 86400000);
    expect(Date.now() - before).toBeLessThan(31 * 86400000);
    await db.query(`delete from public.runtime_jobs where id = $1`, [jobId]);
  });

  it('adopts a workflow start with its workflow and current function', async () => {
    const a = await automation('wf_news_pipeline');
    expect(a.action.job).toEqual({
      kind: 'invoke_function',
      function: 'pipeline-executor',
      workflow: 'news-pipeline',
      body: { automated: true },
      timeout_ms: 300000,
    });
    expect(a.action.legacy_command).toContain("enqueue_workflow('news-pipeline'");
    const cron = await one(`select command from cron.job where jobname = 'wf-news-pipeline'`);
    expect(cron.command).toBe("select public.job_enqueue_automation('wf_news_pipeline')");
    // The workflow now calls another function: refused, left on cron.
    const g = await automation('wf_geo_link_content');
    expect('job' in g.action).toBe(false);
  });

  it('still refuses a function call in a value position', async () => {
    const a = await automation('venue_geocode_reverse');
    expect('job' in a.action).toBe(false);
    expect(a.action.command).toContain('nullif(40, 0)');
  });

  it('adopts a backstop drain with its gate as the body_fn', async () => {
    const a = await automation('news_drain_validate');
    expect(a.action.job).toEqual({
      kind: 'invoke_function',
      function: 'pipeline-validate',
      body: { targetTable: 'news_articles', batch_size: 300 },
      body_fn: 'job_body_backstop_news',
      timeout_ms: 120000,
    });
    expect(a.action.legacy_command).toContain('ingestion_domain_backstop_allowed');
    const mp = await automation('mp_drain_relevance_backlog');
    expect(mp.action.job.body_fn).toBe('job_body_backstop_marketplace');
    expect(mp.action.job.timeout_ms).toBe(150000);
  });

  it('enqueues a backstop drain only while its gate is open', async () => {
    const runs = async () =>
      Number(
        (
          await one(
            `select count(*) n from public.admin_automation_runs r join public.admin_automations a on a.id = r.automation_id where a.slug = 'news_drain_validate'`,
          )
        ).n,
      );
    const before = await runs();
    await db.query(`insert into public.test_backstop_closed values ('news')`);
    expect(await enqueue('news_drain_validate')).toBeNull();
    expect(await runs()).toBe(before);
    await db.query(`delete from public.test_backstop_closed where domain = 'news'`);
    const id = await enqueue('news_drain_validate');
    expect(id).not.toBeNull();
    const job = await one(`select payload from public.runtime_jobs where id = $1`, [id]);
    expect(job.payload.body).toEqual({ targetTable: 'news_articles', batch_size: 300 });
    expect(await runs()).toBe(before + 1);
    await db.query(`delete from public.runtime_jobs where id = $1`, [id]);
  });

  it('leaves a listed drain on cron when its live command has no gate', async () => {
    const a = await automation('city_drain_dedup');
    expect('job' in a.action).toBe(false);
  });

  it('adopts the dead-letter consumer through the generic path', async () => {
    expect((await automation('pipeline_dlq_consumer')).action.job).toEqual({
      kind: 'invoke_function',
      function: 'pipeline-dlq-consumer',
      body: { limit: 50 },
      timeout_ms: 55000,
    });
  });

  it('keeps the two tag sweeps apart on one function', async () => {
    const fill = await automation('tag_enrichment_sweep');
    const prose = await automation('tag_prose_pass');
    expect(fill.action.job).toEqual({
      kind: 'invoke_function',
      function: 'tag-enrichment-sweep',
      body: { batch_limit: 15, cat_limit: 20, triggered_by: 'cron' },
      timeout_ms: 55000,
    });
    expect(prose.action.job.body).toEqual({ mode: 'prose', batch_limit: 10, triggered_by: 'cron' });
    const a = await enqueue('tag_enrichment_sweep');
    const b = await enqueue('tag_prose_pass');
    expect(a).not.toBeNull();
    expect(b).not.toBeNull();
    expect(a).not.toBe(b);
    await db.query(`delete from public.runtime_jobs where id in ($1, $2)`, [a, b]);
  });

  it('refuses a command that posts once per table', async () => {
    const r = await one(
      `select public.job_runtime_adopt_invoke_automation('fanout_probe', 'backfill-llm-enrich') out`,
    );
    expect(r.out).toBe('skipped: body is not a literal jsonb');
    expect('job' in (await automation('fanout_probe')).action).toBe(false);
  });

  it('splits the per-table classify fan-out into one job per table', async () => {
    const parent = await automation('classify_new_content');
    expect(parent.action.job.body).toEqual({ target: 'venues', batch_size: 10 });
    expect(parent.action.legacy_command).toContain('unnest(ARRAY');
    for (const target of ['events', 'personalities', 'marketplace']) {
      const part = await automation(`classify_new_content_${target}`);
      expect(part.schedule).toBe(parent.schedule);
      expect(part.action.job).toEqual({
        kind: 'invoke_function',
        function: 'backfill-llm-enrich',
        body: { target, batch_size: 10 },
        timeout_ms: 120000,
      });
      const cron = await one(`select command from cron.job where jobname = $1`, [
        `classify-new-content-${target}`,
      ]);
      expect(cron.command).toBe(part.action.command);
    }
  });

  it('splits the two-function news reclaim into two jobs', async () => {
    const enrich = await automation('news_orphan_reclaim');
    expect(enrich.action.job).toEqual({
      kind: 'invoke_function',
      function: 'pipeline-enrich-news',
      body: { batch_size: 20, concurrency: 4 },
      timeout_ms: 60000,
    });
    const quality = await automation('news_quality_reclaim');
    expect(quality.schedule).toBe(enrich.schedule);
    expect(quality.action.job).toEqual({
      kind: 'invoke_function',
      function: 'pipeline-quality-enhance',
      body: { batch_size: 24, concurrency: 6 },
      timeout_ms: 170000,
    });
  });

  it('refuses a half-split: a parent on the runtime without its parts', async () => {
    const mig = readFileSync(
      resolve(ROOT, 'supabase/migrations/99991797022327_job_runtime_fanout_split.sql'),
      'utf8',
    );
    const verify = mig.slice(mig.indexOf('do $verify$'));
    await db.query(`delete from public.admin_automations where slug = 'news_quality_reclaim'`);
    await expect(db.exec(verify)).rejects.toThrow(/P2 failed: news_orphan_reclaim/);
    // Put it back by re-running the split: the parent is on the runtime, so the
    // split refuses to redo it, and the row has to be restored by hand.
    await db.query(
      `insert into public.admin_automations (slug, name, enabled, schedule, action)
       select 'news_quality_reclaim', 'news_quality_reclaim', true, schedule,
         jsonb_build_object('type','cron','jobname','news_quality_reclaim',
           'command','select public.job_enqueue_automation(''news_quality_reclaim'')',
           'job', jsonb_build_object('kind','invoke_function','function','pipeline-quality-enhance',
             'body','{"batch_size":24,"concurrency":6}'::jsonb,'timeout_ms',170000))
       from public.admin_automations where slug = 'news_orphan_reclaim'`,
    );
    await db.exec(verify);
  });

  it('adopts an ops refresh', async () => {
    expect((await automation('shared_mobility_refresh')).action.job).toEqual({
      kind: 'invoke_function',
      function: 'shared-mobility-refresh',
      body: { triggered_by: 'cron' },
      timeout_ms: 50000,
    });
  });

  it('runs a messaging job at most once', async () => {
    const rt = await automation('push_realtime');
    expect(rt.action.job.body).toEqual({ kind: 'realtime' });
    expect('max_attempts' in rt.action.job).toBe(false);
    expect((await automation('push_doc_expiry')).action.job.body).toEqual({ kind: 'doc_expiry' });
    const id = await enqueue('push_realtime');
    const job = await one(`select max_attempts from public.runtime_jobs where id = $1`, [id]);
    expect(Number(job.max_attempts)).toBe(1);
    // A second firing while the first is open is skipped, never a second send.
    expect(await enqueue('push_realtime')).toBeNull();
    await db.query(`delete from public.runtime_jobs where id = $1`, [id]);
  });

  it('adopts the repair and backfill workers with their own bodies', async () => {
    expect((await automation('outxout_official_dates_continue')).action.job.body).toEqual({
      mode: 'resume',
    });
    expect((await automation('outxout_official_dates_weekly')).action.job.body).toEqual({
      mode: 'weekly',
    });
    expect((await automation('logo_quality_repair')).action.job).toEqual({
      kind: 'invoke_function',
      function: 'logo-quality-repair',
      body: { table: 'all', batch_size: 4, source_repair: true },
      timeout_ms: 250000,
    });
  });

  it('runs the DAG dispatcher ahead of the default priority', async () => {
    expect((await automation('workflow_dispatcher_1min')).action.job).toEqual({
      kind: 'invoke_function',
      function: 'workflow-dispatcher',
      body: { action: 'dispatch' },
      timeout_ms: 55000,
      priority: 10,
    });
  });

  it('adopts review_jev with a fixed body, never a dry run', async () => {
    const a = await automation('review_jev');
    expect(a.action.job).toEqual({
      kind: 'invoke_function',
      function: 'review-automation',
      body: { batch: 8, dry_run: false },
      timeout_ms: 240000,
    });
    expect(a.action.legacy_command).toContain("'run_id',v_run_id");
  });

  it('refuses a body_fn outside the job_body_ prefix', async () => {
    await db.query(
      `update public.admin_automations set action = jsonb_set(action, '{job,body_fn}', '"pg_sleep"') where slug = 'prideplaces_scan_continue'`,
    );
    await expect(enqueue('prideplaces_scan_continue')).rejects.toThrow(/outside job_body_/);
    await db.query(
      `update public.admin_automations set action = jsonb_set(action, '{job,body_fn}', '"job_body_prideplaces_continue"') where slug = 'prideplaces_scan_continue'`,
    );
  });

  it('gives a scanner job its priority, so it is claimed first', async () => {
    const id = await enqueue('news_fill_rss');
    const job = await one(`select priority from public.runtime_jobs where id = $1`, [id]);
    expect(Number(job.priority)).toBe(10);
    await db.query(
      `delete from public.admin_automation_runs where id = (select automation_run_id from public.runtime_jobs where id = $1)`,
      [id],
    );
    await db.query(`delete from public.runtime_jobs where id = $1`, [id]);
  });

  it('schedules the tick in tracked form', async () => {
    const t = await one(`select command from cron.job where jobname = 'job_runtime_tick'`);
    expect(
      String(t.command).startsWith(
        "SELECT public.admin_automation_run_begin('job_runtime_tick', 1);",
      ),
    ).toBe(true);
    expect(t.command).toContain('WHERE EXISTS');
    const tick = await one(
      `select a.schedule reg, j.schedule live from public.admin_automations a
       join cron.job j on j.jobname = 'job_runtime_tick' where a.slug = 'job_runtime_tick'`,
    );
    expect(tick).toEqual({ reg: '30 seconds', live: '30 seconds' });
  });
});

describe('a successful run', () => {
  let jobId: unknown;

  it('enqueues a job and an open run row the reaper leaves alone', async () => {
    jobId = await enqueue('ev_fill_haz_ch');
    expect(jobId).not.toBeNull();
    const run = await runOf(jobId);
    expect(run.status).toBe('running');
    expect(Number(run.summary.job_id)).toBe(Number(jobId));
    expect((await one(`select public.admin_automation_reap_runs() r`)).r.finalized).toBe(0);
  });

  it('records a second firing as a skip instead of running twice', async () => {
    expect(await enqueue('ev_fill_haz_ch')).toBeNull();
    const n = await one(
      `select count(*)::int n from public.admin_automation_runs r
         join public.admin_automations a on a.id = r.automation_id
        where a.slug = 'ev_fill_haz_ch' and r.summary->>'skipped' = 'previous_still_open'`,
    );
    expect(n.n).toBe(1);
  });

  it('hands the job to exactly one worker', async () => {
    const c = await claim('w1');
    expect(c.map((j) => Number(j.id))).toEqual([Number(jobId)]);
    expect(c[0].payload.function).toBe('source-haz-ch');
    expect(await claim('w2')).toEqual([]);
  });

  it('refuses a report from a worker that does not own the job', async () => {
    const r = await one(`select public.job_finish($1, 'intruder', 'failed', null, 'x') r`, [jobId]);
    expect(r.r.reason).toBe('not_owner');
  });

  it('closes the run row with real counts and duration, through the existing trigger', async () => {
    await db.query(
      `select public.job_finish($1, 'w1', 'succeeded', '{"success":true}'::jsonb, null, 9, 3, 4321)`,
      [jobId],
    );
    const run = await runOf(jobId);
    expect(run.status).toBe('success');
    expect([run.items_examined, run.items_changed, run.summary.duration_ms]).toEqual([9, 3, 4321]);
    expect((await automation('ev_fill_haz_ch')).last_run_status).toBe('success');
    const again = await one(`select public.job_finish($1, 'w1', 'failed', null, 'dup') r`, [jobId]);
    expect(again.r.finished).toBe(false);
  });
});

describe('failures', () => {
  it('three real failures auto-pause the automation, and a paused one enqueues nothing', async () => {
    for (let i = 0; i < 3; i++) {
      const id = await enqueue('ev_fill_haz_ch');
      expect(id).not.toBeNull();
      const [c] = await claim('w1');
      await db.query(
        `select public.job_finish($1, 'w1', 'failed', null, 'HTTP 401', null, null, 10, false)`,
        [c.id],
      );
    }
    const a = await automation('ev_fill_haz_ch');
    expect([a.enabled, a.lifecycle_state, a.consecutive_failures]).toEqual([
      false,
      'auto_paused',
      3,
    ]);
    expect(await enqueue('ev_fill_haz_ch')).toBeNull();
    expect(
      (await one(`select count(*)::int n from public.runtime_jobs where status = 'queued'`)).n,
    ).toBe(0);
  });

  it('retries with backoff, keeps the run open, and counts one job as one failure', async () => {
    await db.query(
      `update public.admin_automations set action = jsonb_set(action, '{job,max_attempts}', '2') where slug = 'ev_fill_qcal'`,
    );
    const id = await enqueue('ev_fill_qcal');
    const [c] = await claim('w1');
    expect(c.lease_seconds).toBe(520);
    const r = await one(
      `select public.job_finish($1, 'w1', 'failed', null, 'HTTP 503', null, null, 5, true) r`,
      [id],
    );
    expect(r.r.requeued).toBe(true);
    const j = await one(
      `select status, run_after > now() + interval '50 seconds' later from public.runtime_jobs where id = $1`,
      [id],
    );
    expect([j.status, j.later]).toEqual(['queued', true]);
    expect((await runOf(id)).status).toBe('running');
    await db.query(`update public.runtime_jobs set run_after = now() where id = $1`, [id]);
    const [c2] = await claim('w1');
    expect(c2.attempts).toBe(2);
    const r2 = await one(
      `select public.job_finish($1, 'w1', 'failed', null, 'HTTP 503', null, null, 5, true) r`,
      [id],
    );
    expect(r2.r.finished).toBe(true);
    expect((await automation('ev_fill_qcal')).consecutive_failures).toBe(1);
  });

  it('an expired lease closes partial, does not count, and keeps the late answer', async () => {
    const id = await enqueue('ev_fill_may17');
    await claim('dead-worker');
    await db.query(
      `update public.runtime_jobs set lease_until = now() - interval '1 minute' where id = $1`,
      [id],
    );
    await claim('w1');
    const run = await runOf(id);
    expect((await one(`select status from public.runtime_jobs where id = $1`, [id])).status).toBe(
      'partial',
    );
    expect([run.status, run.summary.lease_expired]).toEqual(['partial', true]);
    expect((await automation('ev_fill_may17')).consecutive_failures).toBe(0);
    const late = await one(
      `select public.job_finish($1, 'dead-worker', 'succeeded', '{"success":true}'::jsonb) r`,
      [id],
    );
    expect(late.r.finished).toBe(false);
    const j = await one(`select result from public.runtime_jobs where id = $1`, [id]);
    expect(j.result.late_report.status).toBe('succeeded');
  });
});

describe('limits and access', () => {
  it('respects the running cap', async () => {
    await db.query(
      `insert into public.runtime_jobs (kind, payload) select 'invoke_function', '{"function":"source-x"}' from generate_series(1, 20)`,
    );
    expect(await claim('w1', 50, 5)).toHaveLength(5);
  });

  it('rejects a payload that names another host', async () => {
    await expect(
      db.query(
        `insert into public.runtime_jobs (kind, payload) values ('invoke_function', '{"function":"evil.example.com/x"}')`,
      ),
    ).rejects.toThrow();
  });

  it('is reachable only by service_role', async () => {
    const g = await one(`select
      has_function_privilege('anon', 'public.job_claim(text,integer,integer)', 'execute') a,
      has_function_privilege('authenticated', 'public.job_enqueue_automation(text)', 'execute') b,
      has_table_privilege('anon', 'public.runtime_jobs', 'select') c,
      has_function_privilege('service_role', 'public.job_finish(bigint,text,text,jsonb,text,integer,integer,integer,boolean)', 'execute') d`);
    expect([g.a, g.b, g.c, g.d]).toEqual([false, false, false, true]);
  });
});

describe('signals and rollback', () => {
  it('reports an automation scheduled outside the runtime', async () => {
    expect((await one(`select public.job_runtime_signals() s`)).s.managed_not_enqueuing).toEqual(
      [],
    );
    await db.query(`update cron.job set command = 'select 1' where jobname = 'ev-fill-qcal'`);
    expect((await one(`select public.job_runtime_signals() s`)).s.managed_not_enqueuing).toContain(
      'ev_fill_qcal',
    );
  });

  it('reverts registry and cron to the legacy command', async () => {
    expect((await one(`select public.job_runtime_revert_automation('ev_fill_qcal') r`)).r).toBe(
      'reverted',
    );
    const a = await automation('ev_fill_qcal');
    expect('job' in a.action).toBe(false);
    expect(a.action.command).toContain('net.http_post');
    const cron = await one(`select command from cron.job where jobname = 'ev-fill-qcal'`);
    expect(
      String(cron.command).startsWith(
        "SELECT public.admin_automation_run_begin('ev_fill_qcal', 1);",
      ),
    ).toBe(true);
  });
});

describe('workflow starts', () => {
  // Earlier tests leave jobs queued; job_claim hands out the oldest first.
  beforeAll(async () => {
    await db.query(
      `update public.runtime_jobs set status = 'succeeded', finished_at = now(), lease_until = null
       where status in ('queued', 'running')`,
    );
  });
  const runsOf = (wf: string) =>
    all(`select * from public.workflow_runs where workflow_name = $1 order by created_at`, [wf]);
  const claimJob = async (jobId: unknown) => {
    const claimed = await claim('wf-worker', 200);
    expect(claimed.map((c) => c.id)).toContain(jobId);
  };

  it('creates the workflow run only once the job is accepted', async () => {
    const jobId = await enqueue('wf_news_pipeline');
    expect(jobId).not.toBeNull();
    const job = await one(`select payload from public.runtime_jobs where id = $1`, [jobId]);
    const runs = await runsOf('news-pipeline');
    expect(runs).toHaveLength(1);
    expect(runs[0].status).toBe('running');
    expect(runs[0].triggered_by).toBe('cron');
    expect(runs[0].invoke_request_id).toBeNull();
    expect(job.payload.function).toBe('pipeline-executor');
    expect(job.payload.workflow_run_id).toBe(runs[0].id);
    expect(job.payload.body).toEqual({
      action: 'start',
      automated: true,
      pipeline_name: 'news-ingestion',
      workflow: 'news-pipeline',
      triggered_by: 'cron',
      workflow_run_id: runs[0].id,
    });

    // A second firing while the first is open: skipped, and no second run.
    expect(await enqueue('wf_news_pipeline')).toBeNull();
    expect(await runsOf('news-pipeline')).toHaveLength(1);

    await claimJob(jobId);
    await one(
      `select public.job_finish($1, 'wf-worker', 'succeeded', '{"run_id":"abc"}'::jsonb, null, 1, 1, 900)`,
      [jobId],
    );
    const done = (await runsOf('news-pipeline'))[0];
    expect(done.status).toBe('completed');
    expect(done.output_result).toEqual({ run_id: 'abc' });
    expect(done.completed_at).not.toBeNull();
  });

  it('marks the workflow run failed when the call fails', async () => {
    const jobId = await enqueue('wf_news_pipeline');
    await claimJob(jobId);
    await one(`select public.job_finish($1, 'wf-worker', 'failed', null, 'HTTP 500 boom')`, [
      jobId,
    ]);
    const runs = await runsOf('news-pipeline');
    const last = runs[runs.length - 1];
    expect(last.status).toBe('failed');
    expect(last.error_message).toBe('HTTP 500 boom');
  });

  it('leaves the workflow run to the reaper when the outcome is unknown', async () => {
    const jobId = await enqueue('wf_news_pipeline');
    await claimJob(jobId);
    await one(`select public.job_finish($1, 'wf-worker', 'partial', null, 'timed out')`, [jobId]);
    const runs = await runsOf('news-pipeline');
    expect(runs[runs.length - 1].status).toBe('running');
    await db.query(`update public.workflow_runs set status = 'failed' where status = 'running'`);
  });

  it('drops the job when the workflow is at its concurrency limit', async () => {
    await db.query(
      `insert into public.workflow_runs (workflow_name, queue_name, status, started_at, triggered_by)
       values ('marketplace-fx-sync', 'direct', 'running', now(), 'cron')`,
    );
    const before = await one(
      `select (select count(*) from public.runtime_jobs) jobs,
              (select count(*) from public.admin_automation_runs where automation_slug = 'wf_marketplace_fx_sync') runs`,
    );
    expect(await enqueue('wf_marketplace_fx_sync')).toBeNull();
    const after = await one(
      `select (select count(*) from public.runtime_jobs) jobs,
              (select count(*) from public.admin_automation_runs where automation_slug = 'wf_marketplace_fx_sync') runs`,
    );
    expect(after).toEqual(before);
    expect(await runsOf('marketplace-fx-sync')).toHaveLength(1);
  });
});
