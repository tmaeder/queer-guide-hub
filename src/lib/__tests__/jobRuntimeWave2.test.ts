/**
 * Event-driven wave 2 (docs/plans/event-driven-wave-1.md §6), run against PGlite:
 *   99991798031916  DM push: event wake and send-time checks, on top of #7125
 *                   (99991798027290 / 99991798027295, applied first), then
 *                   99991798035325 and the 99991798040703 restore of its checks
 *   99991798031998  a gating flip hides the search row in the same transaction
 *
 * Both migrations patch live function bodies, so the bodies they patch are
 * loaded first as production copies (read from prod on 2026-12-23). The tables
 * carry only the columns those functions and the migrations touch.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../../..');
const mig = (name: string) => readFileSync(resolve(ROOT, 'supabase/migrations', name), 'utf8');
const STUBS = readFileSync(resolve(__dirname, 'fixtures/jobRuntimeStubs.sql'), 'utf8');

const A = '00000000-0000-0000-0000-00000000000a'; // sender
const B = '00000000-0000-0000-0000-00000000000b'; // recipient
const C = '00000000-0000-0000-0000-0000000000c1'; // conversation

// Production body of search_documents_sync() before wave 1/2 patches.
const SYNC_PROD = `
CREATE OR REPLACE FUNCTION public.search_documents_sync()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  begin
    insert into public.search_reindex_queue (entity_type, entity_id)
    values (tg_argv[0], coalesce(new.id, old.id));
  exception when others then null;
  end;
  return coalesce(new, old);
end
$function$;`;

let db: PGlite;
type Row = Record<string, unknown>;
const one = async (q: string, p: unknown[] = []) => ((await db.query(q, p)).rows[0] ?? {}) as Row;
const all = async (q: string, p: unknown[] = []) => (await db.query(q, p)).rows as Row[];
/** Earlier queued rows are moved back a second first: two sends can share a
 *  timestamp, and "latest per conversation" must not depend on a tie. */
const send = async (content = 'hello') => {
  await db.query(
    `update public.dm_push_queue set queued_at = queued_at - interval '1 second' where processed_at is null`,
  );
  return db.query(
    `insert into public.messages (conversation_id, sender_id, content) values ($1, $2, $3)`,
    [C, A, content],
  );
};
const openJobs = async () =>
  Number(
    (
      await one(
        `select count(*)::int n from public.runtime_jobs where dedupe_key = 'dm_push' and status in ('queued','running')`,
      )
    ).n,
  );
const claim = () => all(`select * from public.claim_dm_push_batch()`);
/** Close every open dm_push job, as the runner would after a run. */
const finishJobs = () =>
  db.query(
    `update public.runtime_jobs set status = 'succeeded', finished_at = now() where dedupe_key = 'dm_push' and status in ('queued','running')`,
  );

