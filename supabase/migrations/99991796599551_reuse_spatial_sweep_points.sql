CREATE OR REPLACE FUNCTION public.geo_containment_violations(p_limit integer DEFAULT NULL::integer)
 RETURNS TABLE(entity_type text, entity_id uuid, entity_name text, claimed_iso text, actual_iso text, match_kind text, violation_class text, latitude numeric, longitude numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'extensions'
 SET work_mem TO '64MB'
AS $function$
  with rows_ as materialized (
    select 'venue'::text t, v.id, v.name::text nm,
           v.latitude::numeric lat, v.longitude::numeric lng, co.code claimed
      from venues v join countries co on co.id = v.country_id
     where v.duplicate_of_id is null and v.latitude is not null and v.longitude is not null
    union all
    select 'event', e.id, e.title::text, e.latitude::numeric, e.longitude::numeric, co.code
      from events e join countries co on co.id = e.country_id
     where e.duplicate_of_id is null and e.latitude is not null and e.longitude is not null
    union all
    select 'organization', o.id, o.name::text, o.latitude::numeric, o.longitude::numeric, co.code
      from organizations o join countries co on co.id = o.country_id
     where o.latitude is not null and o.longitude is not null
    union all
    select 'hotel', h.id, h.name::text, h.latitude::numeric, h.longitude::numeric, co.code
      from hotels h join countries co on co.id = h.country_id
     where h.latitude is not null and h.longitude is not null
  ), points as materialized (
    select distinct lat,lng from rows_
  ), pt as (
    select r.*, ST_SetSRID(ST_MakePoint(r.lng::float8, r.lat::float8), 4326) g from points r
  ), hit as (
    select p.*, c.iso_a2 as inside_iso, (c.cid is not null) as inside_any
      from pt p
      left join lateral (
        select c.id cid, c.iso_a2
          from geo_boundary_cells c
         where c.geom && p.g and ST_Contains(c.geom, p.g)
         -- a real country outranks a disputed feature when both contain the point
         order by (c.iso_a2 is null)
         limit 1
      ) c on true
  ), near as materialized (
    -- Order by the GIST-backed geometry KNN operator, then measure only the ONE
    -- winner in metres. Putting ST_DWithin(geography) in the predicate instead
    -- scans all 12k cells per row and was measured to time out.
    select h.*, n.iso_a2 near_iso, n.d near_m
      from hit h
      left join lateral (
        select c.iso_a2, ST_Distance(c.geom::geography, h.g::geography) d
          from geo_boundary_cells c
         where not h.inside_any
         order by c.geom <-> h.g
         limit 1
      ) n on true
  ), resolved as materialized (
    select near.*,
           case when inside_any then inside_iso
                when near_m is not null and near_m <= 5000 then near_iso
                else null end as actual,
           case when inside_any then 'contains'
                when near_m is not null and near_m <= 5000 then 'nearest'
                else 'none' end as kind
      from near
  ), entities as (
    select r.*,p.g,p.actual,p.kind from rows_ r join resolved p using(lat,lng)
  ), equivalences as materialized (
    select claimed,actual,public.geo_countries_equivalent(claimed,actual) equivalent
    from (select distinct claimed,actual from entities where kind<>'none' and actual is not null) pairs
  ), flagged as materialized (
    select e.* from entities e left join equivalences q
      on q.actual=e.actual and q.claimed is not distinct from e.claimed
     where e.kind = 'none'
        or e.actual is null
        or not q.equivalent
  ), bordered as materialized (
    -- BORDER TOLERANCE. A 1:10m boundary generalises a land border exactly as it
    -- generalises a coastline, so a venue in a border town lands a few hundred
    -- metres inside the neighbour and reads as a country mismatch.
    --
    -- 2 km is CALIBRATED, not chosen. Nine of these rows were independently
    -- verified by Nominatim at km≈0 INSIDE their claimed country: Konstanz and
    -- Weil am Rhein on the Swiss border, Basel's Dreiländereck (literally
    -- "three-country corner"), Kerkrade, Mexicali, Podčetrtek, and Monaco, which
    -- is 2 km² surrounded by France. Their distance to the claimed border runs
    -- 0.118 – 1.203 km, so 2 km clears every measured true-negative with margin
    -- while leaving the 2–10 km band (24 rows) flagged.
    --
    -- Scoped to the ~400 already-flagged rows and bbox-limited, so this costs a
    -- KNN per FINDING rather than per venue.
    select f.*,
           (select min(ST_Distance(c.geom::geography, f.g::geography))
              from geo_boundary_cells c
             where c.iso_a2 = f.claimed
               and c.geom && ST_Expand(f.g, 0.5)) as m_to_claimed
      from flagged f
  )
  select t, id, nm, claimed, actual, kind,
         case when kind = 'none'   then 'offshore'
              when actual is null  then 'undecidable'
              else 'country_mismatch' end,
         lat, lng
    from bordered
   -- Only a country_mismatch can be excused by the border: an offshore point is
   -- already handled by its own 5 km tolerance, and an undecidable one sits in a
   -- disputed feature where proximity proves nothing.
   where not (
     kind <> 'none' and actual is not null
     and m_to_claimed is not null and m_to_claimed <= 2000
   )
   limit p_limit;
$function$

;
DO $restore$
DECLARE job record; command_text text:='SET statement_timeout=''300s''; SELECT public.run_geo_containment_sweep();';
BEGIN
 SELECT * INTO job FROM public.admin_automations WHERE slug='geo_containment_sweep' AND lifecycle_state='auto_paused';
 IF FOUND THEN
  UPDATE public.admin_automations SET action=coalesce(action,'{}')||jsonb_build_object('type','cron','jobname',coalesce(job.action->>'jobname',job.slug),'command',command_text),
   enabled=true,lifecycle_state='active',consecutive_failures=0,consecutive_partials=0,last_run_status=null WHERE id=job.id;
  PERFORM cron.schedule(coalesce(job.action->>'jobname',job.slug),job.schedule,public.admin_automation_effective_command(job.slug,command_text));
 END IF;
END $restore$;
