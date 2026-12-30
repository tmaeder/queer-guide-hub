create or replace function api_private.directory_image_worker()
returns void language plpgsql set search_path = '' as $$
declare
  today date := (now() at time zone 'Europe/Zurich')::date;
  secret text;
  batch text[];
  request bigint;
  inflight int;
  slow_hosts text[];
  selected text[];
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
  -- Back off a host after repeated timeouts or overload responses.
  select array(select split_part(url,'/',3) from api_private.directory_image_queue
    where request_id is null and sent_at > now()-interval '5 minutes' and status in (0,429,503)
    group by 1 having count(*)>=3) into slow_hosts;
  for i in 1..least(6,16-inflight/80) loop
    select array(select url from api_private.directory_image_queue
      where request_id is null and (checked_on is null or checked_on<queued_on)
        and not (split_part(url,'/',3)=any(slow_hosts))
      order by md5(url) limit 80) into batch;
    if i=1 and cardinality(slow_hosts)>0 then
      -- Increase throughput gradually when recent responses succeed.
      with limits as (
        select host,case
          when count(*) filter(where status in (429,503))>=4 or count(*) filter(where status=0)>=6 then 1
          when count(*) filter(where status=200)>=14 then 15
          when count(*) filter(where status=200)>=6 then 8
          else 3 end as quota
        from unnest(slow_hosts) h(host)
        left join lateral (
          select status from api_private.directory_image_queue
          where split_part(url,'/',3)=host and checked_on=today and request_id is null
          order by sent_at desc limit 16
        ) r on true group by host
      )
      select array(select url from limits cross join lateral (
          select url from api_private.directory_image_queue
          where request_id is null and (checked_on is null or checked_on<queued_on)
            and split_part(url,'/',3)=host order by md5(url) limit quota
        ) ready limit 80) into selected;
      batch := (selected || batch)[1:80];
    end if;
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
