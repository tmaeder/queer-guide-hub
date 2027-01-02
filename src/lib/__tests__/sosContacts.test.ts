// Runs *_sos_contacts and *_sos_recipient_switch end to end in PGlite, on top of the real 2026-06-23 SOS
// tables. The question it answers: who gets a distress signal, and who can read
// the coordinates in it.
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const dir = resolve(process.cwd(), 'supabase/migrations');
const read = (f: string) => readFileSync(resolve(dir, f), 'utf8');
const migration = read(readdirSync(dir).find((f) => f.endsWith('_sos_contacts.sql'))!);
const switches = read(readdirSync(dir).find((f) => f.endsWith('_sos_recipient_switch.sql'))!);
const allClear = read(readdirSync(dir).find((f) => f.endsWith('_sos_all_clear.sql'))!);
const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [ME, ALEX, SAM, KIM] = [1, 2, 3, 4].map(uid);

const base = `
create role anon; create role authenticated; create role service_role;
create schema auth; create schema api_private; create schema cron;
grant usage on schema public, auth, api_private to anon, authenticated, service_role;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create table public.admin_automations (slug text primary key, name text, description text, managed_by text,
  enabled boolean, trigger jsonb, schedule text, action jsonb, lifecycle_state text);
create function public.admin_automation_effective_command(a text, b text) returns text language sql as $$ select b $$;
create table cron.job (jobname text primary key, schedule text, command text);
create function cron.schedule(a text, b text, c text) returns bigint language sql as
  $$ insert into cron.job values (a, b, c) on conflict (jobname) do update set command = excluded.command; select 1::bigint $$;
create table public.runtime_jobs (id bigserial primary key, kind text, dedupe_key text, payload jsonb,
  max_attempts int, lease_seconds int, priority int, status text default 'queued');
create unique index on public.runtime_jobs (dedupe_key) where status in ('queued', 'running') and dedupe_key is not null;
create table public.profiles (user_id uuid primary key, display_name text);
create table public.user_relationships (
  id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id) on delete cascade,
  target_user_id uuid references auth.users(id) on delete cascade,
  relationship_type text, status text, unique (user_id, target_user_id));
create table public.notifications (
  id uuid primary key default gen_random_uuid(), user_id uuid, type text, title text, content text,
  action_url text, related_id uuid, read boolean default false, metadata jsonb,
  created_at timestamptz default now(),
  constraint notifications_type_check check (type = any (array['dm','sos','a_later_type'])));
create function public.are_friends(viewer uuid, owner uuid) returns boolean language sql stable security definer as $$
  select exists (select 1 from public.user_relationships ur where ur.relationship_type = 'friend' and ur.status = 'accepted'
    and ((ur.user_id = viewer and ur.target_user_id = owner) or (ur.user_id = owner and ur.target_user_id = viewer))) $$;
create function public.is_blocked(p_a uuid, p_b uuid) returns boolean language sql stable security definer as $$
  select exists (select 1 from public.user_relationships where relationship_type = 'block'
    and ((user_id = p_a and target_user_id = p_b) or (user_id = p_b and target_user_id = p_a))) $$;
insert into auth.users select unnest(array['${ME}','${ALEX}','${SAM}','${KIM}']::uuid[]);
insert into public.profiles values ('${ME}', 'Robin'), ('${ALEX}', 'Alex'), ('${SAM}', 'Sam');
create function api_private.export_my_data(p uuid) returns jsonb language plpgsql as $f$ begin return
  (select jsonb_agg(jsonb_build_object('location_deleted_at',x.location_deleted_at,'recipients',null)) from public.sos_alerts x); end $f$;
${read('20260623141131_sos_backend.sql')}
alter function public.send_sos(double precision, double precision, double precision, text) set schema api_private;
`;

