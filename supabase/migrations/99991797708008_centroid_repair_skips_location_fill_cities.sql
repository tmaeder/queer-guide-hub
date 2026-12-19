-- entity_location_fill nulled 605 venues' coordinates, through a second job.
--
-- When a venue's city name had no cities row, run_entity_location_fill created
-- one through city_resolve_or_create, using the venue's own coordinates as the
-- only location evidence. The new city's centre point was therefore exactly the
-- venue's point. run_venue_centroid_repair treats "venue latitude/longitude ==
-- its city's latitude/longitude" as a placeholder geocode and nulls the venue,
-- so every venue whose city the fill created was emptied on its next run:
-- 605 venues between 14:59 and 18:59 on 2026-12-19 (5 other rows in that
-- window were not linked to a fill-created city and are left alone).
--
-- 1. Restore those 605 from the repair job's own audit (venue_coord_fixes,
--    source centroid_repair), with needs_attention and geocode_attempted as
--    they were before the repair (content_revisions). The centroid_repair stamp
--    becomes 'reverted', which the repair job's "one attempt per row" selector
--    skips. This was run against prod in batches on 2026-12-19 (one statement
--    is ~0.9 s per venue, too slow for 605 at once), so here it finds nothing
--    and is kept as the record; it only touches rows still without coordinates.
-- 2. run_venue_centroid_repair skips cities created by the fill
--    (data_source = 'location-fill'). Their centre is a real venue or event
--    point, not a placeholder, so "venue sits on the centre" is expected there.
--    The same applies to cities the fill creates from events, which often carry
--    their venue's coordinates, so excluding the source covers both.
-- 3. Re-enable entity_location_fill (stopped by hand when this was found).

with fixed as (
  select distinct on (f.venue_id) f.venue_id, f.old_lat, f.old_lng, f.created_at
  from public.venue_coord_fixes f
  join public.cities c on c.id = f.city_id
  join public.venues v0 on v0.id = f.venue_id and v0.latitude is null and v0.longitude is null
   and v0.enrichment_status->'centroid_repair'->>'state' = 'nulled'
  where f.source = 'centroid_repair'
    and f.created_at >= '2026-12-19 08:00+00'
    and f.created_at <  '2026-12-20 00:00+00'
    and c.data_source = 'location-fill'
  order by f.venue_id, f.created_at desc
),
prior as (
  select distinct on (cr.source_id) cr.source_id,
         cr.before->>'needs_attention' na, cr.before->>'geocode_attempted' ga
  from public.content_revisions cr
  join fixed x on x.venue_id = cr.source_id
  where cr.source_table = 'venues'
    and 'latitude' = any(cr.changed_fields)
    and (cr.after->>'latitude') is null
    and cr.created_at between x.created_at - interval '5 seconds' and x.created_at + interval '5 seconds'
  order by cr.source_id, cr.created_at desc
)
update public.venues v
   set latitude = x.old_lat,
       longitude = x.old_lng,
       needs_attention = coalesce((p.na)::boolean, v.needs_attention),
       geocode_attempted = coalesce((p.ga)::boolean, v.geocode_attempted),
       enrichment_status = jsonb_set(v.enrichment_status, '{centroid_repair,state}', '"reverted"')
         || jsonb_build_object('centroid_repair_reverted', jsonb_build_object(
              'at', now(), 'by', 'migration:99991797708008',
              'reason', 'city centre came from this venue (created by entity_location_fill)'))
  from fixed x
  left join prior p on p.source_id = x.venue_id
 where v.id = x.venue_id;

do $patch$
declare
  v_def text := pg_get_functiondef('public.run_venue_centroid_repair(integer)'::regprocedure);
  v_from text := E'      AND v.duplicate_of_id IS NULL\n      -- one attempt per row, ever';
  v_to text := E'      AND v.duplicate_of_id IS NULL\n'
            || E'      -- a city created by entity_location_fill sits on a real venue/event point\n'
            || E'      AND c.data_source IS DISTINCT FROM ''location-fill''\n'
            || E'      -- one attempt per row, ever';
begin
  if position($a$c.data_source IS DISTINCT FROM 'location-fill'$a$ in v_def) > 0 then
    raise notice 'run_venue_centroid_repair already skips location-fill cities';
  elsif (length(v_def) - length(replace(v_def, v_from, ''))) / length(v_from) <> 1 then
    raise exception 'run_venue_centroid_repair: patch anchor not found exactly once';
  else
    execute replace(v_def, v_from, v_to);
  end if;
end $patch$;

update public.admin_automations set enabled = true, updated_at = now()
 where slug = 'entity_location_fill';
do $$
begin
  perform cron.alter_job(jobid, active := true) from cron.job where jobname = 'entity_location_fill';
end $$;

do $verify$
begin
  if position($a$c.data_source IS DISTINCT FROM 'location-fill'$a$ in regexp_replace(pg_get_functiondef('public.run_venue_centroid_repair(integer)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'P1 failed: centroid repair still nulls venues on location-fill cities';
  end if;
  if exists (
    select 1 from public.venue_coord_fixes f
    join public.cities c on c.id = f.city_id
    join public.venues v on v.id = f.venue_id
    where f.source = 'centroid_repair' and f.created_at >= '2026-12-19 08:00+00' and f.created_at < '2026-12-20 00:00+00'
      and c.data_source = 'location-fill'
      and v.latitude is null
      and v.enrichment_status->'centroid_repair'->>'state' = 'nulled') then
    raise exception 'P2 failed: a fill-caused centroid nulling was not reverted';
  end if;
  if not exists (select 1 from cron.job where jobname = 'entity_location_fill' and active) then
    raise exception 'P3 failed: entity_location_fill not active';
  end if;
end $verify$;