beforeAll(async () => {
  db = await PGlite.create();
  await db.exec(STUBS);
  await db.exec(mig('99991797004762_job_runtime.sql'));
  await db.exec(`
    create table public.profiles (user_id uuid primary key, display_name text, privacy_settings jsonb default '{}',
      dm_push_enabled boolean default true, dnd_until timestamptz);
    create table public.conversations (id uuid primary key, last_message_id uuid, last_message_at timestamptz,
      updated_at timestamptz);
    create table public.conversation_participants (conversation_id uuid, user_id uuid, is_muted boolean default false,
      last_read_at timestamptz);
    create table public.messages (id uuid primary key default gen_random_uuid(), conversation_id uuid, sender_id uuid,
      content text not null default '', message_type text default 'text', ciphertext text,
      created_at timestamptz default now(), deleted_at timestamptz, expires_at timestamptz);
    create table public.notifications (user_id uuid, type text, title text, content text, action_url text,
      related_id uuid, read boolean, created_at timestamptz, updated_at timestamptz);
    create unique index on public.notifications (user_id, related_id) where type = 'dm';
    create table public.dm_push_queue (id uuid primary key default gen_random_uuid(), recipient_id uuid not null,
      conversation_id uuid not null, sender_name text, preview text, queued_at timestamptz default now(),
      processed_at timestamptz);
    create table public.user_relationships (user_id uuid, target_user_id uuid, relationship_type text);
    create function public.is_blocked(p_a uuid, p_b uuid) returns boolean language sql as $$
      select exists (select 1 from public.user_relationships where relationship_type = 'block'
        and ((user_id = p_a and target_user_id = p_b) or (user_id = p_b and target_user_id = p_a))) $$;
    insert into public.admin_automations (slug, name, enabled, schedule, action)
      values ('push_realtime', 'push_realtime', true, '1-59/5 * * * *', '{"type":"cron"}');
  `);
  await db.query(
    `insert into public.profiles (user_id, display_name) values ($1, 'Sender'), ($2, 'Recipient')`,
    [A, B],
  );
  await db.query(`insert into public.conversations (id) values ($1)`, [C]);
  await db.query(
    `insert into public.conversation_participants (conversation_id, user_id) values ($1, $2), ($1, $3)`,
    [C, A, B],
  );
  await db.exec(mig('99991798027290_dm_push_queue_message_id.sql'));
  await db.exec(mig('99991798027295_dm_notify_trigger_ids_only.sql'));
  await db.exec(`create trigger trg_notify_on_direct_message after insert on public.messages
    for each row execute function public.notify_on_direct_message()`);
  // A pending row from before #7125: text, no message id.
  await db.query(
    `insert into public.dm_push_queue (recipient_id, conversation_id, sender_name, preview)
     values ($1, $2, 'Sender', 'old secret')`,
    [B, C],
  );
  const dm = mig('99991798031916_dm_push_ids_only_event_wake.sql');
  await db.exec(dm);
  await db.exec(dm); // idempotent
  // #7139 re-created the claim without the send-time checks; 040703 puts them back.
  await db.exec(mig('99991798035325_dm_push_queue_drop_text_columns.sql'));
  const restore = mig('99991798040703_dm_push_send_checks_restore.sql');
  await db.exec(restore);
  await db.exec(restore); // idempotent

  await db.exec(`
    create table public.search_reindex_queue (id bigserial primary key, entity_type text, entity_id uuid,
      created_at timestamptz default now());
    create table public.search_documents (entity_type text, entity_id uuid, safety_gated boolean not null default false,
      geog text);
    create table public.venues (id uuid primary key, safety_gated boolean default false);
  `);
  await db.exec(SYNC_PROD);
  await db.exec(`create trigger trg_search_documents_venue after insert or update or delete on public.venues
    for each row execute function public.search_documents_sync('venue')`);
  const gate = mig('99991798031998_search_gating_flip_immediate.sql');
  await db.exec(gate);
  await db.exec(gate);
}, 30000);

afterAll(async () => {
  await db?.close();
});

describe('DM push queue holds ids only', () => {
  it('a row from before #7125 (text, no message id) is not sent', async () => {
    expect(await claim()).toEqual([]);
    expect(
      await one(`select count(*)::int n from public.dm_push_queue where processed_at is null`),
    ).toEqual({ n: 0 });
  });

  it('a message queues its id, no text, and wakes one job', async () => {
    await db.query(`delete from public.dm_push_queue`);
    await send('first secret');
    const q = await all(`select * from public.dm_push_queue where processed_at is null`);
    expect(q).toHaveLength(1);
    expect(q[0]).toMatchObject({ recipient_id: B });
    expect(q[0]).not.toHaveProperty('sender_name');
    expect(q[0]).not.toHaveProperty('preview');
    expect(q[0].message_id).toBeTruthy();
    expect(await openJobs()).toBe(1);
  });

  it('a burst of messages (duplicate events) coalesces into the one open job', async () => {
    await send('second');
    await send('third');
    expect(await openJobs()).toBe(1);
  });

  it('the claim builds the push from the live message, latest per conversation', async () => {
    const rows = await claim();
    expect(rows).toEqual([
      { recipient_id: B, conversation_id: C, sender_name: 'Sender', preview: 'third' },
    ]);
    await finishJobs();
  });

  it('a crash after sending never resends: claimed rows are already processed', async () => {
    expect(await claim()).toEqual([]);
  });

  it('a message during an active run is claimed by the next round, not lost', async () => {
    await send('during run');
    await db.query(
      `update public.runtime_jobs set status = 'running' where dedupe_key = 'dm_push' and status = 'queued'`,
    );
    await send('also during run');
    expect(await openJobs()).toBe(1); // no second job while one runs
    expect((await claim()).map((r) => r.preview)).toEqual(['also during run']);
    await finishJobs();
  });

  it('a bulk insert wakes one job', async () => {
    await db.query(
      `insert into public.messages (conversation_id, sender_id, content) select $1, $2, 'bulk ' || g from generate_series(1, 200) g`,
      [C, A],
    );
    expect(await openJobs()).toBe(1);
    expect(await claim()).toHaveLength(1);
    await finishJobs();
  });
});

