-- Bound regex work so each cache warm-up commits progress instead of rolling back.
-- Avoid unindexed anti-joins over the full event fingerprint cache.
CREATE OR REPLACE FUNCTION public.run_event_quality_cluster_refresh()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_desc int; v_img int; v_queued int; v_filled int; v_backlog int;
begin
  if not pg_try_advisory_xact_lock(hashtext('event_quality_cluster_refresh')) then
    return jsonb_build_object('skipped','already_running');
  end if;
  -- md5 over every description is cheap; the two regexes are not (44M chars).
  -- They only run for events whose description changed since the last refresh.
  create temp table _raw on commit drop as
    select id, md5(coalesce(description,'')) as description_md5
    from public.events where duplicate_of_id is null;
  create unique index on _raw(id);
  analyze _raw;
  create temp table _stale on commit drop as
    select r.id from _raw r
    left join api_private.event_description_fingerprints c on c.event_id = r.id
    where c.description_md5 is distinct from r.description_md5;
  create unique index on _stale(id);
  analyze _stale;
  insert into api_private.event_description_fingerprints(event_id, description_md5, fingerprint, computed_at)
  select e.id, md5(coalesce(e.description,'')),
         case when length(x.n) >= 20 then md5(x.n) end, now()
  from (select id from _stale order by id limit 250) s
  join public.events e on e.id = s.id
  cross join lateral (select lower(regexp_replace(
           btrim(regexp_replace(coalesce(e.description,''),'<[^>]*>',' ','g')),
           '\s+',' ','g')) as n) x
  on conflict (event_id) do update
    set description_md5 = excluded.description_md5,
        fingerprint = excluded.fingerprint,
        computed_at = excluded.computed_at;
  get diagnostics v_filled = row_count;
  v_backlog := greatest((select count(*) from _stale)::int - v_filled, 0);
  if v_backlog > 0 then
    -- A partial cache would undercount clusters and queue rescans for events whose
    -- membership did not change. Keep the previous snapshot until the cache is whole.
    return jsonb_build_object('warming', true, 'fingerprints_computed', v_filled, 'backlog', v_backlog);
  end if;
  delete from api_private.event_description_fingerprints c
  where not exists (select 1 from _raw r where r.id = c.event_id);

  create temp table _fp on commit drop as
    select r.id, c.fingerprint
    from _raw r join api_private.event_description_fingerprints c on c.event_id = r.id;
  create temp table _img on commit drop as
    select distinct e.id, u.url
    from public.events e cross join lateral unnest(coalesce(e.images,'{}'::text[])) u(url)
    where e.duplicate_of_id is null and nullif(btrim(u.url),'') is not null;
  create index on _fp(fingerprint,id);
  create index on _img(url,id);
  analyze _fp;
  analyze _img;
  create temp table _old_desc on commit drop as
    select fingerprint, event_count from public.event_quality_description_clusters;
  create temp table _old_img on commit drop as
    select image_url, event_count from public.event_quality_image_clusters;

  delete from public.event_quality_description_clusters;
  insert into public.event_quality_description_clusters(fingerprint,event_count,sample,refreshed_at)
  with repeated as materialized (
    select fingerprint,count(*)::int event_count from _fp
    where fingerprint is not null group by fingerprint having count(*)>1
  )
  select r.fingerprint,r.event_count,
    left(min(regexp_replace(btrim(e.description),'\s+',' ','g')),240),now()
  from repeated r join _fp f using(fingerprint)
  join public.events e on e.id=f.id
  group by r.fingerprint,r.event_count;
  get diagnostics v_desc = row_count;

  delete from public.event_quality_image_clusters;
  insert into public.event_quality_image_clusters(image_url,event_count,refreshed_at)
  select url, count(*)::int, now() from _img group by url having count(*) > 1;
  get diagnostics v_img = row_count;

  -- Only events whose cluster membership changed need a new assessment.
  insert into api_private.event_quality_cluster_rescan(event_id)
  select f.id from _fp f
  where f.fingerprint in (
    select coalesce(n.fingerprint, o.fingerprint)
    from public.event_quality_description_clusters n
    full join _old_desc o on o.fingerprint = n.fingerprint
    where n.event_count is distinct from o.event_count)
  union
  select i.id from _img i
  where i.url in (
    select coalesce(n.image_url, o.image_url)
    from public.event_quality_image_clusters n
    full join _old_img o on o.image_url = n.image_url
    where n.event_count is distinct from o.event_count)
  on conflict do nothing;
  get diagnostics v_queued = row_count;

  return jsonb_build_object('description_clusters',v_desc,'image_clusters',v_img,
                            'events_queued',v_queued,'fingerprints_computed',v_filled);
end;
$function$

;
update public.admin_automations set schedule='18,48 * * * *',updated_at=now() where slug='event_quality_cluster_refresh';
