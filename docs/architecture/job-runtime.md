# Job runtime

One queue, one runner, one record per run, for scheduled work that calls an
edge function.

## Why

A scheduled edge-function job used to cross four layers, and none of them
knew the outcome:

```
admin_automations  ->  pg_cron  ->  pg_net http_post  ->  edge function
```

pg_cron reports success when the HTTP request is *queued*. The response
lands in `net._http_response` (kept ~6h, ids reissued since 2026-10-12), and
a `*/5` reaper matches it back by request id inside a time window. When that
matching breaks, outcomes are lost in bulk. Between 2026-12-04 and 12-07 it
did: across the 44 automations adopted by 2026-12-11 (event sources, source
fills, truth engines, images and logos), 1,585 runs closed "no response
recorded". From 12-08 to 12-11, 81 of their 2,475 runs (3%) closed
`partial`: 78 pg_cron startup timeouts, which the runtime does not change
(the enqueue is still a cron job), and 3 pg_net client-side timeouts.

An earlier version of this page quoted "~22% partial, ~5.7 hours average
duration" for the event sources as a steady state. Both figures came from
that four-day window.

## How it works

```
pg_cron ──► job_enqueue_automation(slug)          pure SQL, exact
              │  inserts runtime_jobs row + admin_automation_runs row ('running')
              ▼
job_runtime_tick (every 30 seconds, only if a job is due)
              │  wakes the job-runner edge function
              ▼
job-runner ──► job_claim()  ──► POST /functions/v1/<fn>  ──► WAIT ──► job_finish()
                                                              │
                         admin_automation_runs row closed ◄───┘
                         (existing trigger: consecutive_failures, auto-pause)
```

- **The runner waits for the answer**, so status, duration and counts are
  known when the work ends. No pg_net hop, no response matching.
- **The existing bookkeeping is reused, not duplicated.** `job_finish`
  closes the run row the enqueue opened. Its BEFORE trigger drives
  `consecutive_failures` and auto-pause exactly as before. The admin console
  and health script need no changes.
- **Outcome rules** (`_shared/job-runtime/outcome.ts`):
  - 2xx succeeds, unless the body says `success:false`.
  - 5xx fails and may be retried; 4xx fails and is not retried.
  - A gateway 504 `IDLE_TIMEOUT`, or the runner giving up waiting, is
    `partial` (outcome unknown). That never counts toward auto-pause.
- **A dead worker loses nothing silently.** Each claimed job holds a lease
  (timeout + 120s). When it expires, `job_claim` requeues the job if it has
  attempts left, otherwise closes it `partial`. A late answer from the dead
  worker is kept on the job row as evidence and never overwrites the outcome.
- **No double runs.** A firing while the previous run of the same
  automation is still queued or running is recorded as a skipped `partial`.
- **Security.** A job payload names only a function, never a URL. The runner
  builds `${SUPABASE_URL}/functions/v1/<name>` and sends the internal secret
  only there. A CHECK constraint enforces the name shape. Every runtime
  function is service_role only.

## Moving an automation onto the runtime

```sql
select public.job_runtime_adopt_invoke_automation('<slug>', '<function-name>');
```

This reads `body` and `timeout_milliseconds` out of the live command, keeps
the original under `action.legacy_command`, writes `action.job`, and points
both the registry and the live cron at the enqueue. A command that does not
post exactly once to that function is skipped and reported, never guessed.

The body must be a jsonb literal (`body := '{...}'::jsonb`) or
`jsonb_build_object(...)` over string literals only (`'triggered_by', 'cron'`).
Any other expression is skipped: the runtime stores the body once and replays
it, so a body that is computed at each firing cannot be moved as-is.

Rollback, per automation:

```sql
select public.job_runtime_revert_automation('<slug>');
```

The kill switch is unchanged: `admin_automations.enabled = false` makes the
enqueue return without creating a job, on the next firing.

## Enqueue only when there is work

A frequent automation whose work sits in a table should not wake the runner
to find nothing. Give it a `body_fn` that returns `'{}'` when its claim would
select something and NULL otherwise; on NULL `job_enqueue_automation` writes
no job and no run row. Copy the handler's own claim predicate (a superset is
fine, a subset is a missed run), and OR in
`not job_runtime_ran_within('<slug>', interval '1 hour')` so work the handler
does outside its selection (retention, pruning) still runs. Guarded so far
(`99991798032609`): the four `redirect_*` jobs, `push_realtime`,
`workflow_dispatcher_1min` (15-minute fallback) and `event_description_pending`.

