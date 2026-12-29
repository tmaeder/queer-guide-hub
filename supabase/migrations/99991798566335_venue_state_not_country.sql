-- venues.state: the region, not the country.
--
-- 142 venues carry their own country as `state` ("Germany" on 69 Berlin rows,
-- "Spain" on 53 in Madrid, "Netherlands" on 18 in Amsterdam, "Mexico" on 2 in
-- Puerto Vallarta; measured 2026-12-29). 129 of them come from the outxout
-- import, the newest from 2026-12-27. derive_entity_geo_address() only fills an
-- EMPTY state, so the wrong value stayed and reached cards and addresses.
--
-- A row changes only when the linked city names a region, that city lies in the
-- venue's country, and the region is not itself the country's name. That leaves
-- Hong Kong, Puerto Rico, Cyprus and Luxembourg alone, and "Georgia" in the US
-- is never compared with the country Georgia. Martinique, Guadeloupe, Réunion,
-- Mayotte and French Guiana are left out: each really is one region.
--
-- The trigger applies the same rule to new writes. It sorts after
-- trg_venues_geo_derive, which fills country_id from the city.

set local statement_timeout = '10min';
select set_config('app.actor', 'migration:99991798566335_venue_state_not_country', true);

create or replace function public.venue_state_not_country()
returns trigger
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  v_region text;
begin
  if nullif(btrim(new.state), '') is null or new.city_id is null then
    return new;
  end if;
  select btrim(c.region_name) into v_region
    from public.cities c
    join public.countries co on co.id = c.country_id
   where c.id = new.city_id
     and co.id = new.country_id
     and co.code not in ('MQ', 'GP', 'RE', 'YT', 'GF')
     and lower(btrim(new.state)) = lower(btrim(co.name))
     and nullif(btrim(c.region_name), '') is not null
     and lower(btrim(c.region_name)) <> lower(btrim(co.name));
  if v_region is not null then
    new.state := v_region;
  end if;
  return new;
end;
$fn$;

revoke all on function public.venue_state_not_country() from public, anon, authenticated;

comment on function public.venue_state_not_country() is
  'BEFORE trigger on venues: a state that repeats the venue''s own country becomes the linked city''s region.';

-- Rows first, trigger last, so the table lock is held only briefly.
do $fix$
declare
  v_n int;
begin
  update public.venues v
     set state = btrim(c.region_name)
    from public.cities c
    join public.countries co on co.id = c.country_id
   where c.id = v.city_id
     and co.id = v.country_id
     and co.code not in ('MQ', 'GP', 'RE', 'YT', 'GF')
     and lower(btrim(v.state)) = lower(btrim(co.name))
     and nullif(btrim(c.region_name), '') is not null
     and lower(btrim(c.region_name)) <> lower(btrim(co.name));
  get diagnostics v_n = row_count;
  raise notice 'venue state: % rows corrected', v_n;
end
$fix$;

-- A waiting table lock stops every writer behind it, so try briefly and retry.
do $attach$
begin
  for i in 1..20 loop
    begin
      set local lock_timeout = '2s';
      drop trigger if exists trg_venues_zz_state_not_country on public.venues;
      create trigger trg_venues_zz_state_not_country
        before insert or update of state, city_id, country_id on public.venues
        for each row execute function public.venue_state_not_country();
      return;
    exception when lock_not_available then
      perform pg_sleep(2);
    end;
  end loop;
  raise exception 'venues stayed locked; trigger not attached';
end
$attach$;
