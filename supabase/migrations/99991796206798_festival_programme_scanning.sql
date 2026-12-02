-- Official-site programme discovery. Source pages enter the standard event pipeline;
-- text-only extraction is always held for human review by pipeline-validate.
create table public.festival_programme_scans (
  festival_id uuid primary key references public.festivals(id) on delete cascade,
  edition_id uuid not null references public.events(id) on delete cascade,
  programme_url text,
  pending_urls text[] not null default '{}',
  visited_urls text[] not null default '{}',
  next_scan_at timestamptz not null default now(),
  last_scanned_at timestamptz,
  last_status text not null default 'pending',
  last_result jsonb not null default '{}',
  lease_until timestamptz,
  lease_token uuid
);
alter table public.festival_programme_scans enable row level security;
revoke all on public.festival_programme_scans from public,anon,authenticated;
grant all on public.festival_programme_scans to service_role;
create index festival_programme_scans_due on public.festival_programme_scans(next_scan_at);
create index festival_programme_scans_edition on public.festival_programme_scans(edition_id);

create or replace function public.claim_festival_programme_scans(
  p_limit integer default 2, p_festival_id uuid default null, p_dry_run boolean default false
) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_result jsonb; v_ids uuid[]; v_token uuid := gen_random_uuid();
begin
  if not p_dry_run then
    insert into public.festival_programme_scans(festival_id,edition_id)
    select f.id,e.id from public.festivals f
    join lateral (
      select id from public.events
      where festival_id=f.id and duplicate_of_id is null and parent_event_id is null
        and status is distinct from 'cancelled'
        and coalesce(end_date,start_date)>=now() and start_date<now()+interval '365 days'
        and coalesce(end_date,start_date)-start_date<=interval '62 days'
      order by start_date limit 1
    ) e on true
    where f.listed and f.merged_into_id is null
      and not public.location_is_high_risk(f.country_id,f.city_id)
      and (p_festival_id is null or f.id=p_festival_id)
    on conflict(festival_id) do update set
      edition_id=excluded.edition_id,pending_urls='{}',visited_urls='{}',next_scan_at=now()
    where festival_programme_scans.edition_id<>excluded.edition_id;
  end if;

  if not p_dry_run then
    select array_agg(festival_id) into v_ids from (
      select s.festival_id from public.festival_programme_scans s
      join public.festivals f on f.id=s.festival_id
      join public.events e on e.id=s.edition_id
      where (p_festival_id is null or s.festival_id=p_festival_id)
        and (p_festival_id is not null or s.next_scan_at<=now())
        and (s.lease_until is null or s.lease_until<now())
        and f.listed and f.merged_into_id is null and e.duplicate_of_id is null
        and e.status is distinct from 'cancelled' and coalesce(e.end_date,e.start_date)>=now()
        and not public.location_is_high_risk(f.country_id,f.city_id)
        and coalesce(s.programme_url,e.website,f.website) ~ '^https?://'
        and coalesce(s.programme_url,e.website,f.website) !~* '^https?://(www\.)?(gayout\.com|qcal\.app|patroc\.com|gaycities\.com|queer-kalender\.nl)(/|$)'
      order by s.next_scan_at,e.start_date
      limit greatest(1,least(coalesce(p_limit,2),2))
      for update of s skip locked
    ) picked;
    update public.festival_programme_scans set lease_until=now()+interval '3 minutes',lease_token=v_token
      where festival_id=any(v_ids);
  end if;

  select coalesce(jsonb_agg(to_jsonb(work)), '[]') into v_result from (
    select f.id as festival_id,e.id as edition_id,f.name,e.title as edition_title,
      coalesce(s.programme_url,e.website,f.website) as website,s.programme_url,
      e.start_date,coalesce(e.end_date,e.start_date) as end_date,
      f.city,f.country,e.timezone,
      case when cardinality(s.pending_urls)>0 then s.pending_urls
        else array[coalesce(s.programme_url,e.website,f.website)] end as pending_urls,
      coalesce(s.visited_urls,'{}') as visited_urls,v_token as lease_token
    from public.festivals f
    join lateral (
      select * from public.events
      where festival_id=f.id and duplicate_of_id is null and parent_event_id is null
        and status is distinct from 'cancelled'
        and coalesce(end_date,start_date)>=now() and start_date<now()+interval '365 days'
        and coalesce(end_date,start_date)-start_date<=interval '62 days'
      order by start_date limit 1
    ) e on true
    left join public.festival_programme_scans s on s.festival_id=f.id
    where f.listed and f.merged_into_id is null
      and not public.location_is_high_risk(f.country_id,f.city_id)
      and coalesce(s.programme_url,e.website,f.website) ~ '^https?://'
        and coalesce(s.programme_url,e.website,f.website) !~* '^https?://(www\.)?(gayout\.com|qcal\.app|patroc\.com|gaycities\.com|queer-kalender\.nl)(/|$)'
      and (p_festival_id is null or f.id=p_festival_id)
      and (p_dry_run or f.id=any(v_ids))
    order by coalesce(s.next_scan_at,'1970-01-01'),e.start_date
    limit greatest(1,least(coalesce(p_limit,2),2))
  ) work;
  return v_result;
