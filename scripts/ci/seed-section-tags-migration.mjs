import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertLocalDatabase } from './snapshot-fixtures.mjs';

// The capped snapshot keeps events whose city has no geo spine row, because it
// loads with foreign keys off. 99991797746658 updates every festival, tour and
// cruise event, and an update that re-derives city_id then fails the
// events_city_id_fkey check on a spine row production has. Restore only the
// missing local spine rows for sampled cities and referenced event cities.
export function sectionTagsMigrationSeedSql(databaseUrl) {
  assertLocalDatabase(databaseUrl);
  return `begin;
set local session_replication_role='replica';
with ids as (
  select c.id, c.name, c.country_id from public.cities c
  union
  select e.city_id, coalesce(c.name, 'CI city'), coalesce(c.country_id, e.country_id)
  from public.events e left join public.cities c on c.id = e.city_id
  where e.city_id is not null
), parented as (
  select ids.id, coalesce(nullif(btrim(ids.name), ''), 'CI city') name,
    coalesce((select g.id from public.geo_places g where g.id = ids.country_id and g.place_type = 'country'),
             (select g.id from public.geo_places g where g.place_type = 'country' order by g.id limit 1)) parent_id
  from ids
)
insert into public.geo_places(id, place_type, parent_id, parent_type, name, slug)
select id, 'city', parent_id, 'country', name, 'ci-' || replace(id::text, '-', '') from parented
where parent_id is not null
  and not exists (select 1 from public.geo_places g where g.id = parented.id)
on conflict do nothing;
insert into public.geo_city_profiles(place_id)
select g.id from public.geo_places g
where g.place_type = 'city'
  and not exists (select 1 from public.geo_city_profiles p where p.place_id = g.id)
on conflict do nothing;
commit;`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.stdout.write(sectionTagsMigrationSeedSql(process.env.DB_URL) + '\n');
}