## Watching it

`job_runtime_signals()` (service_role) is checked by
`scripts/check-pipeline-health.mjs` (rules in
`scripts/lib/job-runtime-signals.mjs`). It fails when:

- a due job waits more than 15 minutes (the runner is not draining);
- leases expired and were never reaped;
- a runtime-managed automation is scheduled with anything but the enqueue;
- jobs exist but the tick is disabled.

Per-job failures only warn there, because auto-pause already acts on them.

## Capacity

The runner starts at most `CLAIM_LIMIT` jobs per invocation
(`job-runner/index.ts`), and the tick wakes it every 30 seconds, so
`CLAIM_LIMIT` × ~115 is the hourly ceiling. Concurrency is capped
separately by `job_claim`'s `p_max_running` (12). Check how full the
invocations are before adding a producer:

```sql
select date_trunc('hour', started_at) h, count(*) jobs,
       count(distinct locked_by) invocations
from runtime_jobs where started_at > now() - interval '24 hours'
group by 1 order by 1;
```

`jobs / invocations` equal to `CLAIM_LIMIT` means every invocation was
full and the lowest priorities are waiting. That happened on 2026-12-12:
at a limit of 6 (~700/h) the email ticks added ~290 jobs/h, priority 100
kept a queue of ~30 and priority 150/200 stopped for 18 hours. Claim aging
(`99991797169394`) lets waiting jobs rise, but it only moves the shortfall
between priorities. The limit is 12 since then.

## Status and next steps

