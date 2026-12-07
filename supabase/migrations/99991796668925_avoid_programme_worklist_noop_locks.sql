-- Unchanged editions need neither safety recomputation nor a row lock.
-- Actual enrollment and every claimed scan retain the existing safety policy.
CREATE OR REPLACE FUNCTION public.claim_festival_programme_scans(p_limit integer DEFAULT 2, p_festival_id uuid DEFAULT NULL::uuid, p_dry_run boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_result jsonb; v_ids uuid[]; v_token uuid := gen_random_uuid();
begin
  if not p_dry_run then
    with enrollment as materialized (
    select f.id festival_id,e.id edition_id,f.country_id,f.city_id from public.festivals f
    join lateral (
      select id from public.events
      where festival_id=f.id and duplicate_of_id is null and parent_event_id is null
        and status is distinct from 'cancelled'
        and (coalesce(end_date,start_date)>=now() and start_date<now()+interval '365 days'
          or exists(select 1 from festival_programme_monitors m where m.festival_id=f.id and m.retired_at is null))
        and coalesce(end_date,start_date)-start_date<=interval '62 days'
      order by (coalesce(end_date,start_date)>=now()) desc,
        case when coalesce(end_date,start_date)>=now() then extract(epoch from start_date) else -extract(epoch from start_date) end limit 1
    ) e on true
    where f.listed and f.merged_into_id is null
      and not exists(select 1 from festival_programme_monitors m where m.festival_id=f.id and m.retired_at is not null)
      and (p_festival_id is null or f.id=p_festival_id)
      and not exists(select 1 from public.festival_programme_scans present where present.festival_id=f.id and present.edition_id=e.id)
    )
    insert into public.festival_programme_scans(festival_id,edition_id)
    select festival_id,edition_id from enrollment
    where not public.location_is_high_risk(country_id,city_id)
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
        and f.listed and f.merged_into_id is null
        and not exists(select 1 from festival_programme_monitors m where m.festival_id=f.id and m.retired_at is not null) and e.duplicate_of_id is null
        and e.status is distinct from 'cancelled' and (coalesce(e.end_date,e.start_date)>=now()
          or exists(select 1 from festival_programme_monitors m where m.festival_id=f.id and m.retired_at is null))
        and not public.location_is_high_risk(f.country_id,f.city_id)
        and coalesce((select source_urls[1] from festival_programme_monitors m where m.festival_id=f.id and m.retired_at is null),s.programme_url,e.website,f.website) ~ '^https?://'
        and coalesce((select source_urls[1] from festival_programme_monitors m where m.festival_id=f.id and m.retired_at is null),s.programme_url,e.website,f.website) !~* '^https?://(www\.)?(gayout\.com|qcal\.app|patroc\.com|gaycities\.com|queer-kalender\.nl)(/|$)'
      order by s.next_scan_at,e.start_date
      limit greatest(1,least(coalesce(p_limit,2),2))
      for update of s skip locked
    ) picked;
    update public.festival_programme_scans set lease_until=now()+interval '3 minutes',lease_token=v_token
      where festival_id=any(v_ids);
  end if;

  select coalesce(jsonb_agg(to_jsonb(work)), '[]') into v_result from (
    select f.id as festival_id,e.id as edition_id,f.name,e.title as edition_title,
      coalesce((select source_urls[1] from festival_programme_monitors m where m.festival_id=f.id and m.retired_at is null),s.programme_url,e.website,f.website) as website,s.programme_url,
      e.start_date,coalesce(e.end_date,e.start_date) as end_date,
      f.city,f.country,e.timezone,
      case when cardinality(s.pending_urls)>0 then s.pending_urls
        else array[coalesce((select source_urls[1] from festival_programme_monitors m where m.festival_id=f.id and m.retired_at is null),s.programme_url,e.website,f.website)] end as pending_urls,
      coalesce(s.visited_urls,'{}') as visited_urls,v_token as lease_token,
      coalesce((select source_urls from festival_programme_monitors m where m.festival_id=f.id and m.retired_at is null),'{}') as monitor_urls
    from public.festivals f
    join lateral (
      select * from public.events
      where festival_id=f.id and duplicate_of_id is null and parent_event_id is null
        and status is distinct from 'cancelled'
        and (coalesce(end_date,start_date)>=now() and start_date<now()+interval '365 days'
          or exists(select 1 from festival_programme_monitors m where m.festival_id=f.id and m.retired_at is null))
        and coalesce(end_date,start_date)-start_date<=interval '62 days'
      order by (coalesce(end_date,start_date)>=now()) desc,
        case when coalesce(end_date,start_date)>=now() then extract(epoch from start_date) else -extract(epoch from start_date) end limit 1
    ) e on true
    left join public.festival_programme_scans s on s.festival_id=f.id
    where f.listed and f.merged_into_id is null
      and not exists(select 1 from festival_programme_monitors m where m.festival_id=f.id and m.retired_at is not null)
      and not public.location_is_high_risk(f.country_id,f.city_id)
      and coalesce((select source_urls[1] from festival_programme_monitors m where m.festival_id=f.id and m.retired_at is null),s.programme_url,e.website,f.website) ~ '^https?://'
        and coalesce((select source_urls[1] from festival_programme_monitors m where m.festival_id=f.id and m.retired_at is null),s.programme_url,e.website,f.website) !~* '^https?://(www\.)?(gayout\.com|qcal\.app|patroc\.com|gaycities\.com|queer-kalender\.nl)(/|$)'
      and (p_festival_id is null or f.id=p_festival_id)
      and (p_dry_run or f.id=any(v_ids))
    order by coalesce(s.next_scan_at,'1970-01-01'),e.start_date
    limit greatest(1,least(coalesce(p_limit,2),2))
  ) work;
  return v_result;
end $function$
;
