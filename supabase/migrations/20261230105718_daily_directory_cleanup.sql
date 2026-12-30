create table api_private.directory_check_runs (
  run_day date primary key,
  request_id bigint not null,
  urls text[] not null,
  checked_at timestamptz,
  statuses int[],
  changed_fields int
);

create table api_private.directory_check_backup (
  run_day date not null, entity text not null, row_id uuid not null,
  field text not null, original jsonb not null,
  primary key(run_day,entity,row_id,field)
);

create view api_private.directory_check_fields as
select 'events' as entity, id, updated_at, f.field, f.url
from public.events cross join lateral (
  select 'website' as field, website as url union all select 'ticket_url' as field, ticket_url as url union all select 'images' as field, unnest(images) as url union all select 'logo_url' as field, logo_url as url
) f where f.url is not null
union all
select 'festivals' as entity, id, updated_at, f.field, f.url
from public.festivals cross join lateral (
  select 'website' as field, website as url union all select 'ticket_url' as field, ticket_url as url union all select 'images' as field, unnest(images) as url
) f where f.url is not null
union all
select 'venues' as entity, id, updated_at, f.field, f.url
from public.venues cross join lateral (
  select 'website' as field, website as url union all select 'booking_url' as field, booking_url as url union all select 'images' as field, unnest(images) as url union all select 'logo_url' as field, logo_url as url
) f where f.url is not null
union all
select 'organizations' as entity, id, updated_at, f.field, f.url
from public.organizations cross join lateral (
  select 'website' as field, website as url union all select 'images' as field, unnest(images) as url union all select 'logo_url' as field, logo_url as url union all select 'cover_image_url' as field, cover_image_url as url
) f where f.url is not null
union all
select 'hotels' as entity, id, updated_at, f.field, f.url
from public.hotels cross join lateral (
  select 'website' as field, website as url union all select 'booking_url' as field, booking_url as url union all select 'images' as field, unnest(images) as url
) f where f.url is not null;

revoke all on api_private.directory_check_runs, api_private.directory_check_backup,
  api_private.directory_check_fields from public, anon, authenticated;

create function api_private.start_directory_check()
returns void language plpgsql set search_path = '' as $$
declare
  today date := (now() at time zone 'Europe/Zurich')::date;
  sample text[];
  secret text;
  request bigint;
begin
  if exists(select from api_private.directory_check_runs where run_day=today) then return; end if;
  select decrypted_secret into strict secret from vault.decrypted_secrets where name='internal_invoke_secret';
  -- Recheck missing images first. Reserve half the remaining sample for older URLs.
  with recent as (
    select url,max(run_day) last_seen,max(run_day) filter(where statuses[n] in (404,410)) missing
    from api_private.directory_check_runs r, unnest(r.urls) with ordinality u(url,n)
    where run_day >= today-30 group by url
  ), candidates as (
    select url,max(updated_at) modified from api_private.directory_check_fields
    where field in ('images','logo_url','cover_image_url') and url like 'https://%'
      and length(url) <= 2000
    group by url
  ), ranked as (
    select url, row_number() over (
      partition by modified >= now()-interval '1 day'
      order by (missing=today-1) is true desc,last_seen nulls first,md5(url||today::text)
    ) as rank, (missing=today-1) is true as retry
    from candidates left join recent using(url)
  )
  select array(select url from ranked order by retry desc nulls last,rank limit 80) into sample;
  request := net.http_post(
    url:='https://xqeacpakadqfxjxjcewc.supabase.co/functions/v1/directory-image-check',
    headers:=jsonb_build_object('Content-Type','application/json','x-internal-secret',secret),
    body:=jsonb_build_object('urls',sample),timeout_milliseconds:=90000);
  insert into api_private.directory_check_runs(run_day,request_id,urls) values(today,request,sample);
end;
$$;

create function api_private.finish_directory_check()
returns void language plpgsql set search_path = '' as $$
declare
  today date := (now() at time zone 'Europe/Zurich')::date;
  run api_private.directory_check_runs;
  codes int[];
  dead text[];
  entry record;
  original jsonb;
  changed int := 0;
  directories text[];
begin
  select * into strict run from api_private.directory_check_runs where run_day=today for update;
  if run.checked_at is not null then return; end if;
  select array(select jsonb_array_elements_text(content::jsonb)::int)
  into codes from net._http_response where id=run.request_id and status_code=200;
  if cardinality(codes) is distinct from cardinality(run.urls) then
    raise exception 'Invalid or missing image check response %',run.request_id;
  end if;
  select array(
    select url from unnest(run.urls) with ordinality u(url,n) where codes[n] in (404,410)
    intersect
    select url from api_private.directory_check_runs r,unnest(r.urls) with ordinality u(url,n)
    where run_day=today-1 and statuses[n] in (404,410)
  ) into dead;
  select array(select host from public.listing_source_hosts where kind='listing' and path_prefix='')
    into directories;

  for entry in
    select distinct entity,id,field,url from api_private.directory_check_fields
    where case when field in ('website','ticket_url','booking_url') then
      public.clean_directory_destination(url,entity,field) is distinct from url
      or ((field='ticket_url' or (entity='events' and field='website')) and public.url_host(url)=any(directories))
    else public.rejected_directory_image(url) or url=any(dead) end
  loop
    execute format('select to_jsonb(%I) from public.%I where id=$1 for update',entry.field,entry.entity)
      into original using entry.id;
    if original is null then continue; end if;
    if entry.field='images' then
      if not original ? entry.url then continue; end if;
    elsif original <> to_jsonb(entry.url) then continue;
    end if;

    insert into api_private.directory_check_backup values(today,entry.entity,entry.id,entry.field,original)
      on conflict do nothing;
    if entry.field='images' then
      execute format('update public.%I set images=array_remove(images,$1) where id=$2',entry.entity)
        using entry.url,entry.id;
    else
      execute format('update public.%I set %I=$1 where id=$2',entry.entity,entry.field)
        using case when entry.field in ('website','ticket_url','booking_url')
          and not ((entry.field='ticket_url' or (entry.entity='events' and entry.field='website')) and public.url_host(entry.url)=any(directories))
          then public.clean_directory_destination(entry.url,entry.entity,entry.field) end,entry.id;
    end if;
    changed := changed+1;
  end loop;
  update api_private.directory_check_runs set checked_at=clock_timestamp(),statuses=codes,
    changed_fields=changed where run_day=today;
  delete from api_private.directory_check_runs where run_day<today-31;
end;
$$;

revoke all on function api_private.start_directory_check(),api_private.finish_directory_check()
  from public,anon,authenticated;

-- pg_cron uses UTC. Only one of the two hours matches Zurich local time.
select cron.schedule('directory_check_start','30 4,5 * * *',
  $job$select api_private.start_directory_check() where extract(hour from now() at time zone 'Europe/Zurich')=6$job$);
select cron.schedule('directory_check_finish','35 4,5 * * *',
  $job$select api_private.finish_directory_check() where extract(hour from now() at time zone 'Europe/Zurich')=6$job$);
