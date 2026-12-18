-- GayOut organisation staging: commit the approved rows the failed weekly runs
-- stranded.
--
-- What was stuck (measured 2026-12-18): 49 GayOut organisation staging rows,
-- all validation-approved and review-approved, all from pipeline run
-- 5e13f24a (13 December). The GayOut weekly sync has failed every week since
-- 23 November (the source blocks the fetch), and commit_gayout_staging_batch
-- only commits rows of a run that is currently running, so these rows can
-- never commit while the sync keeps failing. 48 also carried
-- "GayOut duplicate candidate search must complete successfully before
-- commit", written by a one-off session.
--
-- The duplicate question is settled here per row, from evidence on the rows:
--   merge  the matched organisation (following duplicate_of_id) is live, has the
--          same despaced name, and agrees on the website domain or the city;
--          or the match no longer exists and exactly one live organisation has
--          this row's website domain ("The Center", Palm Springs, is
--          thecenterps.org, which is The LGBT Community Center of the Desert).
--   new    the match no longer exists and no live organisation has this name
--          in this country or this domain (28 rows, e.g. Dakota OutRight,
--          Spokane Pride); or the match has the same name but a different
--          domain AND a different city (HiTOPS, Princeton, a youth health
--          centre, is not Hi Tops, a San Francisco bar).
--   hold   anything else. Today that is Sisters of Perpetual Indulgence,
--          Seattle (theabbey.org, the Seattle house), matched to the worldwide
--          order (thesisters.org) which has no city: merging would stamp
--          Seattle onto the worldwide order. It goes to Review with a reason.
--
-- The commit itself is the canonical commit_gayout_staging_batch, unchanged,
-- including its Unicode and country-conflict guards. It needs a running
-- gayout-weekly-sync run, so this file opens one, points these rows at it,
-- commits, and closes it as 'cancelled' in the same transaction. Not
-- 'completed': fn_pipeline_run_success_handler would then resolve the open
-- GayOut failure alert and hide that the real sync is still failing. Each
-- row's previous run id and dedup verdict are kept in an ingestion_events entry.

