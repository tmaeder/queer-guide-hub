# Data Invariants (Automation Quality, part A) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A nightly job that checks 8 cross-entity rules that must never be true, repairs a violation when exactly one safe fix exists, and fails the pipeline health check when a rule regresses.

**Architecture:** One Postgres registry table (`data_invariants`, one row per check) plus a run log (`data_invariant_runs`). One SECURITY DEFINER function `api_private.run_data_invariants(p_dry_run)` holds each check as an explicit SQL block and returns per-check `{examined, violations, repaired}`. A service-role signals RPC feeds `scripts/check-pipeline-health.mjs`. Scheduled by pg_cron and registered in `admin_automations`.

**Tech Stack:** Supabase Postgres 17 (plpgsql, pg_cron), Node (health script), vitest (text guard test).

Design: `docs/plans/2026-12-01-automation-quality-design.md` section A. Parts B and C get their own plans after A is live.

---

## File structure

| File | Responsibility |
|---|---|
| `supabase/migrations/<v>_data_invariants.sql` | Tables, run function, signals RPC, cron + registry row, verify block |
| `scripts/check-pipeline-health.mjs` | New section calling `data_invariant_signals()` (before the final `if (FAILED)`) |
| `src/lib/__tests__/dataInvariants.test.ts` | Guard: every registry slug has a check block; risky checks never auto-merge; health wiring precedes exit |

Migration version: always `node scripts/next-migration-version.mjs --name data_invariants` (never hand-pick).

## The 8 checks (measured 2026-12-01)

| slug | today | risk | repair |
|---|---|---|---|
| `venue_far_from_city` | 808 | high | set `city_id` to the nearest non-duplicate, non-ghost city in the same country within 25 km; else report only |
| `event_ended_still_active` | 0 | high | `status='completed'` when `coalesce(end_date,start_date) < now()-2 days` |
| `city_cover_shared` | 53 | low | `image_flagged=true` on every holder except the most populous |
| `venue_cross_country_merge` | 0 | high | report only |
| `venue_country_ne_city` | 0 | high | copy the city's `country_id` |
| `event_end_before_start` | 0 | high | `end_date=null` |
| `city_qid_shared` | 0 | high | report only |
| `venue_merge_chain` | 0 | low | re-point `duplicate_of_id` to the terminal venue |

"Report only" = counted, sampled (10 ids) into `data_invariant_runs.sample`, and surfaced by the health check. No review-queue rows (YAGNI).

---

### Task 1: Guard test (fails first)