describe('send-time checks', () => {
  it('a block placed after the message stops the push', async () => {
    await send('x');
    await db.query(`insert into public.user_relationships values ($1, $2, 'block')`, [B, A]);
    expect(await claim()).toEqual([]);
    await db.query(`delete from public.user_relationships`);
    await finishJobs();
  });

  it('muting, a deleted message, or having read it stops the push', async () => {
    await send('x');
    await db.query(
      `update public.conversation_participants set is_muted = true where user_id = $1`,
      [B],
    );
    expect(await claim()).toEqual([]);
    await db.query(
      `update public.conversation_participants set is_muted = false where user_id = $1`,
      [B],
    );

    await send('y');
    await db.query(`update public.messages set deleted_at = now() where content = 'y'`);
    expect(await claim()).toEqual([]);

    await send('z');
    await db.query(
      `update public.conversation_participants set last_read_at = now() + interval '1 second' where user_id = $1`,
      [B],
    );
    expect(await claim()).toEqual([]);
    await db.query(
      `update public.conversation_participants set last_read_at = null where user_id = $1`,
      [B],
    );
    await finishJobs();
  });

  it('a discreet recipient gets no name and no text', async () => {
    await db.query(
      `update public.profiles set privacy_settings = '{"discreet_notifications":"true"}' where user_id = $1`,
      [B],
    );
    await send('private');
    expect(await claim()).toEqual([
      { recipient_id: B, conversation_id: C, sender_name: null, preview: null },
    ]);
    await db.query(`update public.profiles set privacy_settings = '{}' where user_id = $1`, [B]);
    await finishJobs();
  });
});

describe('disable and re-enable', () => {
  it('no job while push_realtime is disabled, and no stale backlog after re-enabling', async () => {
    await db.query(
      `update public.admin_automations set enabled = false where slug = 'push_realtime'`,
    );
    await send('while disabled');
    expect(await openJobs()).toBe(0);
    await db.query(
      `update public.dm_push_queue set queued_at = now() - interval '2 hours' where processed_at is null`,
    );
    await db.query(
      `update public.admin_automations set enabled = true where slug = 'push_realtime'`,
    );
    expect(await claim()).toEqual([]);
    expect(
      await one(`select count(*)::int n from public.dm_push_queue where processed_at is null`),
    ).toEqual({ n: 0 });
  });
});

describe('gating flip hides the search row at once', () => {
  const V = '00000000-0000-0000-0000-0000000000f1';
  it('sets safety_gated and clears geog in the same transaction', async () => {
    await db.query(`insert into public.venues (id) values ($1)`, [V]);
    await db.query(
      `insert into public.search_documents values ('venue', $1, false, 'POINT(8.5 47.4)')`,
      [V],
    );
    await db.query(`update public.venues set safety_gated = true where id = $1`, [V]);
    expect(
      await one(`select safety_gated, geog from public.search_documents where entity_id = $1`, [V]),
    ).toEqual({
      safety_gated: true,
      geog: null,
    });
    // The reindex is still queued, so the drain rewrites the row in full.
    expect(
      Number(
        (
          await one(
            `select count(*)::int n from public.search_reindex_queue where entity_id = $1`,
            [V],
          )
        ).n,
      ),
    ).toBeGreaterThan(0);
  });

  it('ungating waits for the drain', async () => {
    await db.query(`update public.venues set safety_gated = false where id = $1`, [V]);
    expect(
      (await one(`select safety_gated from public.search_documents where entity_id = $1`, [V]))
        .safety_gated,
    ).toBe(true);
  });
});
