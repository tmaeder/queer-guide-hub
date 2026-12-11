# Evaluation: Hyperdrive and CDC for queer.guide (2026-12-11)

Phase 2. Inputs are the measurements in [AUDIT.md](./AUDIT.md). Docs were
read on 2026-12-11 (Cloudflare docs search, Supabase docs search, Context7 for
Sequin), not taken from memory.

## Summary

| Item | Recommendation | Why, in one line |
|---|---|---|
| A. Cloudflare Hyperdrive | **Not now** | No current path opens a TCP connection; connections are not the bottleneck; the hot reads are STABLE RPCs that Hyperdrive does not cache |
| B. CDC (Supabase ETL / Sequin) | **Not yet** | The search index lives in Postgres, so there is nothing external to sync; managed ETL only targets BigQuery; Sequin needs a new EU host |
| C. (found by the audit) Value-scope the three unscoped search triggers | **Do this** | Removes an estimated 40–50 % of current reindex work for a small, proven, reversible migration |

Phase 3 waits for your approval.

---

## A. Cloudflare Hyperdrive

### Which code paths would benefit

**None today.** Hyperdrive accelerates connections that a Worker opens with a
Postgres driver (`pg`, `postgres.js`). No Worker or Pages Function does; they
all call PostgREST over HTTPS (AUDIT §1). The only direct-TCP code is the
scraper, which runs in GitHub Actions, not on Workers.

Paths that *could* be moved to `pg` + Hyperdrive, and what that would buy:

| Candidate | Current cost (18.8 d) | What Hyperdrive changes |
|---|---|---|
| Pages Functions: crawler detail pages + sitemaps (`functions/_lib/detail.ts`, `sitemap.ts`) | service_role `venues` reads 69,019 s; `sitemap-venues` 1.78 s/call | Plain `SELECT`s, so cacheable. But they already return `s-maxage` headers; the cheaper fix is making the edge cache hold, not adding a DB driver |
| `search-proxy` RPCs (`search_hybrid`, `search_facets`, `search_autocomplete`, `related_entities`) | ~149,000 s | All `STABLE` functions → treated as uncacheable (below). Saves only the PostgREST hop (milliseconds) on queries that take 360 ms–1.4 s |
| Browser hot reads (`personality_public_editorial`, map pins, events/news lists, tags) | the largest anon load, ~600,000 s | Hyperdrive cannot be reached from a browser. This would mean new Worker endpoints in front of every hot read: the biggest refactor of all the options |

**Is moving hot reads to direct pg + Hyperdrive worth it?** Not on this
evidence:

1. **Connections are not the constraint.** 51 PostgREST backends of 160
   allowed; PostgREST already pools. Hyperdrive's main win (connection setup
   and pooling for many short-lived Workers) addresses a problem we do not have.
2. **The cost is query execution.** Means of 120 ms – 1.8 s. Hyperdrive only
   removes that when it serves a result from cache; an uncached query costs the
   database exactly what it costs today.
3. **Caching is largely blocked for our hot reads.** Every hot RPC is `STABLE`
   (`kink_filter_terms_list` is `VOLATILE`). Cloudflare's docs (query caching
   page; changelog 2026-02-23) say queries containing `STABLE` or `VOLATILE`
   functions are uncacheable. Detection is described as text-based, and the
   docs do not say whether user-defined STABLE functions are recognised, so this
   would need measuring (`cacheStatus` metric) — but it cannot be planned on.
   Re-writing those RPCs as inline SQL in a Worker would duplicate the safety
   gating that lives inside them (`safety_gated`, deindex rules), which is the
   riskier direction.

### RLS

Hyperdrive logs in as **one** database role, so there is no
`request.jwt.claims` and `auth.uid()` is always null. Two consequences:

- **Per-user data must never go through it.** Anything that depends on
  `auth.uid()` (profiles, messages, trips, dating, admin RPCs, signed-in views
  of safety-gated venues/events) stays on supabase-js with the user's JWT.
  A shared cached connection would serve one user's rows to another.
