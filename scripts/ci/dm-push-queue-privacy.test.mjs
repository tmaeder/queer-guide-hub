// DM push queue privacy: no message text is stored in dm_push_queue or
// notifications, and the push text is built at send time under the message's
// current state. Runs the production bodies before the change
// (docs/architecture/dm-push-rollback.sql), then the three migrations.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { withIsolatedPostgres } from './isolated-postgres.mjs';

const migration = (suffix) =>
  readFileSync(join('supabase/migrations', readdirSync('supabase/migrations').find((f) => f.endsWith(suffix))), 'utf8');

const SECRET = 'zz-secret-text-zz';

const schema = `
  create role anon; create role authenticated; create role service_role;
  create schema auth;
  create table auth.users(id uuid primary key);
  create table profiles(user_id uuid primary key references auth.users on delete cascade, display_name text,
    privacy_settings jsonb default '{}', dm_push_enabled boolean default true, dnd_until timestamptz);
  create table conversations(id uuid primary key default gen_random_uuid(), last_message_id uuid,
    last_message_at timestamptz, updated_at timestamptz);
  create table conversation_participants(id uuid primary key default gen_random_uuid(), conversation_id uuid
    references conversations on delete cascade, user_id uuid references auth.users on delete cascade, is_muted boolean);
  create table messages(id uuid primary key default gen_random_uuid(), conversation_id uuid references conversations,
    sender_id uuid, content text, message_type text, ciphertext text, deleted_at timestamptz,
    expires_at timestamptz, created_at timestamptz default now());
  create table notifications(id uuid primary key default gen_random_uuid(), user_id uuid, type text, title text,
    content text, action_url text, related_id uuid, read boolean, created_at timestamptz default now(),
    updated_at timestamptz default now());
  create unique index on notifications(user_id, related_id) where type = 'dm';
  create table dm_push_queue(id uuid primary key default gen_random_uuid(),
    recipient_id uuid not null references auth.users on delete cascade, conversation_id uuid not null,
    sender_name text, preview text, queued_at timestamptz not null default now(), processed_at timestamptz);
  create function purge_expired_messages(p_limit integer default 1000) returns jsonb language plpgsql
  security definer set search_path to 'public' as $function$
declare
  v_deleted integer;
  v_convs uuid[];
begin
  with gone as (
    delete from public.messages m where m.id in (select id from public.messages where expires_at <= now()
      order by expires_at limit greatest(1, least(coalesce(p_limit, 1000), 5000)))
    returning m.conversation_id)
  select count(*), array_agg(distinct conversation_id) into v_deleted, v_convs from gone;
  return jsonb_build_object('deleted', v_deleted);
end;
$function$;
`;

// Users: s=sender; one recipient per condition, each in its own conversation with s.
const USERS = ['s', 'plain', 'enc', 'discreet', 'pushoff', 'muted', 'dnd', 'removed', 'deleted', 'gone', 'expired', 'hardgone', 'old'];

function fixtures(sql) {
  sql(USERS.map((u) => `insert into auth.users values ('${uuid(u)}');
    insert into profiles(user_id, display_name) values ('${uuid(u)}', 'name-${u}');`).join('\n'));
  sql(`update profiles set privacy_settings = '{"discreet_notifications": true}' where user_id = '${uuid('discreet')}';
    update profiles set dm_push_enabled = false where user_id = '${uuid('pushoff')}';`);
  for (const u of USERS.slice(1)) {
    sql(`insert into conversations(id) values ('${conv(u)}');
      insert into conversation_participants(conversation_id, user_id) values ('${conv(u)}', '${uuid('s')}'), ('${conv(u)}', '${uuid(u)}');`);
  }
}

const hex = (u) => [...u].map((c) => c.charCodeAt(0).toString(16)).join('').padEnd(12, '0').slice(0, 12);
const uuid = (u) => `00000000-0000-0000-0000-${hex(u)}`;
const conv = (u) => `11111111-0000-0000-0000-${hex(u)}`;
const send = (u, extra = '') =>
  `insert into messages(conversation_id, sender_id, content, message_type ${extra ? ', ciphertext' : ''})
   values ('${conv(u)}', '${uuid('s')}', '${SECRET} ${u}', 'text' ${extra ? `, '${extra}'` : ''})`;

function setup(sql) {
  sql(schema);
  sql(readFileSync('docs/architecture/dm-push-rollback.sql', 'utf8'));
  sql(`create trigger trg_notify_on_direct_message after insert on messages for each row execute function notify_on_direct_message();`);
  fixtures(sql);
  // A row queued by the old trigger, still unprocessed when the change ships.
  sql(send('old'));
  sql(migration('_dm_push_queue_message_id.sql'));
  sql(migration('_dm_notify_trigger_ids_only.sql'));
  sql(migration('_dm_push_queue_retention.sql'));
  sql(migration('_dm_push_queue_drop_text_columns.sql'));
}

const claim = (sql) =>
  sql(`select string_agg(recipient_id || '|' || coalesce(sender_name, '<null>') || '|' || coalesce(preview, '<null>'), E'\\n')
       from claim_dm_push_batch()`);

