-- list_cruises timed out after the 2027/2028 cruise import.
--
-- With ~120 sailings and ~800 port calls, the public /events/cruises page
-- (50 sailings per request) hit the 8 s statement timeout: measured over
-- PostgREST, 1 sailing 0.26 s, 10 sailings 1.3 s, 30 sailings 2.7 s, 50
-- timed out. The cost was 'high_risk_ports', which called
-- cruise_country_risk() once per port call. It now runs once per distinct
-- country on the page (page_risk), and route and risk read the page's port
-- calls once (page_ports). Output shape and values are unchanged; the risk
-- predicate is still cruise_country_risk(), so the list badge and the
-- detail page's per-port warning cannot disagree.

-- PATCHED, NOT RESTATED: the body is edited in place with two exactly-once
-- anchors (same method as 99991797192000), so any other change to the live
-- function (for example its review_status filter) survives in either merge
-- order. Already patched (page_risk present): skipped. An anchor that is
-- not found exactly once skips with a NOTICE rather than aborting db push;
-- the old function stays correct, only slow.

begin;

do $patch$
declare
  v_fn  regprocedure := 'public.list_cruises(date,date,text,text,text,uuid,int,int,boolean,int,int,boolean,text)'::regprocedure;
  v_src text := pg_get_functiondef(v_fn);
  v_a1  text := $x$    offset greatest(coalesce(p_offset, 0), 0)
  )
$x$;
  v_r1  text := $x$    offset greatest(coalesce(p_offset, 0), 0)
  ),
  -- Port calls of the sailings on this page, merges followed.
  page_ports as (
    select p.event_id, p.seq, c.name, c.country_id
    from page b
    join public.cruise_ports p on p.event_id = b.id
    join public.cities c0 on c0.id = p.city_id
    join public.cities c on c.id = coalesce(c0.duplicate_of_id, c0.id)
    where not p.is_sea_day and p.status <> 'cancelled'
  ),
  -- The country check once per country on the page, not once per port:
  -- per port it cost ~0.1 s per sailing and a 50-sailing page passed the
  -- 8 s statement timeout. Same predicate (cruise_country_risk), so the
  -- count cannot disagree with the per-port warning on the detail page.
  page_risk as (
    select x.country_id,
           coalesce((public.cruise_country_risk(x.country_id)->>'high_risk')::boolean, false) as high_risk
    from (select distinct country_id from page_ports where country_id is not null) x
  )
$x$;
  v_a2  text := $x$               'route',             (select coalesce(jsonb_agg(c.name order by p.seq), '[]'::jsonb)
                                       from public.cruise_ports p
                                       join public.cities c0 on c0.id = p.city_id
                                       join public.cities c on c.id = coalesce(c0.duplicate_of_id, c0.id)
                                      where p.event_id = b.id and not p.is_sea_day
                                        and p.status <> 'cancelled'),
               'high_risk_ports',   (select count(*)
                                       from public.cruise_ports p
                                       join public.cities c0 on c0.id = p.city_id
                                       join public.cities c on c.id = coalesce(c0.duplicate_of_id, c0.id)
                                      where p.event_id = b.id and not p.is_sea_day
                                        and p.status <> 'cancelled'
                                        and coalesce((public.cruise_country_risk(c.country_id)->>'high_risk')::boolean, false)))
$x$;
  v_r2  text := $x$               'route',             (select coalesce(jsonb_agg(pp.name order by pp.seq), '[]'::jsonb)
                                       from page_ports pp
                                      where pp.event_id = b.id),
               'high_risk_ports',   (select count(*)
                                       from page_ports pp
                                       join page_risk r on r.country_id = pp.country_id
                                      where pp.event_id = b.id and r.high_risk))
$x$;
  v_n   int;
begin
  if position('page_risk' in v_src) > 0 then
    raise notice 'list_cruises already checks risk per country; patch skipped';
    return;
  end if;
  v_n := (length(v_src) - length(replace(v_src, v_a1, ''))) / length(v_a1);
  if v_n <> 1 then
    raise notice 'list_cruises patch skipped: page anchor found % times, expected 1', v_n;
    return;
  end if;
  v_n := (length(v_src) - length(replace(v_src, v_a2, ''))) / length(v_a2);
  if v_n <> 1 then
    raise notice 'list_cruises patch skipped: item anchor found % times, expected 1', v_n;
    return;
  end if;
  execute replace(replace(v_src, v_a1, v_r1), v_a2, v_r2);
end
$patch$;

do $verify$
declare
  -- comments stripped: the body's own comments name cruise_country_risk
  v_src text := regexp_replace(pg_get_functiondef(
    'public.list_cruises(date,date,text,text,text,uuid,int,int,boolean,int,int,boolean,text)'::regprocedure),
    '--[^' || chr(10) || ']*', '', 'g');
begin
  -- A skipped patch (anchors not found in the live body) leaves the old,
  -- slow but correct function: report it, do not abort db push.
  if position('page_risk' in v_src) = 0 then
    raise notice 'list_cruises: not patched; the per-port form remains';
    return;
  end if;
  if (length(v_src) - length(replace(v_src, 'cruise_country_risk(', ''))) / length('cruise_country_risk(') <> 1 then
    raise exception 'list_cruises: cruise_country_risk must be called once (in page_risk)';
  end if;
  perform public.list_cruises(p_limit => 50);
end
$verify$;

commit;