- **Live:**
  - the 14 `ev_fill_*` event sources
    (`99991797004764_job_runtime_event_sources.sql`);
  - 11 other source fills: venues (`vn_fill_osm`, `vn_fill_gaybasel`,
    `vn_fill_restrooms`), cities (`city_fill_geonames`), marketplace
    (`mp_fill_etsy`, `mp_fill_shopify`, `mp_fill_ohmyfantasy`), community
    submissions (`cm_fill_community`) and `source_aids_ch`,
    `source_observance_events`, `source_tripsit`
    (`99991797014272_job_runtime_source_fills.sql`).
  - the scanners `news_fill_rss` and `festival_programme_scan` (every
    minute, priority 10 so a batch of daily fills cannot hold them back) and
    the weekly `prideplaces_weekly_sync`
    (`99991797014285_job_runtime_scanners.sql`). Each call takes a few
    seconds (p90 4.6s and 6.5s), so one open job per automation does not slow
    them. The same migration moved the tick from every minute to every 30
    seconds: with a one-minute tick, a job enqueued just after the tick waits
    a minute, and the next minute's enqueue is skipped, halving the scan rate.
  - `prideplaces_scan_continue`
    (`99991797014286_job_runtime_prideplaces_continue.sql`). It advances a
    running weekly scan a few businesses per minute, so its body needs that
    scan's `run_id`. The job spec carries `body_fn`: a `job_body_*()` SQL
    function whose jsonb result is merged over the static body on each
    firing. `job_body_prideplaces_continue()` returns the oldest running scan
    whose lease is free, or NULL. On NULL nothing is enqueued and no run row
    is written, as the old conditional post issued no request.
  - the truth engines (`99991797014288_job_runtime_truth_engines.sql`):
    `event_liveness_checker`, `event_corroboration`, `city_factual_backfill`,
    `city_qid_gap_link`, `city_corroboration`, `city_agentic_enrich`,
    `hotel_agentic_enrich`, `hotel_liveness_checker`, `existence_deep_probe`.
    These functions
    take a webhook secret or, failing that, the internal secret the runner
    sends.
  - images and logos (`99991797014289_job_runtime_images_logos.sql`):
    `marketplace_image_mirror`, `marketplace_image_upscale`,
    `image_phash_backfill`, `venue_image_metadata`, the four `enrich_logos_*`
    jobs, `country_image_health` and `backfill-cities-images`.
  - news post-processing (`99991797014290_job_runtime_news_processing.sql`):
    `news_podcast_text`, `news_fulltext_backfill`, `news_geo_link_sweep`,
    `news_link_checker`.
  - link and source checkers (`99991797014291_job_runtime_link_checkers.sql`):
    `venue_url_checker`, `marketplace_link_checker`, `refresh_watched_urls`,
    `personality_refresh`, `personality_source_verify`.
  - the redirect service (`99991797014292_job_runtime_redirect_service.sql`):
    `redirect_domain_provisioner`, `redirect_domain_instruction_mail`,
    `redirect_webhooks_dispatch`, `redirect_access_notifications`,
    `redirect_qr_assets_cleanup`.
  - content repair (`99991797023709_job_runtime_content_repair.sql`):
    `event_description_editorial`, `event_description_pending`,
    `entity_location_completion`, `geo_address_drain`,
    `venue_geocode_reverse`, `venue_geocode_forward`. Their bodies use number
    and boolean values (`'batch_size',20`, `'source_repair',true`), so the
    adopt function's expression arm now accepts number, boolean and null
    literals beside quoted strings. A value that is anything else (a function
    call, a cast, a concatenation, a subselect) still fails the match.
    `organisation_description_*` were left out here because production ran
    an `organisation-description-cleanup` function with no source in the
    repo; see below. The `entity_location_jobs` wake triggers
    (`99991797107105_job_runtime_location_wake.sql`) used to post to
    `complete-entity-location` around this automation, so disabling its
    registry row did not stop them; they now call
    `job_enqueue_automation('entity_location_completion')` and share its
    dedupe key, so a wake is an ordinary run and never starts a second
    worker.
  - the ingestion stage drains (`99991797023711_job_runtime_stage_drains.sql`):
    `news_drain_validate`, `news_drain_dedup`, `city_drain_normalize`,
    `city_drain_validate`, `city_drain_dedup`, `mp_drain_quality`,
    `mp_drain_relevance_backlog`, `mp_drain_relevance_fresh`,
    `pipeline_dlq_consumer`, `pipeline_geo_validate`. The first eight are
    backstops: their old command posted only while
    `ingestion_domain_backstop_allowed('<domain>')` or
    `city_ingestion_backstop_allowed()` held. The gate moves into a `body_fn`
    per domain (`job_body_backstop_news`, `_marketplace`, `_city`) that
    returns `{}` while the backstop is open and NULL while it is closed, so a
    closed backstop enqueues nothing, as before.
  - the LLM and enrichment workers
    (`99991797023712_job_runtime_enrichment_workers.sql`):
    `tag_enrichment_sweep`, `tag_prose_pass`, `personality_adult_links`,
    `personality_extract_from_bio`, `village_agentic_enrich`,
    `wf_enrich_country_stats`. `classify_new_content` stays on cron: it posts
    once per table, so it is four jobs, not one.
  - internal ops and reference-data refreshes
    (`99991797023713_job_runtime_ops_refreshes.sql`):
    `github_notifications_poller_5min`, `shared_mobility_refresh`, the three
    `feedback_*` sweeps, `sync_supabase_advisors_hourly`, `tgeu_tmm_import`,
    `airport_service_refresh`.
  - member messaging and social posting
    (`99991797023715_job_runtime_member_messaging.sql`): `push_realtime`,
    `push_doc_expiry`, `dm_digest`, `trip_nudges_daily`, `bluesky_bot_post`,
    `bluesky_mentions`. These run at most once: a claim increments
    `attempts`, and with the default `max_attempts = 1` neither an expired
    lease nor a failure is ever requeued, so a lost run closes `partial` and
    is never sent again. A postcondition fails if one of them is given
    retries.
    `dm_push_queue` holds ids only and `claim_dm_push_batch()` builds the
    title and preview from the live message (`99991798027290`, #7125).
    Since `99991798031916` the message trigger also enqueues one job (key
    `dm_push`, priority 5, one attempt; none while `push_realtime` is
    disabled), and the claim sends nothing for a blocked, muted, deleted,
    expired or already-read message, or a row older than an hour. The
    dispatcher claims again until the queue is empty; `push_realtime` stays
    the 5-minute sweep. Retention is in `purge_expired_messages`.
  - welcome emails (`99991797094289_job_runtime_welcome_email.sql`):
    `welcome_email_dispatch`. The cron's SQL helper posted once per due user,
    so the loop moved into `send-welcome-email`'s batch mode
    (`{"batch":20}`), which reads the same selection from
    `welcome_email_due()`. `job_body_welcome_email()` returns NULL while
    nobody is due, so a quiet firing enqueues nothing. It also runs at most
    once; the next firing picks up anyone still due.
  - repair and backfill workers
    (`99991797023716_job_runtime_repair_backfills.sql`): `logo_quality_repair`,
    `marketplace_variant_backfill`, `outxout_official_dates_continue`,
    `outxout_official_dates_weekly`. `review_jev` stays on cron: its body
    carries the cron run's own `run_id`, so it is not a literal body.
  - the DAG engine's scheduled entry points
    (`99991797023718_job_runtime_dag_engine.sql`): `workflow_dispatcher_1min`
    (priority 10; the only consumer of `pipeline_steps`, so the stepper for
    every DAG) and `lavenderatlas_weekly_sync`. A dispatcher firing while the
    previous dispatch is still open is skipped rather than run beside it.
  - the two fan-out commands, split (`99991797022327_job_runtime_fanout_split.sql`).
    A runtime job is one call, so `news_orphan_reclaim` (two functions per
    firing) keeps `pipeline-enrich-news` and gains `news_quality_reclaim` for
    `pipeline-quality-enhance`, and `classify_new_content` (one call per
    table) keeps `venues` and gains `classify_new_content_events`,
    `_personalities` and `_marketplace`. Each part keeps its parent's
    schedule. A postcondition refuses a half-split, which would drop a call
    or make one twice. Rolling back means reverting the parent and disabling
    its parts.
  - `review_jev` (`99991797022651_job_runtime_review_jev.sql`). Its cron
    passed the run row's id in the body, and `review-automation` closes that
    row itself with its own status, counts and reason. On the runtime it
    reads the id from the `X-Automation-Run-Id` header job-runner sends
    (`review-automation/run-id.ts`). `job_finish` closes a run row only while
    `finished_at` is null, so the function's outcome is kept and `job_finish`
    fills in only when the function never reached its own update.
  - organisation description cleanup
    (`99991797063165_job_runtime_organisation_description.sql`):
    `organisation_description_pending` (batch 100) and
    `organisation_description_editorial` (batch 20). The function's source is
    now in the repo and gates on `requireInternalOrAdmin`.
  - edge rows that posted straight from cron
    (`99991797067400_job_runtime_direct_http.sql`):
    `affiliate_conversions_sync`, `amenity_truth_backfill`,
    `feedback_auto_dispatch`, `news_resanitize`,
    `queer_image_backfill_country`, `staging_review_sweep`,
    `venue_description_backfill`, `worldbank_population_refresh`. These rows
    are `action.type` `edge`/`edge_function` with no `action.command`; the
    call lived only in `cron.job`, and the reconciler only manages `cron`
    rows, so run tracking never wrapped them and their run rows were pg_cron's
    "queued" successes. The migration copies the cron command into
    `action.command` and runs the adopt function; a row it skips gets the
    copied command removed. Nine rows of this shape were left on cron because
    adopting them changes what runs: two whose functions time out on their own
    query (they would auto-pause), two whose cron calls are rejected with a 401
    and three whose requests never reach the function (adopting any of these
    five restarts work that has not been running), and the two news keyword
    alert stubs.
  - the other two review workers
    (`99991797067402_job_runtime_review_research.sql`): `review_research`
    (`{"batch":4}`) and `review_city_identity` (`{"batch":12,"resolve":3}`).
    Both crons were DO blocks that opened a run row and posted once, with the
    call only in `cron.job`. `review-research` closes its own run row through
    `record_admin_review_research_run`, which inserts a second row when it
    gets no run id, so it now reads the id from the `X-Automation-Run-Id`
    header through `review-automation/run-id.ts`, like `review_jev`.
    `review_city_identity` closed 533 of 2,016 runs partial in the week
    before, its outcome left to the pg_net reaper.
  - the last four edge jobs (`99991797087843_job_runtime_last_edge_jobs.sql`):
    `marketplace_translate_titles` and the city `queer_image_backfill`, after
    `99991797087842` removed the statement timeouts that would otherwise have
    auto-paused them (a partial index for the translate load, a per-city
    probe in `entities_due_for_queer_image`), and the two
    `news_keyword_alerts_*` stubs, whose function now also accepts the
    internal secret.
  - four crons that call a SQL helper which posts once
    (`99991797087845_job_runtime_sql_helper_dispatchers.sql`):
    `marketplace_tag_backfill`, `marketplace_tag_llm`, `social_card_refresh`
    and `marketplace_image_optimize`. A search for `net.http_post` in cron
    commands misses these. The migration checks the helper's own definition
    (one post, expected function, expected body) before moving the job. The
    optimiser's "images are waiting" check becomes
    `job_body_marketplace_image_optimize()`. Marketplace tagging moves with
    `99991797087844`, which rewrites `marketplace_due_for_tagging` as four
    bounded tier reads; the old single sort read every active listing and
    timed out, and tagging had not advanced since 2026-12-04.
    `social-card-refresh` had answered its cron with 401 (no Authorization
    header), so this restarts social card refreshes.
  - Out x Out catalogue sync (`99991797094478_job_runtime_outxout_sync.sql`):
    `outxout_sync_continue` and `outxout_weekly_sync`. The run decision moved
    from `outxout_tick` into `outxout_due_run()`; `job_body_outxout_sync()`
    returns the run id, or NULL while any Out x Out job is queued or running.
    `outxout_release` queues the next batch as an `outxout_chain:<lease token>`
    job while the continue row is on the runtime, and posts through
    `outxout_tick` when it is reverted.
  - Helpers that stay on cron because they do not make one call per firing:
    `ingestion_queue_dispatch` stays on cron but enqueues direct jobs
    (below). `i18n_translation_dispatch` stays on cron but enqueues direct jobs
    (below). `username_claim_reminders` is retired
    (`99991797087662`).
  - five automations that had not been running
    (`99991797088161_job_runtime_revive_dormant.sql`): `venue_relevance_backfill`,
    `milestone_discovery` and the three marketplace weekly/rescore jobs, whose
    crons were answered 401 or never reached their functions. Moving them
    restarts their work, including paid LLM calls.
  - the 22 `enqueue_workflow()` starts
    (`99991797088162_job_runtime_workflow_starts.sql`).
    `job_workflow_start()` checks the workflow's concurrency and creates its
    `workflow_runs` row only once the job is accepted; at the limit the job is
    dropped. `trg_runtime_jobs_close_workflow_run` closes the row from the job
    outcome; a partial job leaves it to the time-based reaper.
    `99991797088163` does the same for `enqueue_workflow()` itself, which the
    pipeline builder's run button calls.
- **Direct jobs.** Some work is not one automation firing but a SQL
  dispatcher or trigger that decides what to call. Those insert their own
  `runtime_jobs` rows with their own dedupe keys and no automation, and
  record outcomes themselves where they need them:
  - translation targets (`99991797085499_job_runtime_i18n_targets.sql`):
    `run_i18n_translation_dispatch` enqueues one job per due
    `i18n_translation_targets` row (key `i18n_target:<id>`, priority 100
    since `99991797180224`, 150s). Trigger `trg_runtime_jobs_close_i18n_target` writes the outcome
    back to the target row; a partial is not counted as a failure. The
    dispatcher keeps at most 5 open, so translation throughput is 5 divided
    by how long a job waits to be claimed; at priority 150 it waited behind
    every priority-100 job and stopped when the runner was full (below).
    pg_net's 30s request timeout had been marking slow targets partial,
    and `translate-i18n-batch` now bisects a batch the model cannot answer
    as JSON, which can take longer than that. Since `99991798029219` a
    target waits until `next_run_at`: 2^failures minutes after a failure
    (capped at 24 h) and 6 h after a run that translated nothing. Before
    that, failing targets were re-dispatched every few minutes (465 failures
    a day) and 1,537 of 2,572 successful runs had nothing to translate.
  - ingestion worker wakes (`99991797098173_job_runtime_ingestion_wakes.sql`):
    `dispatch_ingestion_domain_queue` keeps its capacity decision and
    enqueues one `ingestion-domain-worker` job per free wake slot (key
    `ingestion_wake:<n>` for n up to `max_active_workers`, priority 50,
    120s, one attempt) instead of posting. Open wake jobs count as active
    workers beside the leases, since a queued wake holds no lease yet. The
    worker records its outcome on the domain's parent automation itself. Its
    source was added in the same change, transcribed from deployed version 11.
  - venue and event geocoding (`99991797103310_job_runtime_geocode_triggers.sql`):
    `trg_venue_geocode` and `trg_event_geocode` call
    `job_enqueue_geocode(kind, id)` instead of posting to
    `backfill-venue-cities` once per row (key `geocode:<kind>:<id>`, priority
    200, 60s, one attempt). A bulk import used to fire one simultaneous call
    per row at a geocoder that allows about one request a second; the
    runtime's running cap now spreads it out. The `venue_geocode_reverse`
    and `venue_geocode_forward` sweeps still cover any row this path misses.
  - feedback triggers (`99991797104368_job_runtime_feedback_triggers.sql`):
    the three `community_submissions` triggers call
    `job_enqueue_feedback(kind, ...)` instead of posting: triage (key
    `feedback_triage:<id>`, one attempt, 120s), embedding (key
    `feedback_embed:<id>:<md5 of the embedded text>`, three attempts, 60s)
    and story narration (key `story_narrate:<story>:<id>`, one attempt,
    90s). `feedback-embed` had answered 401 to every trigger call, since the
    trigger sent only the anon key; about 1,000 calls a day came from
    `UPDATE OF data` on recurring `api_error` rows. The embed trigger now
    compares the fields `feedback-embed` embeds (`feedback_embed_text`) and
    skips an update that leaves them unchanged. The nightly sweeps still
    cover anything this path misses.
  - the email dispatchers (`99991797107108_job_runtime_email_ticks.sql`):
    `email_dispatch_tick` (every minute) enqueues one job per enabled
    dispatcher (group mentions, journeys, operations, outbox, trip
    invitations; key `email_tick:<slug>`, priority 20, 60s, one attempt)
    instead of calling each `run_email_*()` post. Run rows stay sampled:
    trigger `trg_runtime_jobs_email_tick_failed` writes an `error` run for a
    failed job, and the tick writes a `success` run only when that
    dispatcher's newest job succeeded in the last 10 minutes, so a stalled
    runner stops the successes. The tick deletes its own succeeded jobs
    after a day. The `run_email_*()` functions stay as the manual path.
    Since `99991798029207` a dispatcher is enqueued only when
    `email_tick_due(slug)` finds work (its handler's own selection), or when
    its last job is older than 60 minutes (15 for `email_operations`, whose
    reminders are clock-driven). Before that the tick enqueued all five every
    minute: 6,561 jobs a day for 24 outbox rows a week. The tick reports
    skipped quiet dispatchers as `idle`; its `queued` list also names a slug
    whose insert the open-job dedupe key turned away, so count job rows, not
    that list. A sampled success needs a success in the last 90 minutes.
- **Disabled automations** (`99991798029214`): `job_claim` closes a queued job
  `partial` ("automation disabled before the job ran") when its automation
  has been disabled since it was enqueued, and closes its run row the same
  way. Re-enabling releases at most one job, because of the dedupe key.
- **A paused worker must hold its lease.** `complete-entity-location` returns
  "paused" while `PHOTON_MODE=retired`; it now sets the worker lease 6 hours
  ahead, because the kick and wake triggers enqueue whenever due rows exist
  and the lease is free. Without that it was woken every 30 s for nothing
  (2,300 runs a day). Any worker that can refuse work it is woken for needs
  the same: the guard must be able to see the refusal.
- Every target must accept the internal secret the runner sends.
  `_tests/job-runtime-targets-accept-internal-secret.test.ts` reads every
  function a job runtime migration names and fails if its source never
  reaches `requireInternalOrAdmin`, `requireAdmin` or `hasInternalSecret`, or
  if it has no source in the repository. It reads the function's files and,
  one level deep, the `_shared` modules they import, since some functions
  authenticate through a shared server (`serveEnrichment`).
- **Next:** 31 enabled automations still dispatch from cron
  (measured 2026-12-12). Two shapes:
  - a raw `net.http_post` that run tracking never wrapped: the nine left out
    of `99991797067400` above, each with its reason;
  - `enqueue_workflow()` (the `wf_*` and `pipeline_*_ingestion` rows), which
    posts the DAG start leg from inside SQL;
  List them with a query over `admin_automations` rows without `action.job`
  whose command or cron command posts, rather than trusting this list.
  Compare each family's partial rate per day before and after adoption.
- **Later:**
  - Run `_shared/job-runtime/runner.ts` in a long-lived process. Nothing in
    it depends on the edge runtime, which would remove the 400s wall clock.
  - Move stage logic in-process instead of calling it over HTTP.
