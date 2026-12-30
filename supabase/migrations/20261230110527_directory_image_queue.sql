create table api_private.directory_image_queue (
  url text primary key,
  revision text not null,
  queued_on date not null,
  checked_on date,
  status int,
  confirmed_missing boolean not null default false,
  request_id bigint,
  position int,
  sent_at timestamptz,
  attempts int not null default 0
);
revoke all on api_private.directory_image_queue from public,anon,authenticated;
create index directory_image_pending on api_private.directory_image_queue (md5(url))
  where request_id is null and (checked_on is null or checked_on < queued_on);
create index directory_image_inflight on api_private.directory_image_queue(request_id) where request_id is not null;

create or replace function api_private.start_directory_check()
returns void language plpgsql set search_path = '' as $$
declare
  today date := (now() at time zone 'Europe/Zurich')::date;
begin
  if not pg_try_advisory_xact_lock(71621501) then return; end if;
  -- Include edits that reuse the same URL, and URLs newly shared by another record.
  create temporary table directory_snapshot on commit drop as
    select url,md5(string_agg(entity||id::text||field||coalesce(updated_at::text,''),
       ',' order by entity,id,field)) revision
    from api_private.directory_check_fields
    where field in ('images','logo_url','cover_image_url')
    group by url;
  delete from api_private.directory_image_queue q
    where not exists(select from directory_snapshot s where s.url=q.url);
  insert into api_private.directory_image_queue as q(url,revision,queued_on)
    select url,revision,today from directory_snapshot
  on conflict(url) do update set revision=excluded.revision,queued_on=today,attempts=0
  where q.checked_on<today and (q.revision<>excluded.revision or q.status in (404,410,0,429,408)
    or q.status>=500);
  perform cron.alter_job((select jobid from cron.job where jobname='directory_image_worker'),active:=true);
end;
$$;

create function api_private.directory_image_worker()
returns void language plpgsql set search_path = '' as $$
declare
  today date := (now() at time zone 'Europe/Zurich')::date;
  secret text;
  batch text[];
  request bigint;
  inflight int;
begin
  if not pg_try_advisory_xact_lock(71621501) then return; end if;
  with responses as materialized (
    select r.id,case when r.status_code=200 then r.content::jsonb end as statuses
    from net._http_response r join
      (select distinct request_id from api_private.directory_image_queue where request_id is not null) p
      on p.request_id=r.id
  ), results as (
    select q.url,(r.statuses->>(q.position-1))::int as code
    from api_private.directory_image_queue q left join responses r on q.request_id=r.id
    where q.request_id is not null and (r.id is not null or q.sent_at<now()-interval '2 minutes')
  )
  update api_private.directory_image_queue q set
    status=case when code is null and attempts<3 then q.status else coalesce(code,0) end,
    checked_on=case when code is null and attempts<3 then q.checked_on else today end,
    confirmed_missing=coalesce(code in (404,410) and q.status in (404,410) and q.checked_on=today-1,false),
    request_id=null,position=null
  from results where results.url=q.url;

  select count(*) into inflight from api_private.directory_image_queue where request_id is not null;
  select decrypted_secret into strict secret from vault.decrypted_secrets where name='internal_invoke_secret';
  for i in 1..least(6,16-inflight/80) loop
    select array(select url from api_private.directory_image_queue
      where request_id is null and (checked_on is null or checked_on<queued_on)
      order by md5(url) limit 80) into batch;
    if cardinality(batch)=0 then
      if inflight=0 and i=1 then
        perform api_private.finish_directory_check();
        perform cron.alter_job((select jobid from cron.job where jobname='directory_image_worker'),active:=false);
      end if;
      exit;
    end if;
    request := net.http_post(
      url:='https://xqeacpakadqfxjxjcewc.supabase.co/functions/v1/directory-image-check',
      headers:=jsonb_build_object('Content-Type','application/json','x-internal-secret',secret),
      body:=jsonb_build_object('urls',batch),timeout_milliseconds:=90000);
    update api_private.directory_image_queue q set request_id=request,position=u.n,
      sent_at=now(),attempts=attempts+1
      from unnest(batch) with ordinality u(url,n) where q.url=u.url;
  end loop;
end;
$$;
revoke all on function api_private.directory_image_worker() from public,anon,authenticated;
select cron.schedule('directory_image_worker','5 seconds','select api_private.directory_image_worker()');

create or replace function api_private.finish_directory_check()
returns void language plpgsql set search_path = '' as $$
declare
  today date := (now() at time zone 'Europe/Zurich')::date;
  dead text[];
  entry record;
  original jsonb;
  changed int := 0;
  directories text[];
begin
  select array(select url from api_private.directory_image_queue
    where confirmed_missing and checked_on=today) into dead;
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

  insert into api_private.directory_check_runs(run_day,request_id,urls,checked_at,changed_fields)
    values(today,0,'{}',clock_timestamp(),changed)
    on conflict(run_day) do update set checked_at=excluded.checked_at,
      changed_fields=coalesce(api_private.directory_check_runs.changed_fields,0)+excluded.changed_fields;
  delete from api_private.directory_check_runs where run_day<today-31;
end;
$$;
select cron.unschedule('directory_check_finish');
select api_private.start_directory_check();