- **If adopted for public reads**, the role must be anon-equivalent, never
  `postgres` (which Cloudflare's Supabase guide uses as its example) and never
  a `BYPASSRLS` role. A dedicated `LOGIN` role that is a member of `anon`
  (INHERIT, no BYPASSRLS) gets anon's column grants and is matched by policies
  written `TO anon`; with `auth.uid()` null, the safety-gating policies
  (`NOT safety_gated OR auth.uid() IS NOT NULL`) hide gated rows exactly as
  they do for anonymous visitors. Setting the role per query (`SET ROLE anon;
  SELECT …`) is not an option: it makes the query multi-statement, which
  Hyperdrive does not cache. This design is untested and would need a
  rolled-back probe on prod before use.

### Caching: safe vs. must-bypass

If Hyperdrive (or any edge cache) is used later, these are the candidates:

| Query | Safe to cache? | Suggested `max_age` |
|---|---|---|
| Map pins: `venues`/`events` `id,slug,name,lat,lng` (public, gated rows already excluded for anon) | yes | 300 s |
| Public event and news lists (anon view) | yes | 60 s |
| `sitemap-*.xml` source queries | yes | 3,600 s |
| `glossary_link_terms_public`, `kink_filter_terms_list`, `observances_index`, `cities` directory | yes, near-static | 3,600 s |
| `personality_public_editorial` (by id chunk + lang) | yes, public | 600 s |
| `search_hybrid` / `search_facets` / `search_autocomplete` for anon | yes in principle, low hit rate (free-text keys) | 60 s |

Must bypass any cache:

- anything reading `auth.uid()` or a user JWT: profiles, `get_my_profile`,
  messages, trips, dating, favourites, notifications;
- signed-in views of safety-gated entities (`include_gated=true` in
  search-proxy);
- admin RPCs (`get_admin_review_*`, triage, inbox);
- `claim_*` and queue RPCs (VOLATILE, they mutate);
- reads immediately after a write (Hyperdrive does not invalidate on write);
- personalised search (`p_user_id`).

### Supabase pooler mode

Cloudflare's Supabase guide says to give Hyperdrive the **direct connection**
string, not a pooled one, because Hyperdrive pools in transaction mode itself.
Two things to verify before any pilot: (1) Supabase's direct host is IPv6-only
unless the IPv4 add-on is enabled, and it is not documented whether Hyperdrive
reaches IPv6 origins; (2) if it cannot, the fallback is Supavisor **session**
mode (port 5432 on the pooler host). Supavisor transaction mode (6543) would
put two transaction poolers in series and breaks named prepared statements.

### Privacy

Hyperdrive caches results "in all Cloudflare locations" (changelog
2024-12-11), so cached rows can sit outside the EU. That is acceptable only
for public data, which is another reason to keep it to anon-equivalent reads.
Cloudflare is already a processor here (Pages, Workers), so it is not a new
vendor; it would be a new **database credential** stored in Cloudflare.

### Recommendation

**Do not adopt Hyperdrive now.** It does not address the measured load. The
same goal (fewer repeated public reads) is reached more cheaply by fixing the
expensive functions and letting HTTP caching work where responses are already
public. If we revisit it, the smallest honest pilot is the sitemap and map-pin
reads from one Pages Function, measured with Hyperdrive's `cacheStatus`
metric.

---

## B. CDC for search-index sync

### What there is to sync

The search index is Postgres (`search_documents` + `search_embeddings`).
There is no Meilisearch and no Vectorize. The sync paths (AUDIT §3) are:
in-database triggers + a pg_cron drain (S1/S2), and an embedding drain that
polls Postgres, calls Workers AI and writes the vectors back (S3/S5). AutoRAG
is configured outside the repo (S7).

CDC streams changes **out** of Postgres to another system. For S1/S2 the
target is the same database, so CDC would add a network round trip and WAL
decoding while the indexer SQL still runs in Postgres. It would also deliver
the same no-op updates that drive the drain today (CDC sees every UPDATE; to
filter no-ops at the sink you need `REPLICA IDENTITY FULL`, which makes WAL
larger). The only path where CDC fits the shape is S3: replace
`get_stale_embeddings` polling with change events pushed to the `ingest`
Worker.

### Supabase ETL vs. self-hosted Sequin

| | Supabase Pipelines / ETL | Sequin (self-hosted) |
|---|---|---|
| Status | **Private alpha** | GA, open source |
| Destinations | **BigQuery only** (managed); Analytics Buckets replication was withdrawn | Webhook (HTTP push), Kafka, SQS, Redis, NATS, others; webhook can target a Worker |
| Where it runs | Supabase-managed | We run it: Docker image plus its **own Postgres and Redis** |
| Data residency | BigQuery is Google, a new US processor → excluded | Depends on our host. Infomaniak is being decommissioned (`docs/dependency-audit/migration-plan.md` C3); Sequin Cloud would be a new US SaaS → excluded |
| Ops burden | low (if it supported our sink) | one more stateful service, upgrades, its own backups and alerting |
| Licensing | ETL engine is open source | open source (check the exact licence at adoption time; not verified here) |
| Replication-slot risk | adds a slot | adds a slot; slots persist when the consumer is down |
| Fit | no HTTP sink, so no fit | fits S3 only |

**Replication-slot / WAL risk on this project.** `wal_level=logical`,
`max_slot_wal_keep_size=3072` MB. A stalled consumer retains up to 3 GB of WAL
on a 30 GB, disk-constrained database before Postgres invalidates the slot;
after invalidation the consumer must resync from a snapshot. The two existing
Realtime slots already carry this risk (140 kB retained at measurement).

### What CDC would save

For S3 only: `get_stale_embeddings` polling ≈ 700 DB-s/day and
`search_embeddings_reconcile` ≈ 600 DB-s/day now (it was ~1,500–4,500 before
the 12-08 schedule change). Against the drain's ~8,200 DB-s/day this is small,
and the embedding drain is throttled by Workers AI subrequest limits anyway,
so faster notification would not make vectors arrive much sooner.

### Recommendation

**Not yet.** Supabase ETL has no usable destination. Sequin would save about
20 minutes of DB time a day on the embedding path while adding a stateful
service with no EU host to put it on, plus a WAL-retention failure mode. The
current sync code is simple (a queue and two cron drains) and its cost is in
what the triggers enqueue, not in how changes are delivered.

### Replication-slot monitoring (no new slot, but the existing two need it)

Check retained WAL and activity:

```sql
select slot_name, plugin, active,
       pg_size_pretty(pg_wal_lsn_diff(pg_current_wal_lsn(), restart_lsn)) as retained,
       wal_status, safe_wal_size
from pg_replication_slots;
```

Alert when `retained` exceeds ~1 GB, `active` is false for more than a few
minutes, or `wal_status` is `unreserved`/`lost`. If you want this automated I
can add it to `scripts/check-pipeline-health.mjs` (a service_role-only
function returning these columns) in Phase 3.

---

## C. Value-scope the unscoped search triggers (recommended)

This is neither Hyperdrive nor CDC, but it is what the evidence supports for
"reduce DB load, simplify sync".

**Problem.** `trg_search_documents_news`, `trg_search_documents_venue` and
`trg_search_documents_personality` fire on every UPDATE. Estimated share of
those firings that change anything the search document reads (AUDIT §3):
news ~26 %, venues ~16 %, personalities ~68 %. In a 15-minute sample this
morning the queue grew by 185 rows (≈ 17,300/day) and news updates were 114 of
them (≈ 10,700/day). At ~340 ms per drained row, the avoidable news + venue
reindexes are on the order of **3,000–4,000 DB-s/day, 40–50 % of the drain's
current ~8,200 DB-s/day**. Venue writes are batchy (nightly crons), so a
15-minute sample under-counts them; the 18.8-day figures above are the better
guide there.

**Change.** Same pattern as `99991791966722` (organizations) and
`99991792259936` (events):

- split each trigger into unconditional `_ins` / `_del` and an `_upd` with
  `UPDATE OF <columns>` **and** `WHEN (old.x is distinct from new.x or …)`;
  `UPDATE OF` alone does not help, because it fires on columns named in the
  statement, not on values that changed;
- the compared columns are those the indexer reads (derived from the live
  `search_documents_index_*` body, not hand-listed) **plus `safety_gated`**,
  because `set_search_document_safety_gated()` re-reads it only when a search
  row is written; leaving it out is the outing hole `99991792259936` closed;
- swap under a short `lock_timeout` with retries, as the organizations change did;
- postconditions that derive the column list from the indexer and fail if a
  column the indexer reads is missing from the `WHEN`;
- a guard test in `src/lib/__tests__/`, mutation-tested.

**Measuring before/after.** Record for 48 h before and after:
`cron.job_run_details` drain seconds per day, `search_reindex_queue`
`n_tup_ins` per hour, and `pg_stat_statements` for `search_reindex_drain`.
Hyperdrive and Worker CPU numbers do not apply to this change.

**Risk.** A missed column means a search result goes stale until the next
write that does touch a compared column. The derived-column postcondition is
what guards that. Reversible with one migration restoring the unscoped
triggers.

## Not done, and why

- No code, config, migration, deploy or Cloudflare resource was created.
- Worker CPU time was not measured (no analytics access from this session).
- Hyperdrive's handling of user-defined STABLE functions and IPv6 origins was
  not tested; both are recorded above as open.
- Follow-ups outside this task's scope, found on the way:
  `personality_public_editorial` (253 ms × 43k/day), `get_admin_review_work_summary`
  (1.77 s × 3.6k/day), `kink_filter_terms_list` marked VOLATILE for static
  data, sitemaps at 1.78 s/page, 8 PostgREST backends idle in an aborted
  transaction.

---

## Phase 3: what was implemented (approved 2026-12-11)

Approved: item C (value-scoped search triggers) and replication-slot
monitoring. Hyperdrive and CDC were not implemented, per the recommendations
above. **Nothing has been applied to production**: migrations in this repo
apply on merge to `main`, and this PR has not been merged.

| File | What it does |
|---|---|
| `supabase/migrations/99991796977639_search_trigger_value_scope_news_venues_personalities.sql` | Replaces the three unscoped triggers with `_ins` / `_del` (unconditional) and `_upd` (WHEN-only) on news_articles, venues and personalities |
| `supabase/migrations/99991796977641_replication_slot_and_search_trigger_signals.sql` | `replication_slot_signals()` and `search_trigger_scope_signals()`, both service_role only |
| `scripts/lib/db-load-signals.mjs` (+ `.d.mts`) | Pass/warn/fail rules for both sentinels |
| `scripts/check-pipeline-health.mjs` | New section calling both, before the terminal exit |
| `src/lib/__tests__/searchTriggerValueScope.test.ts` | Guard test (30 cases) |

### One change from the plan

The `_upd` triggers use a `WHEN` clause **without** an `UPDATE OF` column
list, unlike the organizations/events precedent. `UPDATE OF` fires on columns
named in the statement, and venues has BEFORE triggers that derive `city`,
`country` and `safety_gated` from `city_id`/`country_id`. An update that sets
only `city_id` would not have fired an `UPDATE OF (city, …)` trigger, and the
search document would have kept the old city. The rehearsal below exercises
exactly that case.

### Rehearsal on prod (transactions forced to roll back)

| Probe | Reindex rows queued |
|---|---:|
| news: `views_count = views_count` (no-op) | 0 |
| news: `excerpt` changed | 1 |
| venues: `updated_at = updated_at` (no-op) | 0 |
| venues: only `city_id` changed (BEFORE trigger rewrote city Brighton → Hove) | 1 |
| personalities: `updated_at = updated_at` (no-op) | 0 |
| personalities: `profession` changed | 1 |

All postconditions passed. The first run failed closed on a bug in the
postcondition itself (`[a-z_]+` read `title_i18n` as `title_i`); fixed to
`[a-z_][a-z0-9_]*`, and the guard test pins it. With both migrations applied
in a rolled-back transaction, `search_trigger_scope_signals()` returned 6
triggers checked, 0 gaps; without the trigger migration it reported the three
unscoped tables as missing (positive control). `replication_slot_signals()`
returned 2 active Realtime slots, 22,536 bytes retained. Rollback confirmed:
prod still has the original three triggers.

### Guard test

30 cases; mutation-tested 12/12 (dropping a compared column on each table,
adding `UPDATE OF`, short-circuiting the WHEN, a WHEN on an INSERT trigger,
keeping the old trigger, neutering a postcondition, reverting the digit fix,
granting a sentinel to `authenticated`, dropping a table from the sentinel,
unwiring the health check), with a comment-only control that survives. The
test caught one real bug in the helper on its first run: `Number(null)` is 0,
so a slot with no `retained_bytes` read as healthy.

### Health-check thresholds

- Replication slots: warn at 1 GB retained per slot, fail at 2 GB (limit is
  3 GB); fail on `wal_status` lost/unreserved; warn on an inactive slot.
- Search triggers: fail if any of the six value-scoped triggers is missing or
  disabled, or does not compare a column its live indexer reads.
- HTTP 404 warns (migration not applied yet), any other non-200 fails.

### Before / after measurement

**Before** (prod, 2026-12-11):

| Metric | Value |
|---|---:|
| `search_reindex_drain` DB-seconds, last 24 h (`cron.job_run_details`) | 8,194 (1,440 runs) |
| Same, per day 12-09 / 12-10 | 8,021 / 8,274 |
| `search_reindex_queue` inserts, 08:05–09:13 UTC (68 min) | 1,490 (≈ 31,500/day) |
| `news_articles` updates in the same window | 593 (≈ 12,500/day) |
| `venues` / `personalities` updates in the same window | 93 / 75 |
| PostgREST connections | 51 of 160 |

**After**: not measured, because measuring requires applying the migration to
production. After merge, repeat for 48 h:

```sql
-- drain cost per day
select date_trunc('day', d.start_time)::date as day,
       round(sum(extract(epoch from d.end_time - d.start_time))) as drain_s
  from cron.job_run_details d join cron.job j on j.jobid = d.jobid
 where j.jobname = 'search_reindex_drain' and d.start_time > now() - interval '4 days'
 group by 1 order by 1;

-- queue inserts vs source updates: take two readings an hour apart and diff
select now(), relname, n_tup_ins, n_tup_upd from pg_stat_user_tables
 where relname in ('search_reindex_queue','news_articles','venues','personalities');
```

Expected: news enqueues fall to roughly a quarter of news updates, venue
enqueues to about a sixth; drain DB-seconds per day down by an estimated
40–50 %. Worker CPU time and Hyperdrive metrics do not apply to this change
(no Worker code changed).
