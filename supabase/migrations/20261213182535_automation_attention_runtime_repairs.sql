-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 20261213182535 with no repo file — the signature of
-- MCP `apply_migration`, which stamps a version and commits nothing. An applied
-- version with no file fails migration-versions on every PR in the repo and
-- makes `db push` refuse to run.
--
-- Reconstructed from `schema_migrations.statements`, which holds the PARSED
-- statements: trailing semicolons are stripped (re-added here) and any original
-- comment header is NOT recorded, so the reasoning that accompanied this
-- migration is lost. Verified by md5 against a server-computed digest.
--
-- Never re-run: `db push` matches on version and skips an applied one. The file
-- exists so history is complete and a rebuild from zero works.
-- Bound retention work and give the measured selectors matching work-list indexes.
set lock_timeout = '2s';

create index if not exists marketplace_rescore_active_fifo_idx
  on public.marketplace_listings(classified_at asc nulls first,id)
  where duplicate_of_id is null and status='active' and title is not null;

create index if not exists cities_image_backfill_due_idx
  on public.cities(image_flagged desc,
    (enrichment_status->'city_image_backfill'->>'at') asc nulls first,population desc)
  where duplicate_of_id is null and shell_status not in ('ghost','merged','placeholder')
    and seo_indexable and ((image_url is null and curated_image_url is null)
      or image_flagged or enrichment_status->'city_image_backfill'->>'shared_cover'='true');

create index if not exists review_queue_city_protection_idx
  on public.review_queue(entity_id)
  where entity_type='city' and (resolved_by is not null
    or lower(details->>'requires_confirm')='true' or lower(details->>'force_review')='true'
    or lower(details->>'manual_hold')='true' or lower(details->>'human_reviewed')='true'
    or lower(details->>'hard_blocker')='true');

create index if not exists marketplace_existence_candidates_idx
  on public.marketplace_listings(id) include(external_url,affiliate_url)
  where duplicate_of_id is null and status in ('active','sold_out')
    and coalesce(external_url,affiliate_url) is not null;

create index if not exists marketplace_quality_events_run_idx
  on public.marketplace_quality_events(run_id) where run_id is not null;

create or replace function public.prune_admin_automation_runs(p_days integer default 30)
returns bigint language plpgsql security definer set search_path='public','pg_temp' as $$
declare v_deleted bigint;
begin
  if not pg_try_advisory_xact_lock(hashtext('prune_admin_automation_runs')) then return 0; end if;
  with due as materialized (
    select id from public.admin_automation_runs
    where started_at < now()-make_interval(days=>greatest(1,coalesce(p_days,30)))
      and status<>'running'
    order by started_at limit 500 for update skip locked
  ), gone as (
    delete from public.admin_automation_runs r using due where r.id=due.id returning 1
  ) select count(*) into v_deleted from gone;
  return v_deleted;
end;
$$;

-- The registry trigger owns pg_cron scheduling. Spread heavy nightly jobs away
-- from the :25/:30/:35/:40/:45 startup collisions recorded in cron.job_run_details.
update public.admin_automations set schedule=v.schedule,updated_at=now()
from (values
  ('admin_automation_runs_purge','11 * * * *'),
  ('event_dates_rebuild','16 5 * * *'),
  ('country_completeness_recompute','21 5 * * *'),
  ('news_podcast_artwork_fill','29 5 * * *'),
  ('news_source_episode_count','34 5 * * *'),
  ('review_queue_retention','38 5 * * *'),
  ('event_programme_link','43 5 * * *'),
  ('event_quality_cluster_refresh','52 5 * * *'),
  ('marketplace_register_brands','57 5 * * 0')
) v(slug,schedule) where admin_automations.slug=v.slug;

-- A completed weekly job is evidence about its registered source. Previously
-- the weekly importer never projected it, so real successes showed as Never.
create or replace function api_private.project_weekly_source_health()
returns trigger language plpgsql security definer set search_path='' as $$
declare dry boolean; observed timestamptz; succeeded boolean;
begin
  if new.registry<>'ingestion_sources' or new.status not in ('succeeded','failed','blocked')
    or new.completed_at is null then return new; end if;
  select coalesce((context->>'dry_run')::boolean,false) into dry
    from public.pipeline_runs where id=new.run_id;
  if coalesce(dry,true) then return new; end if;
  observed:=new.completed_at; succeeded:=new.status='succeeded';
  update public.ingestion_sources s set
    last_run_at=greatest(s.last_run_at,observed),
    last_success_at=case when succeeded then greatest(s.last_success_at,observed) else s.last_success_at end,
    last_error=case when succeeded then null else coalesce(new.reason,'Source import failed') end,
    updated_at=now()
  where s.id=new.source_id and (s.last_run_at is null or s.last_run_at<=observed);
  return new;
end;
$$;
revoke all on function api_private.project_weekly_source_health() from public,anon,authenticated;
drop trigger if exists project_weekly_source_health on public.weekly_source_sync_jobs;
create trigger project_weekly_source_health after insert or update of status
  on public.weekly_source_sync_jobs for each row
  execute function api_private.project_weekly_source_health();

-- Reconstruct only verified outcomes; preserve failed runs and dry-run history.
with latest as (
 select distinct on (j.source_id) j.source_id,j.status,j.reason,j.completed_at
 from public.weekly_source_sync_jobs j join public.pipeline_runs p on p.id=j.run_id
 where j.registry='ingestion_sources' and j.status in ('succeeded','failed','blocked')
   and j.completed_at is not null and coalesce((p.context->>'dry_run')::boolean,false)=false
 order by j.source_id,j.completed_at desc
)
update public.ingestion_sources s set last_run_at=l.completed_at,
 last_success_at=case when l.status='succeeded' then greatest(s.last_success_at,l.completed_at) else s.last_success_at end,
 last_error=case when l.status='succeeded' then null else coalesce(l.reason,'Source import failed') end,
 updated_at=now()
from latest l where s.id=l.source_id and (s.last_run_at is null or s.last_run_at<=l.completed_at);

-- Duplicate scraper registrations share the canonical scraper's actual outcome.
update public.ingestion_sources i set last_run_at=s.last_run_at,last_success_at=s.last_success_at,
 last_error=s.last_error,updated_at=now()
from public.scrape_sources s
where i.edge_function='scrape-web-sources' and i.slug=s.slug
 and s.last_run_at is not null and (i.last_run_at is null or i.last_run_at<=s.last_run_at);

reset lock_timeout;
;