create temp table _gayout_orgs on commit drop as
with base as (
  select s.id, s.pipeline_run_id as old_run, s.dedup_status as old_dedup,
         s.dedup_match_id as old_match, s.target_record_id as old_target,
         s.error_message as old_error, s.normalized_data as n,
         nullif(regexp_replace(lower(substring(coalesce(s.normalized_data#>>'{contacts,website}', s.normalized_data->>'website')
           from '^https?://([^/?#]+)')), '^www\.', ''), '') as sdom,
         coalesce(s.target_record_id, s.dedup_match_id) as cand,
         (select c.id from public.countries c where upper(c.code) = upper(s.normalized_data#>>'{location,country}') limit 1) as scountry
  from public.ingestion_staging s
  where s.source_name = 'gayout'
    and s.target_table = 'organizations'
    and s.disposition = 'pending'
    and s.ai_validation_status = 'approved'
    and s.review_status in ('auto', 'approved')
    and s.reviewed_by is null
    and s.dedup_status in ('unique', 'duplicate', 'merge_candidate')
), live as (
  select b.*, o.id as oid, o.name as oname, lower(o.website_domain) as odom,
         (select ci.name from public.cities ci where ci.id = o.city_id) as ocity
  from base b
  left join lateral (
    select o2.* from public.organizations o2
    where o2.id = (select coalesce(x.duplicate_of_id, x.id) from public.organizations x where x.id = b.cand)
      and o2.duplicate_of_id is null
  ) o on true
), scored as (
  select l.*,
    (select count(*) from public.organizations o3
      where l.oid is null and l.sdom is not null and lower(o3.website_domain) = l.sdom and o3.duplicate_of_id is null) as dom_hits,
    (select min(o3.id::text)::uuid from public.organizations o3
      where l.oid is null and l.sdom is not null and lower(o3.website_domain) = l.sdom and o3.duplicate_of_id is null) as dom_org,
    (select count(*) from public.organizations o4
      where l.oid is null and o4.duplicate_of_id is null and l.scountry is not null and o4.country_id = l.scountry
        and lower(btrim(o4.name)) = lower(btrim(l.n->>'name'))) as name_hits
  from live l
)
select s.*,
  case
    when s.oid is not null
         and public.dedup_despace(s.n->>'name') = public.dedup_despace(s.oname)
         and ((s.sdom is not null and s.sdom = s.odom)
              or lower(btrim(coalesce(s.n#>>'{location,city}', ''))) = lower(btrim(coalesce(s.ocity, '-'))))
      then 'merge'
    when s.oid is not null
         and s.sdom is not null and s.odom is not null and s.sdom <> s.odom
         and s.ocity is not null
         and lower(btrim(coalesce(s.n#>>'{location,city}', ''))) <> lower(btrim(s.ocity))
      then 'new'
    when s.oid is null and s.dom_hits = 1 then 'merge'
    when s.oid is null and s.dom_hits = 0 and s.name_hits = 0 then 'new'
    else 'hold'
  end as klass,
  case when s.oid is not null then s.oid when s.dom_hits = 1 then s.dom_org end as merge_target
from scored s;

select set_config('app.ingestion_defer_dispatch', 'on', true);

create temp table _gayout_run on commit drop as
select gen_random_uuid() as id;

insert into public.pipeline_runs (id, pipeline_name, status, triggered_by, started_at, context)
select r.id, 'gayout-weekly-sync', 'running', 'migration', now(),
       jsonb_build_object('purpose', 'commit approved organisation rows stranded by failed weekly runs',
                          'migration', 'gayout_organization_stall_commit',
                          'stranded_run', (select min(old_run::text) from _gayout_orgs))
from _gayout_run r;

insert into public.ingestion_events (staging_id, stage, actor, old_status, new_status, payload)
select g.id, 'stall_resolution', 'migration:gayout_organization_stall_commit', g.old_dedup,
       case g.klass when 'merge' then 'duplicate' when 'new' then 'unique' else 'pending_review' end,
       jsonb_build_object(
         'policy', 'gayout_org_stall:v1:' || g.klass,
         'previous_pipeline_run_id', g.old_run,
         'previous_dedup_match_id', g.old_match,
         'previous_target_record_id', g.old_target,
         'previous_error_message', g.old_error,
         'merge_target', g.merge_target)
from _gayout_orgs g;

update public.ingestion_staging s
set dedup_status = 'duplicate', dedup_match_id = g.merge_target, dedup_match_table = 'organizations',
    target_record_id = g.merge_target, error_message = null,
    pipeline_run_id = (select id from _gayout_run)
from _gayout_orgs g
where s.id = g.id and g.klass = 'merge';

update public.ingestion_staging s
set dedup_status = 'unique', dedup_match_id = null, target_record_id = null, error_message = null,
    dedup_details = coalesce(s.dedup_details, '{}'::jsonb)
      || jsonb_build_object('stall_resolution', 'previous match absent or a different organisation'),
    pipeline_run_id = (select id from _gayout_run)
from _gayout_orgs g
where s.id = g.id and g.klass = 'new';

update public.ingestion_staging s
set review_status = 'pending_review',
    error_message = 'Same name as an existing organisation with a different website and no city to compare; '
      || 'a person must decide whether this is the same organisation'
from _gayout_orgs g
where s.id = g.id and g.klass = 'hold';

do $commit$
declare
  v_run uuid := (select id from _gayout_run);
  v_n int;
begin
  loop
    select count(*) into v_n from public.commit_gayout_staging_batch(v_run, 'organizations', 10);
    exit when v_n = 0;
  end loop;
end
$commit$;

update public.pipeline_runs p
set status = 'cancelled', completed_at = now(),
    error_message = 'Closed by migration gayout_organization_stall_commit after committing stranded rows; not a sync result',
    items_total = (select count(*) from _gayout_orgs where klass <> 'hold'),
    items_processed = (select count(*) from public.ingestion_staging s join _gayout_orgs g on g.id = s.id where g.klass <> 'hold' and s.disposition <> 'pending'),
    items_succeeded = (select count(*) from public.ingestion_staging s join _gayout_orgs g on g.id = s.id where s.disposition in ('inserted', 'updated'))
from _gayout_run r
where p.id = r.id;

with mine as materialized (
  select c.id, g.id as staging_id
  from public.admin_review_cases c
  join _gayout_orgs g on c.item->>'id' = g.id::text
  where c.active and c.family = 'record' and c.item->>'queue_type' = 'staging'
    and jsonb_typeof(c.members) = 'array' and jsonb_array_length(c.members) = 1
    and g.klass <> 'hold'
), gone as materialized (
  select m.id from mine m where public.admin_review_item('staging', m.staging_id) is null
)
update public.admin_review_cases c
set active = false, updated_at = now()
where c.id in (select g.id from gone g);

do $verify$
declare
  v_bad int;
begin
  -- P1: nothing this file committed was rejected by the commit's exception path.
  select count(*) into v_bad
  from _gayout_orgs g join public.ingestion_staging s on s.id = g.id
  where s.disposition = 'rejected';
  if v_bad <> 0 then
    raise exception 'P1 failed: % rows were rejected by the commit', v_bad;
  end if;

  -- P2: every merge or new row is committed with a target, or was sent to
  -- Review by one of the commit's own guards.
  select count(*) into v_bad
  from _gayout_orgs g join public.ingestion_staging s on s.id = g.id
  where g.klass <> 'hold'
    and not (s.disposition in ('inserted', 'updated') and s.target_record_id is not null)
    and not (s.disposition = 'pending' and s.review_status = 'pending_review');
  if v_bad <> 0 then
    raise exception 'P2 failed: % rows neither committed nor in Review', v_bad;
  end if;

  -- P3: a merge landed on the organisation it was meant to.
  select count(*) into v_bad
  from _gayout_orgs g join public.ingestion_staging s on s.id = g.id
  where g.klass = 'merge' and s.disposition = 'updated'
    and s.target_record_id is distinct from g.merge_target;
  if v_bad <> 0 then
    raise exception 'P3 failed: % merges landed on a different organisation', v_bad;
  end if;

  -- P4: held rows are in Review, uncommitted.
  select count(*) into v_bad
  from _gayout_orgs g join public.ingestion_staging s on s.id = g.id
  where g.klass = 'hold' and not (s.disposition = 'pending' and s.review_status = 'pending_review');
  if v_bad <> 0 then
    raise exception 'P4 failed: % held rows not in Review', v_bad;
  end if;

  -- P5: the helper run is closed as cancelled, never completed.
  if exists (select 1 from public.pipeline_runs p join _gayout_run r on r.id = p.id where p.status <> 'cancelled') then
    raise exception 'P5 failed: helper run not closed as cancelled';
  end if;
end
$verify$;
