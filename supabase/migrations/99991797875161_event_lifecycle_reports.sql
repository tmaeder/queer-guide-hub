-- Shared expiry for archive batches and location review. A missing end means
-- one local calendar day after the start, including across DST transitions.
create function api_private.event_location_expires_at(
  p_start timestamptz, p_end timestamptz, p_timezone text
)
returns timestamptz language sql stable set search_path = '' as $$
  select coalesce(p_end, (
    select ((p_start at time zone z.name) + interval '1 day') at time zone z.name
    from (select coalesce((
      select name from pg_catalog.pg_timezone_names where name = p_timezone
    ), 'UTC') as name) z
  ));
$$;

create table public.event_lifecycle_reports (
  id uuid primary key default gen_random_uuid(),
  cutoff timestamptz not null default now(),
  candidates jsonb not null,
  applied_at timestamptz,
  archived_count integer
);
alter table public.event_lifecycle_reports enable row level security;
revoke all on public.event_lifecycle_reports from public, anon, authenticated;
grant select, insert, update on public.event_lifecycle_reports to service_role;
create policy event_lifecycle_operator on public.event_lifecycle_reports
  for all to service_role using (true) with check (true);

create function public.preview_event_lifecycle(p_limit integer default 100)
returns table (report_id uuid, candidates_count integer)
language sql set search_path = '' as $$
  with due as (
    select e.id, location.expires_at
    from public.events e
    cross join lateral (select api_private.event_location_expires_at(e.start_date,e.end_date,e.timezone) as expires_at) location
    where e.status = 'active' and e.review_status is distinct from 'archived'
      and e.duplicate_of_id is null
      and coalesce(e.end_date,e.start_date) < now()
      and location.expires_at < now()
    order by coalesce(e.end_date,e.start_date),e.id
    limit greatest(1,least(coalesce(p_limit,100),100))
  )
  insert into public.event_lifecycle_reports (candidates)
  select jsonb_agg(jsonb_build_object('id',id,'expires_at',expires_at)) from due
  having count(*) > 0
  returning id,jsonb_array_length(candidates);
$$;

create function public.apply_event_lifecycle(p_report_id uuid, p_apply boolean default false)
returns integer language plpgsql set search_path = '' as $$
declare
  report public.event_lifecycle_reports%rowtype;
  archived integer;
begin
  if p_apply is distinct from true then
    raise exception 'Event lifecycle requires explicit apply';
  end if;

  select * into strict report from public.event_lifecycle_reports where id=p_report_id for update;
  if report.applied_at is not null then return report.archived_count; end if;

  update public.events e set status='completed',updated_at=now()
  from jsonb_to_recordset(report.candidates) as candidate(id uuid,expires_at timestamptz)
  where e.id=candidate.id and e.status='active' and e.review_status is distinct from 'archived'
    and e.duplicate_of_id is null
    and candidate.expires_at < report.cutoff
    and api_private.event_location_expires_at(e.start_date,e.end_date,e.timezone)=candidate.expires_at;
  get diagnostics archived = row_count;

  update public.event_lifecycle_reports set applied_at=now(),archived_count=archived where id=p_report_id;
  return archived;
end;
$$;

revoke all on function public.preview_event_lifecycle(integer),public.apply_event_lifecycle(uuid,boolean)
  from public, anon, authenticated;
grant execute on function public.preview_event_lifecycle(integer),public.apply_event_lifecycle(uuid,boolean)
  to service_role;

-- Preserve the legacy deindexing pass. Completion moves to the report-based worker.
create or replace function api_private.run_event_date_lifecycle()
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  batch_count integer;
  deindexed_count integer := 0;
begin
  perform public.assert_admin_or_internal();
  set local statement_timeout = 0;

  loop
    with due as (
      select id from public.events
      where duplicate_of_id is null and seo_indexable is true
        and coalesce(end_date,start_date) < now() - interval '180 days'
      order by id limit 300
    ), updated as (
      update public.events e set seo_indexable=false,updated_at=now()
      from due where e.id=due.id returning e.id
    ), signals as (
      insert into public.entity_existence_signals (entity_type,entity_id,signal_kind,verdict,weight,source,details)
      select 'event',id,'date_lifecycle','dead',0.6,'run_event_date_lifecycle',
             jsonb_build_object('reason','event_ended_over_180d')
      from updated returning 1
    )
    select count(*) into batch_count from signals;
    deindexed_count := deindexed_count + batch_count;
    exit when batch_count < 300;
  end loop;

  return jsonb_build_object('completed',0,'deindexed',deindexed_count);
end;
$$;

-- Suppress only venue-link location issues. Preserve historical editorial issues.
create or replace view public.admin_review_src_event_quality with(security_invoker=true) as
 select s.id,'event-quality'::text queue_type,'events'::text content_type,e.title,s.issue_code subtitle,
 'pending'::text status,null::numeric confidence_score,s.detected_at created_at,'event-quality'::text source,
 s.event_id entity_id,'events'::text entity_table,false has_diff,null::uuid reporter_id,
 jsonb_build_object('evidence',s.evidence,'severity',s.severity,'issue_code',s.issue_code,'dimension',s.dimension,'workflow','event-quality') meta,
 null::text flag_type,jsonb_build_object('risk',case when s.severity in ('critical','high') then 'safety' else 'integrity' end,'severity',s.severity) risk_flags
 from public.event_quality_issues s join public.events e on e.id=s.event_id where s.status='open' and e.duplicate_of_id is null
 and (s.issue_code <> 'NAMED_VENUE_UNLINKED' or (e.status not in ('completed','archived','cancelled')
   and e.review_status is distinct from 'archived'
   and coalesce(api_private.event_location_expires_at(e.start_date,e.end_date,e.timezone) >= now(),true)));
revoke all on public.admin_review_src_event_quality from public,anon,authenticated;

-- The worklist and claimers use cached cases. Recheck before displaying,
-- exporting, or taking a research lease, even between cache refreshes.
create function api_private.location_review_event_is_current(p_family text,p_item jsonb)
returns boolean language sql stable set search_path = '' as $$
  select case when p_family = 'venue' and p_item->>'entity_table' = 'events'
    and pg_input_is_valid(p_item->>'entity_id','uuid') then not exists (
      select 1 from public.events e where e.id=(p_item->>'entity_id')::uuid
      and (e.status in ('completed','archived','cancelled') or e.review_status='archived'
        or api_private.event_location_expires_at(e.start_date,e.end_date,e.timezone) < now())
    ) else true end;
$$;

do $$
declare
  patch record;
  definition text;
begin
  for patch in select * from (values
    ('api_private.get_admin_review_worklist(text[],text,text,text,integer,integer)',
     'FROM public.admin_review_case_worklist c WHERE c.source_keys <@ v_sources'),
    ('public.claim_admin_review_research_jobs(integer)',
     'where c.active and c.fingerprint=j.fingerprint'),
    ('public.process_admin_review_local_research(integer)',
     'where c.active and c.family=''venue'' and c.fingerprint=j.fingerprint')
  ) as patches(signature,anchor) loop
    definition := pg_get_functiondef(patch.signature::regprocedure);
    if (length(definition)-length(replace(definition,patch.anchor,''))) <> length(patch.anchor) then
      raise exception 'Expected exactly one location review anchor in %',patch.signature;
    end if;
    execute replace(definition,patch.anchor,patch.anchor || ' and api_private.location_review_event_is_current(c.family,c.item)');
  end loop;
end;
$$;