let db: PGlite;
const as = async <T = Record<string, unknown>>(user: string, sql: string): Promise<T[]> => {
  await db.exec(`set test.uid = '${user}'; set role authenticated;`);
  try {
    return (await db.query<T>(sql)).rows;
  } finally {
    await db.exec('reset role;');
  }
};
const contact = (who: string, on: boolean, user = ME) =>
  as(user, `select public.sos_contact_set('${who}', ${on})`);
const recipients = async () =>
  (
    await db.query<{ r: string }>(`select r from api_private.sos_recipients('${ME}') r order by 1`)
  ).rows.map((x) => x.r);
const told = async (who: string) =>
  (await db.query(`select 1 from notifications where type = 'sos_contact' and user_id = '${who}'`))
    .rows.length;
const audience = async () =>
  (await as<{ audience: string }>(ME, 'select audience from sos_settings'))[0]?.audience;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(base);
  await db.exec(`insert into sos_alerts (id, sender_id) values ('${uid(90)}', '${ME}');
    insert into notifications (user_id, type, related_id, metadata) values ('${ALEX}', 'sos', '${uid(90)}', '{"lat":1,"lng":2,"sos":true}');`);
  await db.exec(migration);
  // Before the switches, active=false meant nothing while everyone was alerted (ME), and
  // "not chosen" otherwise (SAM).
  await db.exec(`insert into sos_settings (user_id, audience) values ('${SAM}', 'chosen');
    insert into sos_trusted_contacts (user_id, contact_id, active) values
      ('${ME}', '${ALEX}', false), ('${ME}', '${SAM}', true), ('${SAM}', '${ALEX}', false);`);
  await db.exec(switches);
  await db.exec(allClear);
}, 60_000);
afterAll(() => db.close());

let marks: unknown;
let backfilled: number | undefined;
let oldNotice: unknown;
beforeEach(async () => {
  backfilled ??= (await db.query('select 1 from sos_alert_recipients')).rows.length;
  marks ??= (
    await db.query('select user_id, contact_id, active from sos_trusted_contacts order by user_id')
  ).rows;
  oldNotice ??= (await db.query('select metadata, action_url from notifications')).rows[0];
  // Friendships run both ways: I asked Alex and Kim, Sam asked me.
  await db.exec(`delete from user_relationships; delete from notifications; delete from sos_alerts;
    delete from sos_trusted_contacts; delete from sos_settings; delete from runtime_jobs;
    insert into user_relationships (user_id, target_user_id, relationship_type, status) values
      ('${ME}', '${ALEX}', 'friend', 'accepted'), ('${SAM}', '${ME}', 'friend', 'accepted'),
      ('${ME}', '${KIM}', 'friend', 'pending');`);
});

describe('who an SOS reaches', () => {
  it('goes to every accepted friend until the member chooses', async () => {
    expect(await recipients()).toEqual([ALEX, SAM]);
  });

  it('goes only to chosen friends after the first choice', async () => {
    await contact(SAM, true);
    expect(await audience()).toBe('chosen');
    expect(await recipients()).toEqual([SAM]);
  });

  it('an empty choice reaches nobody, never everyone', async () => {
    await contact(SAM, true);
    await contact(SAM, false);
    expect(await recipients()).toEqual([]);
    await expect(as(ME, 'select * from api_private.send_sos()')).rejects.toThrow(
      'sos_no_recipients',
    );
  });

  it('can go back to all friends and keeps the marks', async () => {
    await contact(SAM, true);
    await as(ME, `select public.sos_audience_set('all')`);
    expect(await recipients()).toEqual([ALEX, SAM]);
    await as(ME, `select public.sos_audience_set('chosen')`);
    expect(await recipients()).toEqual([SAM]);
  });

  it.each([
    ['unfriended', `delete from user_relationships where user_id = '${SAM}'`],
    [
      'blocked while the friendship row is still there',
      `insert into user_relationships (user_id, target_user_id, relationship_type, status)
       values ('${ME}', '${SAM}', 'block', 'accepted')`,
    ],
  ])('drops a contact who was %s', async (_label, sql) => {
    await contact(SAM, true);
    await db.exec(sql);
    expect(await recipients()).toEqual([]);
    expect((await db.query('select 1 from sos_trusted_contacts')).rows).toHaveLength(0);
    expect(await told(SAM)).toBe(0);
  });
});

