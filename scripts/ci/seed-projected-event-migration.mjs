import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertLocalDatabase } from './snapshot-fixtures.mjs';

export function projectedEventMigrationSeedSql(databaseUrl) {
  assertLocalDatabase(databaseUrl);
  return `begin;
set local session_replication_role='replica';
insert into public.events(id,title,slug,event_type,start_date,is_public,seo_indexable)
select md5('ci-projected-'||kind)::uuid,'CI projected date control','ci-projected-'||kind,'pride',
 now()+case when kind='past' then interval '-1 year' else interval '1 year' end,false,false
from unnest(array['upcoming','confirmed','past'])kind
on conflict(id)do nothing;
insert into public.event_sources(id,event_id,source_slug,source_entity_id)
select md5('ci-projected-source-'||kind)::uuid,md5('ci-projected-'||kind)::uuid,'gayout','ci-projected-'||kind
from unnest(array['upcoming','confirmed','past'])kind
on conflict(id)do nothing;
insert into public.event_sources(id,event_id,source_slug,source_entity_id)
values(md5('ci-projected-organizer')::uuid,md5('ci-projected-confirmed')::uuid,'organizer','ci-projected-confirmed')
on conflict(id)do nothing;
commit;`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.stdout.write(projectedEventMigrationSeedSql(process.env.DB_URL) + '\n');
}