test('DM push queue stores ids only and builds text at send time', () => withIsolatedPostgres((sql) => {
  setup(sql);
  for (const u of ['plain', 'discreet', 'pushoff', 'muted', 'dnd', 'removed', 'deleted', 'gone', 'expired', 'hardgone']) sql(send(u));
  sql(send('enc', 'ciphertext-bytes'));

  // Regression: no message text in either table, for any row.
  assert.equal(sql(`select count(*) from dm_push_queue q where q::text like '%${SECRET}%' and q.message_id is not null`), '0');
  assert.equal(sql(`select count(*) from notifications n where n.related_id <> '${conv('old')}' and (n::text like '%${SECRET}%' or n::text like '%name-s%')`), '0',
    'notifications carry no preview and no sender name');
  assert.equal(sql(`select count(*) from information_schema.columns where table_name = 'dm_push_queue' and column_name in ('sender_name', 'preview')`), '0', 'text columns dropped');
  assert.equal(sql(`select count(*) from dm_push_queue where message_id is null`), '0', 'old-format rows removed');
  assert.equal(sql(`select count(*) from notifications where type = 'dm' and related_id <> '${conv('old')}'`), '11', 'pushoff still gets an in-app notification');
  assert.equal(sql(`select count(*) from dm_push_queue where recipient_id = '${uuid('pushoff')}'`), '0', 'no push queued when push is off');

  // State changes between queueing and sending.
  sql(`update conversation_participants set is_muted = true where user_id = '${uuid('muted')}';
    update profiles set dnd_until = now() + interval '1 hour' where user_id = '${uuid('dnd')}';
    delete from conversation_participants where user_id = '${uuid('removed')}';
    update messages set deleted_at = now() where conversation_id = '${conv('deleted')}';
    update messages set expires_at = now() - interval '1 second' where conversation_id = '${conv('expired')}';
    delete from messages where conversation_id = '${conv('hardgone')}';
    delete from auth.users where id = '${uuid('gone')}';`);
  assert.equal(sql(`select count(*) from dm_push_queue where recipient_id = '${uuid('hardgone')}'`), '0', 'message delete cascades');
  assert.equal(sql(`select count(*) from dm_push_queue where recipient_id = '${uuid('gone')}'`), '0', 'account delete cascades');

  const rows = Object.fromEntries(claim(sql).split('\n').map((l) => { const [r, n, p] = l.split('|'); return [r, `${n}|${p}`]; }));
  assert.equal(rows[uuid('plain')], `name-s|${SECRET} plain`, 'plain: name and preview built from the message');
  assert.equal(rows[uuid('enc')], 'name-s|🔒 New message', 'encrypted: placeholder');
  assert.equal(rows[uuid('discreet')], '<null>|<null>', 'discreet: no name, no preview');
  assert.equal(rows[uuid('old')], undefined, 'old-format row (carried text) was deleted, not delivered');
  for (const u of ['pushoff', 'muted', 'dnd', 'removed', 'deleted', 'gone', 'expired', 'hardgone']) {
    assert.equal(rows[uuid(u)], undefined, `${u}: no push`);
  }
  assert.equal(Object.keys(rows).length, 3);

  // At-most-once: everything pending was marked, nothing is returned twice.
  assert.equal(sql(`select count(*) from dm_push_queue where processed_at is null`), '0');
  assert.equal(claim(sql), '');
}));

test('Two concurrent claims never return the same row', () => withIsolatedPostgres((sql) => {
  setup(sql);
  for (const u of ['plain', 'enc', 'discreet']) sql(send(u));
  const socket = sql(`show unix_socket_directories`);
  const out = join(mkdtempSync('/tmp/qg-dm-claim-'), 'a.txt');
  const pg = process.env.PG_BIN || '/opt/homebrew/opt/postgresql@17/bin';
  const a = spawn(join(pg, 'psql'), ['-h', socket, '-d', 'postgres', '-qAt', '-o', out, '-c',
    `begin; select count(*) from claim_dm_push_batch(); select pg_sleep(3); commit;`], { stdio: 'ignore' });
  sql(`select pg_sleep(1)`);
  assert.equal(sql(`select count(*) from claim_dm_push_batch()`), '0', 'second claimer skips locked rows');
  sql(`select pg_sleep(3)`);
  a.kill();
  assert.match(readFileSync(out, 'utf8'), /^3$/m, 'first claimer got all three');
  assert.equal(sql(`select count(*) from dm_push_queue where processed_at is null`), '0');
}));

test('Retention deletes processed rows after 24 h and unprocessed rows after 7 days', () => withIsolatedPostgres((sql) => {
  setup(sql);
  sql(send('plain'));
  const mid = sql(`select id from messages where conversation_id = '${conv('plain')}'`);
  sql(`delete from dm_push_queue;
    insert into dm_push_queue(recipient_id, conversation_id, message_id, queued_at, processed_at) values
      ('${uuid('plain')}', '${conv('plain')}', '${mid}', now() - interval '2 days', now() - interval '25 hours'),
      ('${uuid('plain')}', '${conv('plain')}', '${mid}', now() - interval '1 day', now() - interval '23 hours'),
      ('${uuid('plain')}', '${conv('plain')}', '${mid}', now() - interval '8 days', null),
      ('${uuid('plain')}', '${conv('plain')}', '${mid}', now() - interval '6 days', null);`);
  assert.equal(sql(`select purge_expired_messages(1000)->>'dm_push_queue'`), '2');
  assert.equal(sql(`select count(*) from dm_push_queue`), '2');
  // Re-applying the migration is a no-op.
  const def = () => sql(`select md5(pg_get_functiondef('purge_expired_messages(integer)'::regprocedure))`);
  const before = def();
  sql(migration('_dm_push_queue_retention.sql'));
  assert.equal(def(), before);
}));