describe('one switch per friend', () => {
  const set = (who: string, on: boolean, user = ME) =>
    as(user, `select public.sos_recipient_set('${who}', ${on})`);

  it('leaves out only the person switched off, and tells nobody', async () => {
    await set(ALEX, false);
    expect(await recipients()).toEqual([SAM]);
    expect(await audience()).toBeUndefined();
    expect((await db.query('select 1 from notifications')).rows).toHaveLength(0);
  });

  it('switching on brings the person back, tells them once and narrows nothing', async () => {
    await set(ALEX, false);
    await set(ALEX, true);
    expect(await recipients()).toEqual([ALEX, SAM]);
    expect(await told(ALEX)).toBe(1);
    expect(await told(SAM)).toBe(0);
  });

  it('with everyone switched off an SOS reaches nobody', async () => {
    await set(ALEX, false);
    await set(SAM, false);
    await expect(as(ME, 'select * from api_private.send_sos()')).rejects.toThrow(
      'sos_no_recipients',
    );
  });

  it('keeps an earlier choice of people: others stay out until switched on', async () => {
    await contact(SAM, true);
    expect(await recipients()).toEqual([SAM]);
    await set(ALEX, true);
    expect(await recipients()).toEqual([ALEX, SAM]);
    await set(SAM, false);
    expect(await recipients()).toEqual([ALEX]);
  });

  it('a "no" saved before the request holds once it is accepted', async () => {
    await db.exec(`delete from user_relationships where target_user_id = '${KIM}'`);
    await set(KIM, false);
    await db.exec(`insert into user_relationships (user_id, target_user_id, relationship_type, status)
      values ('${ME}', '${KIM}', 'friend', 'pending');
      update user_relationships set status = 'accepted' where target_user_id = '${KIM}'`);
    expect(await recipients()).toEqual([ALEX, SAM]);
    expect(await told(KIM)).toBe(0);
  });

  it('a "yes" on a sent request is told only once it is accepted', async () => {
    await set(KIM, true);
    expect(await told(KIM)).toBe(0);
    await db.exec(
      `update user_relationships set status = 'accepted' where target_user_id = '${KIM}'`,
    );
    expect(await recipients()).toEqual([ALEX, SAM, KIM]);
    expect(await told(KIM)).toBe(1);
  });

  it('a "no" to someone who asked me holds after I accept', async () => {
    await set(ME, false, KIM);
    await db.exec(
      `update user_relationships set status = 'accepted' where target_user_id = '${KIM}'`,
    );
    const { rows } = await db.query(`select * from api_private.sos_recipients('${KIM}')`);
    expect(rows).toHaveLength(0);
  });

  it('refuses to switch on a stranger or myself, and hides my marks from the other person', async () => {
    await expect(set(KIM, true, SAM)).rejects.toThrow('sos_not_a_friend');
    await expect(set(ME, false)).rejects.toThrow('invalid argument');
    await set(ALEX, false);
    expect(await as(ALEX, 'select * from sos_trusted_contacts')).toHaveLength(0);
  });

  it('"All friends" from an older app version really means all', async () => {
    await set(ALEX, false);
    await as(ME, `select public.sos_audience_set('all')`);
    expect(await recipients()).toEqual([ALEX, SAM]);
  });
});