end $$;
revoke all on function public.claim_festival_programme_scans(integer,uuid,boolean) from public,anon,authenticated;
grant execute on function public.claim_festival_programme_scans(integer,uuid,boolean) to service_role;

insert into public.pipeline_explanations(key,title,body,what_now,severity) values (
  'pipeline-validate:W_FESTIVAL_PROGRAMME_TEXT_REVIEW',
  'Verify the festival programme source',
  'This programme item was extracted from ordinary publisher text. Its title and complete date occur literally on the source page, but it still requires editorial verification before publication. No start time has been inferred.',
  'Open the source URL. Verify the event title, date, time and location, add missing times, and check the parent festival edition before approving.',
  'warning'
) on conflict(key) do update set title=excluded.title,body=excluded.body,what_now=excluded.what_now,severity=excluded.severity;

insert into public.llm_budget(caller_key,daily_cap) values ('festival-programme',100)
on conflict(caller_key) do nothing;

insert into public.admin_automations(slug,name,description,managed_by,enabled,trigger,conditions,action,schedule)
values ('festival_programme_scan','Scan official festival programmes',
  'Every 15 minutes: scan two due official festival sites, at most eight pages each. Persist crawl progress, validate edition dates, stage source-linked events through existing event ingestion. Text extraction capped at 100 calls/day and held for human review. Status, failures and crawl caps recorded per festival.',
  'system',true,'{"type":"schedule"}','[]',
  jsonb_build_object('type','cron','jobname','festival-programme-scan','command',$cmd$
    select net.http_post(
      url := 'https://xqeacpakadqfxjxjcewc.supabase.co/functions/v1/source-festival-programme',
      headers := jsonb_build_object('Content-Type','application/json',
        'x-internal-secret',(select decrypted_secret from vault.decrypted_secrets where name='internal_invoke_secret')),
      body := '{"limit":2}'::jsonb,timeout_milliseconds := 120000);
  $cmd$),'7,22,37,52 * * * *')
on conflict(slug) do update set name=excluded.name,description=excluded.description,
 action=excluded.action,schedule=excluded.schedule,updated_at=now();

insert into public.ingestion_sources(name,slug,source_type,target_table,edge_function,is_enabled,requires_api_key,schedule)
values ('Official festival programmes','festival-programme','scraper','events','source-festival-programme',true,false,'7,22,37,52 * * * *')
on conflict(slug) do update set edge_function=excluded.edge_function,
 schedule=excluded.schedule,updated_at=now();

select public.sync_automations_to_cron(true);

do $$ begin
  if has_table_privilege('anon','public.festival_programme_scans','SELECT')
    or has_function_privilege('authenticated','public.claim_festival_programme_scans(integer,uuid,boolean)','EXECUTE') then
    raise exception 'Festival scanner private access contract failed';
  end if;
  if not exists(select 1 from cron.job where jobname='festival-programme-scan' and active) then
    raise exception 'Festival scanner schedule missing';
  end if;
end $$;
