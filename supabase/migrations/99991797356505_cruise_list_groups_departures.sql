-- list_cruises returns one item per TRIP, not one per departure.
--
-- /events/cruises counted every departure as its own trip. Measured on
-- 2026-12-15 through the anon role: 293 sailings, 268 trips. "Croatia Pride
-- Sailing Holidays from Dubrovnik" was listed 7 times (one per Saturday),
-- "Thailand Phuket Gay Pride Sailing Holidays" 4 times, the two Out
-- Adventures itineraries 4 times each, and ten more tours twice.
--
-- A TRIP is: same operator (organization_id), same ship (ship_name, empty
-- for the small yachts that carry none), and the same title once a trailing
-- date like " (Jun 12)", " – Jun 12" or " (Jun 12, 2027)" is removed and
-- punctuation is folded. A year INSIDE the title is kept on purpose:
-- "Spartacus Gay Cruise 2027" and a 2028 edition are different trips with
-- different routes. Operator and ship are both part of the key so two
-- operators' identically named sailings never merge (under-grouping is the
-- safe error: it only leaves an extra card).
--
-- The item shown is the next departure (the most recent one in the past
-- archive). Its other departures that pass the same filters ride along in a
-- new 'more_dates' array ({slug, start_date, end_date, booking_status},
-- oldest first). 'total' now counts trips, so the page's "Trips: N" means
-- trips. Every other item field is unchanged.
--
-- PATCHED, NOT RESTATED: four exactly-once anchors in the live body, the
-- method of 99991797225454 / 99991797229021, so the review_status filter and
-- the per-country risk CTEs survive in either merge order. An anchor not
-- found exactly once skips with a NOTICE (the old, ungrouped function stays
-- correct); the frontend treats a missing 'more_dates' as none.
--
-- The detail page (get_cruise_sailing) gets the same trip's other upcoming
-- departures as 'other_departures'. Both read one key function,
-- cruise_trip_key(), so the card and the detail page cannot disagree about
-- what one trip is.

begin;

-- ===== The trip key: ONE definition, read by the list and the detail page.
create or replace function public.cruise_trip_key(p_organization_id uuid, p_ship_name text, p_title text)
returns text
language sql
immutable
parallel safe
set search_path to 'public'
as $fn$
  select coalesce(p_organization_id::text, '') || '|' || lower(coalesce(btrim(p_ship_name), '')) || '|'
      || btrim(regexp_replace(lower(regexp_replace(coalesce(p_title, ''),
           '\s*[-–—([]?\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d{1,2}(\s*[,–-]\s*\d{4})?\s*[])]?\s*$',
           '', 'i')), '[^a-z0-9]+', ' ', 'g'))
$fn$;
revoke all on function public.cruise_trip_key(uuid, text, text) from public;
grant execute on function public.cruise_trip_key(uuid, text, text) to anon, authenticated, service_role;

