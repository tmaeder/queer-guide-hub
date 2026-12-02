import { assertLocalDatabase } from './snapshot-fixtures.mjs';

// The capped anonymous snapshot can omit every future projection source.
// Keep the historical migration's production postcondition exercised locally.
assertLocalDatabase(process.env.DB_URL);
process.stdout.write(`begin;
set local session_replication_role='replica';
insert into public.events(id,title,slug,event_type,start_date,is_public)
values('00000000-0000-4000-a000-000000006132','CI projected date fixture',
 'ci-projected-date-fixture','festival',now()+interval '180 days',false)
on conflict(id) do nothing;
insert into public.event_sources(event_id,source_slug,source_entity_id)
values('00000000-0000-4000-a000-000000006132','gayout','ci-projected-date-fixture')
on conflict do nothing;
commit;
`);
