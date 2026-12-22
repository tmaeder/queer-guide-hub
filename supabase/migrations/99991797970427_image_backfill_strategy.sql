-- Image backfill: venue photos, event artwork and logos (2026-12-22).
--
-- Measured before this change:
--  * venue-imagery's website tier proposes a venue's own og:image for review;
--    humans approved 198 and rejected 3 (98.5%). Nothing scheduled it: it paged
--    by offset from an operator loop and last ran 2026-12-03, while 8,384 live
--    venues with a website have no photo.
--  * event_image_backfill was auto-paused on 2026-12-21 by three HTTP 500s that
--    coincide with an instance-wide statement-timeout storm (00:37 UTC). Its
--    yield was ~1% (4,798 events end "no_usable_evidence"); the edge function
--    now also reads a corroborated event-page og:image.
--  * enrich-logos clamped batch_size to 4, so the scheduled body asked for 100
--    and got 4: organizations ran 4 jobs a day with 619 pending. The clamp is
--    now 12 and organizations run hourly.

-- Venue photo work list memory. Not on venues: every venues UPDATE reindexes.
create table if not exists public.venue_imagery_attempts (
  venue_id uuid not null references public.venues(id) on delete cascade,
  tier text not null check (tier in ('commons', 'website')),
  decision text not null,
  why text,
  attempted_at timestamptz not null default now(),
  primary key (venue_id, tier)
);
alter table public.venue_imagery_attempts enable row level security;
revoke all on public.venue_imagery_attempts from public, anon, authenticated;
grant select, insert, update, delete on public.venue_imagery_attempts to service_role;

comment on table public.venue_imagery_attempts is
  'venue-imagery: last attempt per venue and tier. Refusals wait 90 days, errors 1 day, before the venue is offered again.';

create or replace function public.venue_imagery_candidates(p_tier text, p_limit integer)
returns setof uuid
language sql
stable
security definer
set search_path to ''
as $$
  select v.id
  from public.venues v
  left join public.venue_imagery_attempts a on a.venue_id = v.id and a.tier = p_tier
  where v.duplicate_of_id is null
    and v.closed_at is null
    and v.seo_indexable
    and not v.safety_gated
    and coalesce(v.category, '') not in ('cruising', 'toilet')
    and (v.images is null or cardinality(v.images) = 0)
    and case p_tier
          when 'website' then nullif(btrim(v.website), '') is not null
                              and (v.url_status is null or v.url_status <> 'broken')
          when 'commons' then v.latitude is not null and v.longitude is not null
          else false
        end
    and (a.venue_id is null
         or a.attempted_at < now() - case when a.decision = 'error' then interval '1 day' else interval '90 days' end)
    and not exists (select 1 from public.entity_review_queue q
                    where q.entity_type = 'venue' and q.entity_id = v.id
                      and q.field = 'cover_photo' and q.status = 'open')
  order by a.attempted_at nulls first, v.quality_score desc nulls last, v.id
  limit least(greatest(coalesce(p_limit, 1), 1), 50)
$$;
revoke all on function public.venue_imagery_candidates(text, integer) from public, anon, authenticated;
grant execute on function public.venue_imagery_candidates(text, integer) to service_role;

-- Website tier on the job runtime, hourly. The commons tier stays manual: its
-- approvals were machine-decided, so its precision is not measured.
insert into public.admin_automations
  (name, slug, action, enabled, trigger, schedule, conditions, managed_by, description, auto_pause_threshold)
values (
  'Venue photos from venue websites', 'venue_imagery_website',
  jsonb_build_object(
    'type', 'cron',
    'command', 'select public.job_enqueue_automation(''venue_imagery_website'')',
    'jobname', 'venue_imagery_website',
    'job', jsonb_build_object(
      'kind', 'invoke_function',
      'function', 'venue-imagery',
      'body', jsonb_build_object('tier', 'website', 'batch_size', 15),
      'timeout_ms', 250000)),
  true, '{"type":"schedule"}'::jsonb, '27 * * * *', '[]'::jsonb, 'system',
  'Hourly: proposes the og:image of a venue''s own website as its photo (no people, reviewed in the Venue quality queue).',
  3
)
on conflict (slug) do nothing;

do $cron$
begin
  if not exists (select 1 from cron.job where jobname = 'venue_imagery_website') then
    perform cron.schedule('venue_imagery_website', '27 * * * *',
      $cmd$select public.job_enqueue_automation('venue_imagery_website')$cmd$);
  end if;
end
$cron$;

-- Organizations logos hourly instead of daily.
update public.admin_automations set schedule = '15 * * * *'
where slug = 'enrich_logos_organizations' and schedule = '15 9 * * *';
do $cron$
declare v_jobid bigint;
begin
  select j.jobid into v_jobid from cron.job j
  join public.admin_automations a on a.slug = 'enrich_logos_organizations'
   and j.jobname = coalesce(a.action->>'jobname', a.slug);
  if v_jobid is not null then perform cron.alter_job(v_jobid, schedule => '15 * * * *'); end if;
end
$cron$;

-- Event artwork: move to the job runtime and resume after the auto-pause.
-- Soft: a row that is already adopted, or missing, is left alone.
do $event$
declare v_result text;
begin
  if exists (select 1 from public.admin_automations where slug = 'event_image_backfill') then
    v_result := public.job_runtime_adopt_invoke_automation('event_image_backfill', 'event-image-backfill');
    raise notice 'event_image_backfill: %', v_result;
    update public.admin_automations
       set enabled = true, consecutive_failures = 0
     where slug = 'event_image_backfill' and action ? 'job';
    if exists (select 1 from public.admin_automations where slug = 'event_image_backfill' and action ? 'job')
       and not exists (select 1 from cron.job where jobname = 'event_image_backfill') then
      perform cron.schedule('event_image_backfill', '3-59/5 * * * *',
        $cmd$select public.job_enqueue_automation('event_image_backfill')$cmd$);
    end if;
  end if;
end
$event$;

do $verify$
begin
  if to_regclass('public.venue_imagery_attempts') is null then
    raise exception 'image backfill: venue_imagery_attempts missing';
  end if;
  if not exists (select 1 from cron.job where jobname = 'venue_imagery_website' and active) then
    raise exception 'image backfill: no active venue_imagery_website cron';
  end if;
  if has_function_privilege('anon', 'public.venue_imagery_candidates(text, integer)', 'execute') then
    raise exception 'image backfill: candidates function reachable by anon';
  end if;
end
$verify$;
