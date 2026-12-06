-- MVCC readers retain previous complete findings until the replacement commits.
CREATE OR REPLACE FUNCTION public.run_event_quality_cluster_refresh()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_desc int; v_img int;
begin
  if not pg_try_advisory_xact_lock(hashtext('event_quality_cluster_refresh')) then
    return jsonb_build_object('skipped','already_running');
  end if;
  delete from public.event_quality_description_clusters;
  insert into public.event_quality_description_clusters(fingerprint,event_count,sample,refreshed_at)
  with normalized as materialized (
    select id,lower(regexp_replace(
      btrim(regexp_replace(coalesce(description,''),'<[^>]*>',' ','g')),
      '\s+',' ','g')) as normalized
    from public.events where duplicate_of_id is null
  ), fingerprints as materialized (
    select id,case when length(normalized)>=20 then md5(normalized) end as fingerprint
    from normalized
  )
  , repeated as materialized (
    select fingerprint,count(*)::int event_count from fingerprints
    where fingerprint is not null group by fingerprint having count(*)>1
  )
  select r.fingerprint,r.event_count,
    left(min(regexp_replace(btrim(e.description),'\s+',' ','g')),240),now()
  from repeated r join fingerprints f using(fingerprint)
  join public.events e on e.id=f.id
  group by r.fingerprint,r.event_count;
  get diagnostics v_desc = row_count;

  delete from public.event_quality_image_clusters;
  insert into public.event_quality_image_clusters(image_url,event_count,refreshed_at)
  select u.url, count(distinct e.id)::int, now()
  from public.events e cross join lateral unnest(coalesce(e.images,'{}'::text[])) u(url)
  where e.duplicate_of_id is null and nullif(btrim(u.url),'') is not null
  group by u.url having count(distinct e.id) > 1;
  get diagnostics v_img = row_count;
  return jsonb_build_object('description_clusters',v_desc,'image_clusters',v_img);
end;
$function$;


