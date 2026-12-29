begin;
-- Exercise the production trigger on isolated rows with real country polygons.
create temp table venues (
  id int primary key, city_id uuid, country_id uuid, latitude numeric, longitude numeric
) on commit drop;
create trigger country_guard before update on pg_temp.venues
for each row execute function public.assert_entity_location_consistency();

do $test$
declare
  fr uuid;
  strasbourg uuid;
  marseille uuid;
begin
  select id into strict fr from public.countries where code='FR' and duplicate_of_id is null;
  select id into strict strasbourg from public.cities where country_id=fr and name='Strasbourg'
    and duplicate_of_id is null and latitude between 48 and 49 limit 1;
  select id into strict marseille from public.cities where country_id=fr and name='Marseille'
    and duplicate_of_id is null and latitude between 43 and 44 limit 1;
  if not exists (select from public.geo_country_at(48.57,7.81,0) where iso_a2='DE' and match_kind='contains')
     or exists (select from public.geo_country_at(42.8,5.37,0) where match_kind='contains') then
    raise exception 'Border or offshore fixture changed';
  end if;
  insert into pg_temp.venues values
    (1,null,fr,48.58,7.74), (2,null,fr,48.57,7.81),
    (3,null,fr,48.78,9.18), (4,null,fr,42.8,5.37);
  -- France, within the 25 km border tolerance in Germany, and offshore.
  update pg_temp.venues set city_id=strasbourg where id in (1,2);
  update pg_temp.venues set city_id=marseille where id=4;
  begin
    update pg_temp.venues set city_id=strasbourg where id=3;
    raise exception 'Accepted a distant German point as French';
  exception when check_violation then
    if sqlerrm not like 'Country FR conflicts with coordinate country DE%' then raise; end if;
  end;
  begin
    update pg_temp.venues set latitude=48.78, longitude=9.18 where id=1;
    raise exception 'Accepted an invalid coordinate edit';
  exception when check_violation then
    if sqlerrm not like 'Country FR conflicts with coordinate country DE%' then raise; end if;
  end;
end
$test$;
rollback;