describe('choosing a contact', () => {
  it('tells them once, not on every off and on', async () => {
    await contact(SAM, true);
    expect(await told(SAM)).toBe(1);
    await db.exec('update notifications set read = true');
    await contact(SAM, false);
    await contact(SAM, true);
    expect(await told(SAM)).toBe(1);
  });

  it('takes an unread message back and sends a new one when chosen again', async () => {
    await contact(SAM, true);
    await contact(SAM, false);
    expect(await told(SAM)).toBe(0);
    await contact(SAM, true);
    expect(await told(SAM)).toBe(1);
  });

  it('a mark on an open request waits for the answer and does not narrow the SOS', async () => {
    await contact(KIM, true);
    expect(await audience()).toBeUndefined();
    expect(await told(KIM)).toBe(0);
    expect(await recipients()).toEqual([ALEX, SAM]);
    await as(ME, `select public.sos_audience_set('chosen')`);
    expect(await recipients()).toEqual([]);
    await db.exec(
      `update user_relationships set status = 'accepted' where target_user_id = '${KIM}'`,
    );
    expect(await recipients()).toEqual([KIM]);
    expect(await told(KIM)).toBe(1);
  });

  it('a declined request looks the same as an open one', async () => {
    await db.exec(
      `update user_relationships set status = 'rejected' where target_user_id = '${KIM}'`,
    );
    await contact(KIM, true);
    expect(await told(KIM)).toBe(0);
  });

  it('refuses a stranger, and someone whose request I have not answered', async () => {
    await expect(contact(KIM, true, SAM)).rejects.toThrow('sos_not_a_friend');
    await expect(contact(ME, true, KIM)).rejects.toThrow('sos_not_a_friend');
  });

  it('cannot be written around the function', async () => {
    await expect(
      as(ME, `insert into sos_trusted_contacts (user_id, contact_id) values ('${ME}', '${KIM}')`),
    ).rejects.toThrow('permission denied');
  });
});

describe('the alert', () => {
  const visible = async (who: string) => (await as(who, 'select lat from sos_alerts')).length;

  it('is delivered to and readable by the chosen friend only', async () => {
    await contact(SAM, true);
    const [sent] = await as<{ recipients: number }>(
      ME,
      'select * from api_private.send_sos(52.5, 13.4)',
    );
    expect(sent.recipients).toBe(1);
    expect((await db.query(`select user_id from notifications where type = 'sos'`)).rows).toEqual([
      { user_id: SAM },
    ]);
    expect(await visible(SAM)).toBe(1);
    expect(await visible(ALEX)).toBe(0);
    expect(await visible(ME)).toBe(1);
  });

  it('is no longer readable once the friendship ends', async () => {
    await as(ME, 'select * from api_private.send_sos(52.5, 13.4)');
    expect(await visible(SAM)).toBe(1);
    await db.exec(`delete from user_relationships where user_id = '${SAM}'`);
    expect(await visible(SAM)).toBe(0);
  });

  it('queues one push job that names the alert and nobody', async () => {
    const [sent] = await as<{ alert_id: string }>(
      ME,
      'select * from api_private.send_sos(52.5, 13.4)',
    );
    const jobs = (
      await db.query<{ payload: object; priority: number }>('select * from runtime_jobs')
    ).rows;
    expect(jobs).toHaveLength(1);
    expect(jobs[0].payload).toMatchObject({
      function: 'push-dispatcher',
      body: { kind: 'sos', alert_id: sent.alert_id },
    });
  });

  it('still reaches the inbox when the push cannot be queued', async () => {
    await db.exec('alter table runtime_jobs rename to runtime_jobs_gone');
    try {
      await as(ME, 'select * from api_private.send_sos()');
      expect((await db.query(`select 1 from notifications where type = 'sos'`)).rows).toHaveLength(
        2,
      );
    } finally {
      await db.exec('alter table runtime_jobs_gone rename to runtime_jobs');
    }
  });

  it('links to the alert and keeps the coordinates out of the notification', async () => {
    const [sent] = await as<{ alert_id: string }>(
      ME,
      'select * from api_private.send_sos(52.5, 13.4)',
    );
    const { rows } = await db.query<{ action_url: string; metadata: object }>(
      `select action_url, metadata from notifications where type = 'sos'`,
    );
    expect(rows[0].action_url).toBe(`/sos/${sent.alert_id}`);
    expect(JSON.stringify(rows)).not.toContain('52.5');
  });

  it('loses its location after 7 days, not before, and keeps the rest', async () => {
    await db.exec(`insert into sos_alerts (id, sender_id, lat, lng, accuracy, created_at) values
      ('${uid(91)}', '${ME}', 52.5, 13.4, 20, now() - interval '7 days 1 minute'),
      ('${uid(92)}', '${ME}', 52.5, 13.4, 20, now() - interval '6 days 23 hours'),
      ('${uid(93)}', '${ME}', null, null, null, now() - interval '30 days')`);
    const { rows: jobs } = await db.query<{ command: string }>(
      `select command from cron.job where jobname = 'sos_location_purge'`,
    );
    await db.exec(jobs[0].command);
    const { rows } = await db.query(
      `select lat, lng, accuracy, location_deleted_at is not null as deleted from sos_alerts order by id`,
    );
    expect(rows).toEqual([
      { lat: null, lng: null, accuracy: null, deleted: true },
      { lat: 52.5, lng: 13.4, accuracy: 20, deleted: false },
      // Never had a location: must not claim that one was deleted.
      { lat: null, lng: null, accuracy: null, deleted: false },
    ]);
  });

  it('keeps the cooldown', async () => {
    await as(ME, 'select * from api_private.send_sos()');
    await expect(as(ME, 'select * from api_private.send_sos()')).rejects.toThrow('sos_cooldown');
  });
});