**Files:**
- Create: `src/lib/__tests__/dataInvariants.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const dir = join(process.cwd(), 'supabase/migrations');
const file = readdirSync(dir).find((f) => /_data_invariants\.sql$/.test(f));
const sql = file ? readFileSync(join(dir, file), 'utf8').replace(/^\s*--.*$/gm, '') : '';
const health = readFileSync(join(process.cwd(), 'scripts/check-pipeline-health.mjs'), 'utf8');

const SLUGS = [
  'venue_far_from_city', 'event_ended_still_active', 'city_cover_shared', 'venue_cross_country_merge',
  'venue_country_ne_city', 'event_end_before_start', 'city_qid_shared', 'venue_merge_chain',
];

describe('data invariants migration', () => {
  it('exists', () => expect(file).toBeTruthy());

  it('registers and implements every check', () => {
    for (const slug of SLUGS) {
      expect(sql).toContain(`('${slug}'`); // registry row
      expect(sql).toContain(`perform 'check:${slug}'`); // block marker survives comment strip
    }
  });

  it('never merges venues automatically', () => {
    const body = sql.slice(sql.indexOf('check:venue_cross_country_merge'), sql.indexOf('check:venue_country_ne_city'));
    expect(body).not.toMatch(/update\s+public\.venues/i);
  });

  it('nearest-city repair is bounded to 25 km and the same country', () => {
    const body = sql.slice(sql.indexOf('check:venue_far_from_city'), sql.indexOf('check:event_ended_still_active'));
    expect(body).toMatch(/<\s*25000/);
    expect(body).toMatch(/c2\.country_id\s*=\s*v\.country_id/);
  });

  it('event check uses the end date, not only the start date', () => {
    const body = sql.slice(sql.indexOf('check:event_ended_still_active'), sql.indexOf('check:city_cover_shared'));
    expect(body).toMatch(/coalesce\(\s*e\.end_date\s*,\s*e\.start_date\s*\)/i);
  });

  it('signals are service_role only', () => {
    expect(sql).toMatch(/revoke all on function public\.data_invariant_signals\(\) from public, anon, authenticated/i);
  });

  it('health check is wired before the terminal exit', () => {
    const at = health.indexOf("rpc/data_invariant_signals");
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(health.lastIndexOf('process.exit(1)'));
  });
});
```

Note: the block markers are written in SQL as `perform 'check:<slug>';` (a no-op statement), not as comments, so they survive the comment strip and cannot be satisfied by prose.

- [ ] **Step 2: Run it and confirm it fails**

Run: `npx vitest run src/lib/__tests__/dataInvariants.test.ts`
Expected: FAIL on `exists` (no migration yet).

- [ ] **Step 3: Commit**

```bash
git add src/lib/__tests__/dataInvariants.test.ts
git commit -m "test: guard for nightly data invariants"
```

### Task 2: Migration — tables, run function, signals, cron

**Files:**
- Create: `supabase/migrations/<v>_data_invariants.sql` (via `node scripts/next-migration-version.mjs --create data_invariants`)

- [ ] **Step 1: Write the migration**

```sql
-- Nightly data invariants (automation quality, part A). Design: docs/plans/2026-12-01-automation-quality-design.md
set local lock_timeout='5s';

create table if not exists public.data_invariants (
  slug text primary key,
  entity text not null,
  risk text not null check (risk in ('high','low')),
  description text not null,
  enabled boolean not null default true,
  baseline integer not null default 0
);
create table if not exists public.data_invariant_runs (
  id bigint generated always as identity primary key,
  slug text not null references public.data_invariants(slug),
  run_at timestamptz not null default now(),
  dry_run boolean not null,
  examined integer not null,
  violations integer not null,
  repaired integer not null,
  sample jsonb not null default '[]'
);
create index if not exists data_invariant_runs_slug_at on public.data_invariant_runs(slug, run_at desc);
alter table public.data_invariants enable row level security;
alter table public.data_invariant_runs enable row level security;
revoke all on public.data_invariants, public.data_invariant_runs from anon, authenticated;

insert into public.data_invariants(slug, entity, risk, description, baseline) values
 ('venue_far_from_city','venue','high','Venue more than 50 km from its own city', 808),
 ('event_ended_still_active','event','high','Event ended (end date, else start) more than 2 days ago but still active', 0),
 ('city_cover_shared','city','low','One unflagged cover image on several cities', 53),
 ('venue_cross_country_merge','venue','high','Venue merged into a venue in another country', 0),
 ('venue_country_ne_city','venue','high','Venue country differs from its city country', 0),
 ('event_end_before_start','event','high','Event end date before start date', 0),
 ('city_qid_shared','city','high','One Wikidata QID on two live cities', 0),
 ('venue_merge_chain','venue','low','Merged venue points at another merged venue', 0)
on conflict (slug) do update set description = excluded.description, risk = excluded.risk;

create or replace function api_private.run_data_invariants(p_dry_run boolean default true)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare
  out jsonb := '{}'; v_ex int; v_vi int; v_rep int; v_sample jsonb;
begin
  -- venue_far_from_city
  perform 'check:venue_far_from_city';
  create temp table _far on commit drop as
    select v.id, v.city_id, v.country_id, v.latitude, v.longitude
    from public.venues v join public.cities c on c.id = v.city_id
    where v.duplicate_of_id is null and v.closed_at is null
      and v.latitude is not null and c.latitude is not null
      and public.haversine_m(v.latitude, v.longitude, c.latitude, c.longitude) > 50000;
  select count(*) into v_ex from public.venues where duplicate_of_id is null and latitude is not null;
  select count(*), coalesce(jsonb_agg(id) filter (where rn <= 10), '[]') into v_vi, v_sample
    from (select id, row_number() over () rn from _far) s;
  v_rep := 0;
  if not p_dry_run then
    with best as (
      select f.id, f.city_id old_city, (
        select c2.id from public.cities c2
        where c2.country_id = f.country_id and c2.duplicate_of_id is null
          and coalesce(c2.shell_status, 'real') not in ('ghost','merged')
          and c2.latitude between f.latitude - 0.25 and f.latitude + 0.25
          and c2.longitude between f.longitude - 0.35 and f.longitude + 0.35
          and public.haversine_m(f.latitude, f.longitude, c2.latitude, c2.longitude) < 25000
        order by public.haversine_m(f.latitude, f.longitude, c2.latitude, c2.longitude) limit 1) new_city
      from _far f limit 300),
    upd as (
      update public.venues v set city_id = b.new_city, updated_at = now()
      from best b where v.id = b.id and b.new_city is not null and v.city_id = b.old_city
      returning v.id, b.old_city, b.new_city)
    insert into public.admin_review_repairs(entity_type, entity_id, reason, previous_value, next_value)
    select 'venue', id, 'invariant_venue_far_from_city', jsonb_build_object('city_id', old_city), jsonb_build_object('city_id', new_city) from upd;
    get diagnostics v_rep = row_count;
  end if;
  insert into public.data_invariant_runs(slug, dry_run, examined, violations, repaired, sample)
    values ('venue_far_from_city', p_dry_run, v_ex, v_vi, v_rep, v_sample);
  out := out || jsonb_build_object('venue_far_from_city', jsonb_build_object('examined', v_ex, 'violations', v_vi, 'repaired', v_rep));

  -- event_ended_still_active
  perform 'check:event_ended_still_active';
  select count(*) into v_ex from public.events where duplicate_of_id is null and status = 'active';
  select count(*), coalesce(jsonb_agg(id) filter (where rn <= 10), '[]') into v_vi, v_sample from (
    select e.id, row_number() over () rn from public.events e
    where e.duplicate_of_id is null and e.status = 'active'
      and coalesce(e.end_date, e.start_date) < now() - interval '2 days') s;
  v_rep := 0;
  if not p_dry_run then
    with upd as (
      update public.events e set status = 'completed', updated_at = now()
      where e.id in (select e2.id from public.events e2 where e2.duplicate_of_id is null and e2.status = 'active'
                       and coalesce(e2.end_date, e2.start_date) < now() - interval '2 days' limit 300)
      returning e.id)
    insert into public.admin_review_repairs(entity_type, entity_id, reason, previous_value, next_value)
    select 'event', id, 'invariant_event_ended_still_active', '{"status":"active"}', '{"status":"completed"}' from upd;
    get diagnostics v_rep = row_count;
  end if;
  insert into public.data_invariant_runs(slug, dry_run, examined, violations, repaired, sample)
    values ('event_ended_still_active', p_dry_run, v_ex, v_vi, v_rep, v_sample);
  out := out || jsonb_build_object('event_ended_still_active', jsonb_build_object('examined', v_ex, 'violations', v_vi, 'repaired', v_rep));

  -- city_cover_shared
  perform 'check:city_cover_shared';
  create temp table _shared on commit drop as
    select c.id, c.image_url, row_number() over (partition by c.image_url order by c.population desc nulls last, c.id) rn
    from public.cities c
    where c.duplicate_of_id is null and c.image_url is not null and not c.image_flagged
      and c.image_url in (select image_url from public.cities where duplicate_of_id is null and image_url is not null
                            and not image_flagged group by 1 having count(*) > 1);
  select count(*) into v_ex from public.cities where duplicate_of_id is null and image_url is not null;
  select count(distinct image_url), coalesce(jsonb_agg(id) filter (where rn = 2), '[]') into v_vi, v_sample from _shared;
  v_rep := 0;
  if not p_dry_run then
    with upd as (
      update public.cities c set image_flagged = true, updated_at = now()
      from _shared s where c.id = s.id and s.rn > 1 returning c.id, s.image_url)
    insert into public.admin_review_repairs(entity_type, entity_id, reason, previous_value, next_value)
    select 'city', id, 'invariant_city_cover_shared', jsonb_build_object('image_url', image_url, 'image_flagged', false), '{"image_flagged":true}' from upd;
    get diagnostics v_rep = row_count;
  end if;
  insert into public.data_invariant_runs(slug, dry_run, examined, violations, repaired, sample)
    values ('city_cover_shared', p_dry_run, v_ex, v_vi, v_rep, v_sample);
  out := out || jsonb_build_object('city_cover_shared', jsonb_build_object('examined', v_ex, 'violations', v_vi, 'repaired', v_rep));

  -- venue_cross_country_merge (report only)
  perform 'check:venue_cross_country_merge';
  select count(*) into v_ex from public.venues where duplicate_of_id is not null;
  select count(*), coalesce(to_jsonb((array_agg(d.id))[1:10]), '[]') into v_vi, v_sample
    from public.venues d join public.venues k on k.id = d.duplicate_of_id
    where d.country_id is not null and k.country_id is not null and d.country_id <> k.country_id;
  insert into public.data_invariant_runs(slug, dry_run, examined, violations, repaired, sample)
    values ('venue_cross_country_merge', p_dry_run, v_ex, v_vi, 0, v_sample);
  out := out || jsonb_build_object('venue_cross_country_merge', jsonb_build_object('examined', v_ex, 'violations', v_vi, 'repaired', 0));

  -- venue_country_ne_city
  perform 'check:venue_country_ne_city';
  select count(*) into v_ex from public.venues where duplicate_of_id is null and city_id is not null;
  select count(*), coalesce(to_jsonb((array_agg(v.id))[1:10]), '[]') into v_vi, v_sample
    from public.venues v join public.cities c on c.id = v.city_id
    where v.duplicate_of_id is null and v.country_id is not null and c.country_id is not null and v.country_id <> c.country_id;
  v_rep := 0;
  if not p_dry_run and v_vi > 0 then
    with upd as (
      update public.venues v set country_id = c.country_id, updated_at = now()
      from public.cities c where c.id = v.city_id and v.duplicate_of_id is null
        and v.country_id is not null and c.country_id is not null and v.country_id <> c.country_id
      returning v.id, c.country_id)
    insert into public.admin_review_repairs(entity_type, entity_id, reason, previous_value, next_value)
    select 'venue', id, 'invariant_venue_country_ne_city', '{}', jsonb_build_object('country_id', country_id) from upd;
    get diagnostics v_rep = row_count;
  end if;
  insert into public.data_invariant_runs(slug, dry_run, examined, violations, repaired, sample)
    values ('venue_country_ne_city', p_dry_run, v_ex, v_vi, v_rep, v_sample);
  out := out || jsonb_build_object('venue_country_ne_city', jsonb_build_object('examined', v_ex, 'violations', v_vi, 'repaired', v_rep));

  -- event_end_before_start
  perform 'check:event_end_before_start';
  select count(*) into v_ex from public.events where duplicate_of_id is null and end_date is not null;
  select count(*), coalesce(to_jsonb((array_agg(id))[1:10]), '[]') into v_vi, v_sample
    from public.events where duplicate_of_id is null and end_date < start_date;
  v_rep := 0;
  if not p_dry_run and v_vi > 0 then
    with upd as (
      update public.events set end_date = null, updated_at = now()
      where duplicate_of_id is null and end_date < start_date returning id, start_date)
    insert into public.admin_review_repairs(entity_type, entity_id, reason, previous_value, next_value)
    select 'event', id, 'invariant_event_end_before_start', jsonb_build_object('start_date', start_date), '{"end_date":null}' from upd;
    get diagnostics v_rep = row_count;
  end if;
  insert into public.data_invariant_runs(slug, dry_run, examined, violations, repaired, sample)
    values ('event_end_before_start', p_dry_run, v_ex, v_vi, v_rep, v_sample);
  out := out || jsonb_build_object('event_end_before_start', jsonb_build_object('examined', v_ex, 'violations', v_vi, 'repaired', v_rep));

  -- city_qid_shared (report only)
  perform 'check:city_qid_shared';
  select count(*) into v_ex from public.cities where duplicate_of_id is null and wikidata_qid is not null;
  select count(*), coalesce(to_jsonb((array_agg(wikidata_qid))[1:10]), '[]') into v_vi, v_sample from (
    select wikidata_qid from public.cities where duplicate_of_id is null and wikidata_qid is not null
    group by 1 having count(*) > 1) s;
  insert into public.data_invariant_runs(slug, dry_run, examined, violations, repaired, sample)
    values ('city_qid_shared', p_dry_run, v_ex, v_vi, 0, v_sample);
  out := out || jsonb_build_object('city_qid_shared', jsonb_build_object('examined', v_ex, 'violations', v_vi, 'repaired', 0));

  -- venue_merge_chain
  perform 'check:venue_merge_chain';
  select count(*) into v_ex from public.venues where duplicate_of_id is not null;
  select count(*), coalesce(to_jsonb((array_agg(d.id))[1:10]), '[]') into v_vi, v_sample
    from public.venues d join public.venues k on k.id = d.duplicate_of_id where k.duplicate_of_id is not null;
  v_rep := 0;
  if not p_dry_run and v_vi > 0 then
    with recursive term as (
      select d.id, d.duplicate_of_id cur, 1 depth from public.venues d
        join public.venues k on k.id = d.duplicate_of_id where k.duplicate_of_id is not null
      union all
      select t.id, v.duplicate_of_id, t.depth + 1 from term t join public.venues v on v.id = t.cur
      where v.duplicate_of_id is not null and t.depth < 10),
    final as (select distinct on (id) id, cur from term order by id, depth desc),
    upd as (update public.venues v set duplicate_of_id = f.cur, updated_at = now()
            from final f where v.id = f.id returning v.id, f.cur)
    insert into public.admin_review_repairs(entity_type, entity_id, reason, previous_value, next_value)
    select 'venue', id, 'invariant_venue_merge_chain', '{}', jsonb_build_object('duplicate_of_id', cur) from upd;
    get diagnostics v_rep = row_count;
  end if;
  insert into public.data_invariant_runs(slug, dry_run, examined, violations, repaired, sample)
    values ('venue_merge_chain', p_dry_run, v_ex, v_vi, v_rep, v_sample);
  out := out || jsonb_build_object('venue_merge_chain', jsonb_build_object('examined', v_ex, 'violations', v_vi, 'repaired', v_rep));

  return jsonb_build_object('dry_run', p_dry_run, 'checks', out);
end $fn$;

revoke all on function api_private.run_data_invariants(boolean) from public, anon, authenticated;
grant execute on function api_private.run_data_invariants(boolean) to service_role;

create or replace function public.data_invariant_signals()
returns jsonb language sql stable security definer set search_path = '' as $fn$
  select jsonb_build_object(
    'probe_ok', true,
    'checks', (select count(*) from public.data_invariants where enabled),
    'last_run_at', (select max(run_at) from public.data_invariant_runs where not dry_run),
    'results', coalesce((select jsonb_object_agg(i.slug, jsonb_build_object(
        'examined', r.examined, 'violations', r.violations, 'repaired', r.repaired, 'baseline', i.baseline, 'risk', i.risk))
      from public.data_invariants i
      left join lateral (select * from public.data_invariant_runs x where x.slug = i.slug and not x.dry_run
                         order by run_at desc limit 1) r on true
      where i.enabled), '{}'));
$fn$;
revoke all on function public.data_invariant_signals() from public, anon, authenticated;
grant execute on function public.data_invariant_signals() to service_role;

insert into public.admin_automations(slug, name, managed_by, enabled, trigger, action, schedule)
values ('data_invariants', 'Nightly data invariants', 'system', true, '{"type":"schedule"}',
        '{"type":"rpc","fn":"run_data_invariants","jobname":"data_invariants"}', '40 3 * * *')
on conflict (slug) do nothing;
select cron.schedule('data_invariants', '40 3 * * *',
  'set statement_timeout = ''240s''; select api_private.run_data_invariants(false);');

do $verify$ declare r jsonb; begin
  r := api_private.run_data_invariants(true);
  if jsonb_typeof(r->'checks') <> 'object' or (select count(*) from jsonb_object_keys(r->'checks')) <> 8 then
    raise exception 'data invariants dry run did not report all 8 checks: %', r; end if;
  if has_function_privilege('authenticated', 'public.data_invariant_signals()', 'EXECUTE') then
    raise exception 'invariant signals are client-callable'; end if;
end $verify$;
```

- [ ] **Step 2: Parse-check**

Run: `node scripts/check-migration-sql.mjs | tail -1`
Expected: `... all valid — no exemptions.`

- [ ] **Step 3: Dry-run on prod in a rolled-back transaction**

Paste the migration body (without `set local lock_timeout`) into MCP `execute_sql` and append:
```sql
do $x$ begin raise exception 'DRY %', api_private.run_data_invariants(true); end $x$;
```
Expected: `DRY {"dry_run": true, "checks": {...8 keys...}}` with `venue_far_from_city.violations` ≈ 808, `city_cover_shared.violations` ≈ 53, the rest 0. Then repeat with `run_data_invariants(false)` and read `repaired` (≤ 300 venues; 0 rows committed because of the raise).

- [ ] **Step 4: Hand-read 10 venue repairs** from the `false` dry run (select old and new city names and distances inside the same rolled-back transaction). Every new city must be the same country and < 25 km. Stop and revise if any is wrong.

- [ ] **Step 5: Run the guard test**

Run: `npx vitest run src/lib/__tests__/dataInvariants.test.ts`
Expected: all pass except the health-wiring test (Task 3).

- [ ] **Step 6: Commit**

```bash
git add supabase/migrations/*_data_invariants.sql
git commit -m "feat: nightly data invariants with safe repairs"
```

### Task 3: Health-check wiring

**Files:**
- Modify: `scripts/check-pipeline-health.mjs` (insert immediately before the final `if (FAILED)` block)

- [ ] **Step 1: Add the section**

```js
// ── Data invariants (automation quality A) ─────────────────────────
{
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/data_invariant_signals`, {
    method: 'POST', headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' }, body: '{}',
  });
  if (res.status === 404) {
    console.log('⚠ data_invariant_signals not deployed yet (migration pending)');
  } else if (!res.ok) {
    console.log(`✗ data_invariant_signals HTTP ${res.status}`); FAILED = true;
  } else {
    const s = await res.json();
    if (!s?.probe_ok || !s.checks) { console.log('✗ data invariants probe empty'); FAILED = true; }
    else if (!s.last_run_at || Date.now() - Date.parse(s.last_run_at) > 36 * 3600e3) {
      console.log(`✗ data invariants have not run since ${s.last_run_at}`); FAILED = true;
    } else {
      for (const [slug, r] of Object.entries(s.results ?? {})) {
        if (r.examined === 0) { console.log(`✗ invariant ${slug} examined 0 rows`); FAILED = true; }
        else if (r.violations > r.baseline) { console.log(`✗ invariant ${slug}: ${r.violations} > baseline ${r.baseline}`); FAILED = true; }
        else console.log(`✓ invariant ${slug}: ${r.violations} (baseline ${r.baseline}, repaired ${r.repaired})`);
      }
    }
  }
}
```

Use the variable names the script already uses for the URL, key and failure flag (read the top of the file; rename `SUPABASE_URL`/`KEY`/`FAILED` above to match).

- [ ] **Step 2: Run the guard test**

Run: `npx vitest run src/lib/__tests__/dataInvariants.test.ts`
Expected: PASS (all).

- [ ] **Step 3: Commit**

```bash
git add scripts/check-pipeline-health.mjs
git commit -m "feat: health check gates data invariants on growth and liveness"
```

### Task 4: Ship and verify live

- [ ] **Step 1:** Push the branch, open the PR, arm auto-merge (`gh pr merge --squash --auto`).
- [ ] **Step 2:** After merge, wait for `deploy-supabase-functions.yml` to succeed; confirm `schema_migrations` has the version **under the name `data_invariants`**.
- [ ] **Step 3:** Trigger one real run: `select api_private.run_data_invariants(false);` via MCP; read the result.
- [ ] **Step 4:** Confirm `select public.data_invariant_signals();` shows all 8 checks with `examined > 0`, and `venue_far_from_city.violations` falling by the repaired count.
- [ ] **Step 5:** Lower each baseline to the post-repair count in a follow-up migration once the backlog stops shrinking (backlog checks gate on growth until cleared).
