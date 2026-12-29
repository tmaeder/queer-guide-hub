-- A staff-selected festival brand city is not evidence of a precise venue.
-- Keep a deliberately supplied point or zone, but never carry an unchanged
-- exact old-city midpoint into a different explicitly confirmed city.
create or replace function api_private.festival_staff_city_relink_geo()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $fn$
declare
  old_city record;
  new_city record;
begin
  -- The CMS writes under the authenticated RLS role. Do not change service
  -- imports, background relinks, merges, or unrelated record edits.
  if current_user <> 'authenticated' or auth.uid() is null
     or not coalesce(api_private.has_any_role_jwt(
       array['admin','moderator','editor']::public.app_role[]), false)
     or new.city_id is not distinct from old.city_id
     or new.city_id is null
     or old.merged_into_id is not null or new.merged_into_id is not null then
    return new;
  end if;

  select c.name,c.name_en,c.country_id,c.timezone
    into new_city
    from public.cities c
   where c.id = new.city_id and c.duplicate_of_id is null and c.shell_status = 'real';
  if not found or new.country_id is distinct from new_city.country_id
     or nullif(btrim(new.city),'') is null
     or not coalesce(new.city = new_city.name or new.city = new_city.name_en,false) then
    return new;
  end if;

  select c.country_id,c.latitude,c.longitude,c.timezone
    into old_city
    from public.cities c
   where c.id = old.city_id and c.duplicate_of_id is null and c.shell_status = 'real'
     and (old.country_id is null or old.country_id = c.country_id);

  -- Preserve manual changes (including an explicit clear) and non-centroid
  -- coordinates. Double precision is the actual festival column type; cast
  -- the old numeric city columns for exact equality, not proximity guessing.
  if old_city.latitude is not null and old_city.longitude is not null
     and old.latitude = old_city.latitude::double precision
     and old.longitude = old_city.longitude::double precision
     and new.latitude is not distinct from old.latitude
     and new.longitude is not distinct from old.longitude then
    -- Festival brands have no coordinate-provenance column. Clearing is
    -- preferable to publishing a city centroid as a precise festival venue.
    new.latitude := null;
    new.longitude := null;
  end if;

  if new.timezone is not distinct from old.timezone
     and (nullif(btrim(old.timezone),'') is null
          or (old_city.timezone is not null and old.timezone = old_city.timezone)) then
    -- A true city zone is sufficient for a brand. An unknown/invalid new zone
    -- must not perpetuate the inherited old zone.
    new.timezone := case when exists (
      select 1 from pg_catalog.pg_timezone_names z where z.name = new_city.timezone
    ) then new_city.timezone else null end;
  end if;
  return new;
end
$fn$;

revoke all on function api_private.festival_staff_city_relink_geo() from public, anon, authenticated;
drop trigger if exists festival_staff_city_relink_geo on public.festivals;
create trigger festival_staff_city_relink_geo
before update of city_id on public.festivals
for each row execute function api_private.festival_staff_city_relink_geo();
