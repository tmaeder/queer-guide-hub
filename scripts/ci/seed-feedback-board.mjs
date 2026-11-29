import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertLocalDatabase } from './snapshot-fixtures.mjs';

// The anonymous snapshot omits submissions. Seed synthetic public board data
// locally, then verify it through the same RPC used by anonymous visitors.
export function feedbackBoardSeedSql(databaseUrl) {
  assertLocalDatabase(databaseUrl);
  return `begin;
set local session_replication_role='replica';
insert into public.community_submissions(id,content_type,data,feedback_status,notify_submitter)
values('00000000-0000-4000-a000-000000004580','feedback',
 '{"title":"CI feedback card","description":"Synthetic feedback for browser layout coverage.","category":"idea"}',
 'new',false)
on conflict(id) do nothing;
commit;
begin;
set local role anon;
set local request.jwt.claims='{"role":"anon"}';
do $verify$ begin
 if not exists(select 1 from public.get_feedback_board() where id='00000000-0000-4000-a000-000000004580') then
  raise exception 'CI public feedback fixture is not readable through the public RPC';
 end if;
end $verify$;
rollback;`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.stdout.write(feedbackBoardSeedSql(process.env.DB_URL) + '\n');
}
