import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertLocalDatabase } from './snapshot-fixtures.mjs';

export function inboxFixtureSql(env = process.env) {
  assertLocalDatabase(env.DB_URL);
  const owner = env.E2E_INBOX_OWNER_ID;
  if (!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(owner || ''))
    throw new Error('Inbox fixtures require the local admin UUID');
  return `begin;
-- Disposable snapshot only. Avoid delivery and broadcast triggers during setup.
set local session_replication_role = replica;
insert into auth.users(id,email) values
 ('e2e00002-0000-4000-8000-000000000002','ci-partner@example.test') on conflict(id) do nothing;
insert into public.profiles(user_id,display_name,mailbox_address) values
 ('${owner}','CI Inbox Owner','ci-inbox'),
 ('e2e00002-0000-4000-8000-000000000002','CI Inbox Partner',null)
 on conflict(user_id) do update set display_name=excluded.display_name,mailbox_address=excluded.mailbox_address;
insert into public.conversations(id,conversation_type,last_message_at) values
 ('e2e00000-0000-4000-8000-0000000000c0','direct',now()) on conflict(id) do nothing;
insert into public.conversation_participants(conversation_id,user_id) values
 ('e2e00000-0000-4000-8000-0000000000c0','${owner}'),
 ('e2e00000-0000-4000-8000-0000000000c0','e2e00002-0000-4000-8000-000000000002')
 on conflict(conversation_id,user_id) do nothing;
insert into public.messages(id,conversation_id,sender_id,content) values
 ('e2e00000-0000-4000-8000-0000000000c1','e2e00000-0000-4000-8000-0000000000c0',
 'e2e00002-0000-4000-8000-000000000002','Seeded E2E partner message') on conflict(id) do nothing;
update public.conversations set last_message_id='e2e00000-0000-4000-8000-0000000000c1',last_message_at=now()
 where id='e2e00000-0000-4000-8000-0000000000c0';
insert into public.mailbox_emails(id,owner_id,direction,from_address,to_address,subject,body_text,snippet) values
 ('e2e00000-0000-4000-8000-0000000000c4','${owner}','inbound','ci-inbox@queer.guide','ci-inbox@queer.guide',
 'E2E seeded inbound — open me','CI inbox fixture','CI inbox fixture'),
 ('e2e00000-0000-4000-8000-0000000000c5','${owner}','inbound','ci-inbox@queer.guide','ci-inbox@queer.guide',
 'E2E seeded inbound — delete me','CI inbox fixture','CI inbox fixture') on conflict(id) do nothing;
insert into public.notifications(id,user_id,type,title,content,action_url) values
 ('e2e00000-0000-4000-8000-0000000000c3','${owner}','system','E2E seeded alert','CI alert fixture','/events')
 on conflict(id) do nothing;
commit;`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  process.stdout.write(inboxFixtureSql() + '\n');