describe('the all clear', () => {
  interface Status {
    can_act: boolean;
    ok_at: string | null;
    contact_me: boolean;
    contact_name: string | null;
    spoke_ok: boolean | null;
    spoke_name: string | null;
    resolved_at: string | null;
    people: string[] | null;
  }
  let id: string;
  const call = (who: string, fn: string, arg = '') => as(who, `select public.${fn}('${id}'${arg})`);
  const status = async (who: string) =>
    (await as<{ s: Status | null }>(who, `select public.sos_status('${id}') s`))[0].s;
  const inbox = async (who: string) =>
    (
      await db.query<{ title: string; content: string; read: boolean }>(
        `select title, content, read from notifications where type = 'sos' and user_id = '${who}'`,
      )
    ).rows;
  const pushed = async (event: string) =>
    (
      await db.query<{ u: string }>(
        `select u from public.sos_push_audience('${id}', '${event}') u order by 1`,
      )
    ).rows.map((r) => r.u);
  const jobs = async () =>
    (
      await db.query<{ e: string | null }>(
        `select payload->'body'->>'event' e from runtime_jobs order by id`,
      )
    ).rows.map((r) => r.e);
  const stored = async () =>
    (await db.query<Record<string, unknown>>(`select * from sos_alerts where id = '${id}'`))
      .rows[0];
  const remind = async () =>
    (await db.query<{ r: { reminded: number } }>('select api_private.run_sos_reminders() r'))
      .rows[0].r.reminded;
  const age = (interval: string) =>
    db.exec(`update sos_alerts set created_at = now() - interval '${interval}' where id = '${id}'`);

  beforeEach(async () => {
    id = (
      await as<{ alert_id: string }>(ME, 'select * from api_private.send_sos(52.5, 13.4, 9)')
    )[0].alert_id;
    await db.exec('update notifications set read = true');
  });

  it('"I am okay" asks for a conversation and ends nothing', async () => {
    await call(ME, 'sos_report_ok');
    expect(await stored()).toMatchObject({ lat: 52.5, resolved_at: null });
    expect(await inbox(SAM)).toEqual([
      {
        title: 'Robin says they are okay',
        content: expect.stringContaining('Please speak with each other'),
        read: false,
      },
    ]);
    expect(await pushed('ok')).toEqual([ALEX, SAM]);
    expect(await jobs()).toEqual([null, 'ok']);
    await call(ME, 'sos_report_ok');
    expect(await jobs()).toHaveLength(2);
  });

  it('shows the others who is getting in touch, and someone else can take over', async () => {
    await call(SAM, 'sos_take_contact');
    expect(await status(SAM)).toMatchObject({ contact_me: true });
    expect(await status(ALEX)).toMatchObject({ contact_me: false, contact_name: 'Sam' });
    expect(await inbox(ME)).toMatchObject([{ title: 'Sam is getting in touch with you' }]);
    await call(ALEX, 'sos_take_contact');
    expect(await status(SAM)).toMatchObject({ contact_me: false, contact_name: 'Alex' });
    // No push to the sender: their phone may be in someone else's hands.
    expect(await jobs()).toEqual([null]);
  });

  it('ends only when someone has spoken with them, and then deletes the location', async () => {
    await call(SAM, 'sos_confirm_talk', ', true');
    expect(await stored()).toMatchObject({ lat: null, lng: null, accuracy: null, spoke_by: SAM });
    expect((await stored()).location_deleted_at).not.toBeNull();
    expect(await inbox(ALEX)).toMatchObject([
      { title: 'All clear for Robin', content: 'Sam spoke with them.', read: false },
    ]);
    expect(await inbox(ME)).toMatchObject([{ content: 'Sam confirmed that you spoke.' }]);
    expect(await inbox(SAM)).toMatchObject([{ read: true }]);
    expect(await pushed('resolved')).toEqual([ALEX]);
    expect(await status(ALEX)).toMatchObject({ can_act: false, spoke_ok: true, spoke_name: 'Sam' });
    for (const fn of [
      () => call(ME, 'sos_report_ok'),
      () => call(ALEX, 'sos_take_contact'),
      () => call(ALEX, 'sos_confirm_talk', ', false'),
    ])
      await expect(fn()).rejects.toThrow('sos_closed');
  });

  it('does not claim a deleted location when none was shared', async () => {
    await db.exec('update sos_alerts set lat = null, lng = null, accuracy = null');
    await call(SAM, 'sos_confirm_talk', ', true');
    expect((await stored()).location_deleted_at).toBeNull();
  });

  it('"still needs help" keeps it open, withdraws "I am okay" and alerts the others once', async () => {
    await call(ME, 'sos_report_ok');
    await call(SAM, 'sos_confirm_talk', ', false');
    expect(await stored()).toMatchObject({ lat: 52.5, ok_at: null, resolved_at: null });
    expect(await inbox(ALEX)).toMatchObject([{ title: 'Robin still needs help', read: false }]);
    expect(await pushed('help')).toEqual([ALEX]);
    // The outdated good news must not go out any more.
    expect(await pushed('ok')).toEqual([]);
    await db.exec('update notifications set read = true');
    await db.exec(`update runtime_jobs set status = 'done'`);
    await call(SAM, 'sos_confirm_talk', ', false');
    expect(await inbox(ALEX)).toMatchObject([{ read: true }]);
    await call(ME, 'sos_report_ok');
    await call(SAM, 'sos_confirm_talk', ', true');
    expect(await status(ME)).toMatchObject({ spoke_ok: true });
    expect(await pushed('help')).toEqual([]);
  });

  it('nobody can end their own SOS, and a stranger learns nothing', async () => {
    for (const who of [ME, KIM])
      await expect(call(who, 'sos_confirm_talk', ', true')).rejects.toThrow('sos_not_available');
    await expect(call(KIM, 'sos_take_contact')).rejects.toThrow('sos_not_available');
    await expect(call(SAM, 'sos_report_ok')).rejects.toThrow('sos_not_available');
    await expect(
      as(ME, `update sos_alerts set resolved_at = now() where id = '${id}'`),
    ).rejects.toThrow('permission denied');
    expect(await status(KIM)).toBeNull();
  });

  it('shows the list of alerted people to the sender only', async () => {
    expect((await status(ME))?.people).toEqual(['Alex', 'Sam']);
    expect((await status(SAM))?.people).toBeNull();
    expect(JSON.stringify(await status(SAM))).not.toContain('Alex');
  });

  it('hides a name from someone who was blocked', async () => {
    await call(SAM, 'sos_take_contact');
    await db.exec(`insert into user_relationships (user_id, target_user_id, relationship_type, status)
      values ('${SAM}', '${ALEX}', 'block', 'accepted')`);
    const seen = await status(ALEX);
    expect(seen).toMatchObject({ contact_name: null });
    expect(JSON.stringify(seen)).not.toContain('Sam');
  });

  it('ends for a recipient when the friendship ends', async () => {
    await db.exec(`delete from user_relationships where user_id = '${SAM}'`);
    expect(await status(SAM)).toBeNull();
    await expect(call(SAM, 'sos_confirm_talk', ', true')).rejects.toThrow('sos_not_available');
    await call(ME, 'sos_report_ok');
    expect(await inbox(SAM)).toMatchObject([{ title: 'Robin needs help', read: true }]);
    expect(await pushed('ok')).toEqual([ALEX]);
  });

  it('reminds everyone once after 15 minutes without a conversation', async () => {
    await age('14 minutes');
    expect(await remind()).toBe(0);
    await age('16 minutes');
    await call(SAM, 'sos_take_contact');
    expect(await remind()).toBe(1);
    expect(await remind()).toBe(0);
    expect(await inbox(SAM)).toMatchObject([
      { title: 'Nobody has spoken with Robin yet', read: false },
    ]);
    expect(await pushed('reminder')).toEqual([ALEX, SAM]);
    await call(SAM, 'sos_confirm_talk', ', true');
    expect(await pushed('reminder')).toEqual([]);
  });

  it.each([
    ['after a conversation', '16 minutes', true],
    ['about an old SOS', '61 minutes', false],
  ])('does not remind %s', async (_label, interval, talked) => {
    await age(interval);
    if (talked) await call(SAM, 'sos_confirm_talk', ', false');
    expect(await remind()).toBe(0);
  });

  it('closes an old SOS for answers without calling it solved', async () => {
    await age('8 days');
    expect(await status(SAM)).toMatchObject({ can_act: false, resolved_at: null });
    await expect(call(SAM, 'sos_confirm_talk', ', true')).rejects.toThrow('sos_closed');
  });

  it('puts the new fields into the data export', async () => {
    const { rows } = await db.query<{ d: string }>(
      `select pg_get_functiondef('api_private.export_my_data(uuid)'::regprocedure) d`,
    );
    for (const f of ['ok_at', 'contact_id', 'spoke_by', 'spoke_ok', 'reminded_at'])
      expect(rows[0].d.split(`'${f}',x.${f}`)).toHaveLength(2);
  });
});

describe('the migration', () => {
  it('records who received earlier alerts', () => expect(backfilled).toBe(1));

  it('removes coordinates copied into earlier notifications', () =>
    expect(oldNotice).toEqual({ metadata: { sos: true }, action_url: `/sos/${uid(90)}` }));

  it('extends the live notification types without dropping one', async () => {
    const { rows } = await db.query<{ d: string }>(
      `select pg_get_constraintdef(oid) d from pg_constraint where conname = 'notifications_type_check'`,
    );
    expect(rows[0].d).toContain('a_later_type');
    expect(rows[0].d).toContain('sos_contact');
  });

  it('leaves nobody out who got the SOS before the switches existed', () =>
    expect(marks).toEqual([
      { user_id: ME, contact_id: SAM, active: true },
      { user_id: SAM, contact_id: ALEX, active: false },
    ]));

  it('can run twice without losing a choice', async () => {
    await as(ME, `select public.sos_recipient_set('${ALEX}', false)`);
    await db.exec(migration);
    await db.exec(switches);
    await db.exec(allClear);
    expect(await recipients()).toEqual([SAM]);
  });
});
