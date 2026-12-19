begin;
set local lock_timeout = '30s';

-- Retreats: LGBTQ+ yoga, wellness, nature, creative and men's/women's retreats.
-- They have the same shape as tours (operator, destination, dates, price,
-- booking status), so they live in tour_departures with tour_type 'retreat'
-- and get their own section at /events/retreats. Dated retreats reuse an
-- event with event_type 'retreat', exactly as dated tours use 'tour'.

insert into public.event_types (slug, name, description, icon, is_active)
values ('retreat', 'Retreat', 'Dated LGBTQ+ yoga, wellness, nature and community retreats', 'Leaf', true)
on conflict (slug) do nothing;

alter table public.tour_departures drop constraint if exists tour_departures_tour_type_check;
alter table public.tour_departures add constraint tour_departures_tour_type_check
  check (tour_type in ('group_trip','cruise','day_tour','private_trip','travel_guide','retreat'));

-- list_tours serves two sections. `p_filters.section = 'retreats'` returns only
-- retreats; anything else (the Tours page, the travel rail) excludes them, so a
-- retreat never appears twice. The filter sits in `base`, so the operator and
-- destination option lists are scoped to the section as well.
-- Patched from the live definition rather than restated, so later string
-- patches to this function are not reverted.
do $patch$
declare
  v_src text := pg_get_functiondef('public.list_tours(jsonb,date,int,int)'::regprocedure);
  v_from text := '  where t.published and (t.event_id is null';
  v_to text := '  where t.published and (case when p_filters->>''section'' = ''retreats'' then t.tour_type = ''retreat'' else t.tour_type <> ''retreat'' end)'
    || E'\n    and (t.event_id is null';
begin
  if position('p_filters->>''section''' in v_src) > 0 then
    raise notice 'list_tours already section-aware';
    return;
  end if;
  if (length(v_src) - length(replace(v_src, v_from, ''))) / length(v_from) <> 1 then
    raise exception 'list_tours patch anchor not found exactly once';
  end if;
  execute replace(v_src, v_from, v_to);
end
$patch$;

do $verify$
-- Comments stripped so the assertion matches code, not prose.
declare v_src text := regexp_replace(pg_get_functiondef('public.list_tours(jsonb,date,int,int)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
begin
  if position('then t.tour_type = ''retreat'' else t.tour_type <> ''retreat''' in v_src) = 0 then
    raise exception 'list_tours is not section-aware';
  end if;
  if not exists (select 1 from public.event_types where slug = 'retreat') then
    raise exception 'retreat event type missing';
  end if;
end
$verify$;
commit;