do $patch$
declare
  v_fn  regprocedure := 'public.list_cruises(date,date,text,text,text,uuid,int,int,boolean,int,int,boolean,text)'::regprocedure;
  v_src text := pg_get_functiondef(v_fn);
  v_new text;
  -- the grouping key, evaluated on a base row "b"
  v_key text := 'public.cruise_trip_key(b.organization_id, b.ship_name, b.title)';
  v_a   text[] := array[
    -- 1. the page CTE: put the grouping in front of it
    $x$  page as (
    select b.*,$x$,
    -- 2. the page reads one row per trip
    $x$    from base b
    order by rn$x$,
    -- 3. total counts trips
    $x$'total', (select count(*) from base),$x$,
    -- 4. each item carries its trip's other departures
    $x$'event_id',          b.id,$x$
  ];
  v_r   text[];
  v_n   int;
  i     int;
begin
  if position('more_dates' in v_src) > 0 then
    raise notice 'list_cruises already groups departures; patch skipped';
    return;
  end if;

  v_r := array[
    $x$  -- One row per departure, tagged with its trip and its rank in it.
  grp as (
    select b.id,
           $x$ || v_key || $x$ as grp_key,
           row_number() over (
             partition by $x$ || v_key || $x$
             order by case when (select past from q) then b.start_date end desc,
                      case when not (select past from q) then b.start_date end asc,
                      b.id
           ) as grp_rn
    from base b
  ),
  page as (
    select b.*, g.grp_key,$x$,
    $x$    from base b
    join grp g on g.id = b.id and g.grp_rn = 1
    order by rn$x$,
    $x$'total', (select count(*) from grp where grp_rn = 1),$x$,
    $x$'event_id',          b.id,
               'more_dates',        (select coalesce(jsonb_agg(jsonb_build_object(
                                                'slug',           o.slug,
                                                'start_date',     o.start_date,
                                                'end_date',       o.end_date,
                                                'booking_status', o.booking_status)
                                              order by o.start_date, o.id), '[]'::jsonb)
                                       from base o
                                       join grp og on og.id = o.id
                                      where og.grp_key = b.grp_key and og.grp_rn > 1),$x$
  ];

  v_new := v_src;
  for i in 1 .. array_length(v_a, 1) loop
    v_n := (length(v_new) - length(replace(v_new, v_a[i], ''))) / length(v_a[i]);
    if v_n <> 1 then
      raise notice 'list_cruises grouping skipped: anchor % found % times, expected 1', i, v_n;
      return;
    end if;
    v_new := replace(v_new, v_a[i], v_r[i]);
  end loop;

  execute v_new;
end
$patch$;

-- ===== get_cruise_sailing gains 'other_departures': the same trip's other
-- upcoming departures ({slug, start_date, end_date, booking_status}, oldest
-- first), under the same visibility rules as list_cruises. Security invoker,
-- so a safety-gated sailing stays hidden from a signed-out reader. Patched
-- with one exactly-once anchor (comments stripped first, as in
-- 99991797104716); a miss skips with a NOTICE.
do $patch2$
declare
  v_def text := regexp_replace(pg_get_functiondef('public.get_cruise_sailing(uuid)'::regprocedure),
    '--[^' || chr(10) || ']*', '', 'g');
  v_pat text := '''price_includes'',\s*to_jsonb\(s\.price_includes\),';
  v_n   int;
begin
  if position('other_departures' in v_def) > 0 then
    raise notice 'get_cruise_sailing already returns other_departures, not patched';
    return;
  end if;
  select count(*) into v_n from regexp_matches(v_def, v_pat, 'g');
  if v_n <> 1 then
    raise notice 'get_cruise_sailing patch skipped: anchor found % times, expected 1', v_n;
    return;
  end if;
  execute regexp_replace(v_def, v_pat, $r$'price_includes', to_jsonb(s.price_includes),
    'other_departures', (select coalesce(jsonb_agg(jsonb_build_object(
                                 'slug',           e2.slug,
                                 'start_date',     e2.start_date,
                                 'end_date',       e2.end_date,
                                 'booking_status', s2.booking_status)
                               order by e2.start_date, e2.id), '[]'::jsonb)
                          from public.cruise_sailings s2
                          join public.events e2 on e2.id = s2.event_id
                         where e2.id <> e.id
                           and e2.duplicate_of_id is null
                           and e2.status in ('active', 'postponed', 'completed')
                           and coalesce(e2.review_status, 'approved') not in ('rejected', 'archived', 'pending', 'pending_review')
                           and coalesce(e2.end_date, e2.start_date) >= current_date
                           and public.cruise_trip_key(s2.organization_id, s2.ship_name, e2.title)
                             = public.cruise_trip_key(s.organization_id, s.ship_name, e.title)),$r$);
end
$patch2$;

do $verify$
declare
  v_src text := pg_get_functiondef(
    'public.list_cruises(date,date,text,text,text,uuid,int,int,boolean,int,int,boolean,text)'::regprocedure);
  v_res jsonb;
  v_all jsonb;
begin
  if position('more_dates' in v_src) = 0 then
    raise notice 'list_cruises: not grouped; one item per departure remains';
    return;
  end if;

  v_res := public.list_cruises(p_from => null, p_limit => 5);
  if v_res is null or not (v_res ? 'total') or jsonb_typeof(v_res->'items') <> 'array' then
    raise exception 'list_cruises: wrong shape after grouping';
  end if;
  -- positive control: the list is not empty
  if (v_res->>'total')::int = 0 then
    raise exception 'list_cruises returns nothing after grouping';
  end if;
  if exists (select 1 from jsonb_array_elements(v_res->'items') it
             where jsonb_typeof(it->'more_dates') <> 'array') then
    raise exception 'list_cruises: an item has no more_dates array';
  end if;

  -- No departure may appear twice: as a card and again as another card's date.
  v_all := public.list_cruises(p_from => null, p_limit => 60);
  if exists (
    select s from (
      select it->>'slug' as s from jsonb_array_elements(v_all->'items') it
      union all
      select d->>'slug' from jsonb_array_elements(v_all->'items') it,
                             jsonb_array_elements(it->'more_dates') d
    ) x group by s having count(*) > 1
  ) then
    raise exception 'list_cruises: a departure is listed twice after grouping';
  end if;
end
$verify$;

do $verify_detail$
declare
  v_def text := pg_get_functiondef('public.get_cruise_sailing(uuid)'::regprocedure);
  v_id  uuid;
  v_res jsonb;
begin
  if position('other_departures' in v_def) = 0 then
    raise notice 'get_cruise_sailing: not patched; no other_departures';
    return;
  end if;
  select s.event_id into v_id from public.cruise_sailings s
    join public.events e on e.id = s.event_id and e.duplicate_of_id is null
   order by e.start_date desc limit 1;
  if v_id is null then
    return;
  end if;
  v_res := public.get_cruise_sailing(v_id);
  if jsonb_typeof(v_res->'other_departures') <> 'array' then
    raise exception 'get_cruise_sailing: other_departures is not an array';
  end if;
  if exists (select 1 from jsonb_array_elements(v_res->'other_departures') d
             where d->>'slug' = (select slug from public.events where id = v_id)) then
    raise exception 'get_cruise_sailing: a sailing lists itself as another departure';
  end if;
end
$verify_detail$;

commit;
