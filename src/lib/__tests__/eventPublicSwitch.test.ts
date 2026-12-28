import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';

// Runs the policies of the migration against one event of each kind. The
// existing safety policy is recreated beside them: both have to hold.
const sql = readFileSync(
  resolve(__dirname, '../../../supabase/migrations/99991798401726_event_public_switch.sql'),
  'utf8',
);
const policies = sql.slice(sql.indexOf('drop policy'), sql.indexOf('do $patch$'));
const uuid = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const [CREATOR, GROUP_MEMBER, OTHER, GROUP] = [uuid(1), uuid(2), uuid(3), uuid(9)];

let db: PGlite;
const visible = async (role: 'anon' | 'authenticated', uid = '', staff = false) => {
  await db.exec(
    `reset role; set test.uid = '${uid}'; set test.staff = '${staff}'; set role ${role}`,
  );
  const { rows } = await db.query<{ title: string }>(
    'select title from public.events order by title',
  );
  return rows.map((r) => r.title);
};

beforeEach(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated;
    create schema api_private; create schema auth;
    grant usage on schema api_private, auth to anon, authenticated;
    create type public.app_role as enum ('admin', 'moderator', 'editor');
    create function auth.uid() returns uuid language sql stable as
      $$select nullif(current_setting('test.uid', true), '')::uuid$$;
    create function api_private.has_any_role_jwt(public.app_role[]) returns boolean language sql stable as
      $$select current_setting('test.staff', true) = 'true'$$;
    create table public.group_memberships (group_id uuid, user_id uuid);
    create table public.events (id uuid primary key default gen_random_uuid(), title text,
      is_public boolean not null default true, safety_gated boolean not null default false,
      created_by uuid, group_id uuid);
    create table public.event_sources (event_id uuid, note text);
    create table public.event_personality_links (event_id uuid);
    create table public.content_translations (table_name text, record_id uuid);
    alter table public.events enable row level security;
    alter table public.event_sources enable row level security;
    alter table public.event_personality_links enable row level security;
    alter table public.content_translations enable row level security;
    create policy safety on public.events for select using (not safety_gated or auth.uid() is not null);
    create policy s on public.event_sources for select using (true);
    create policy p on public.event_personality_links for select using (true);
    create policy t on public.content_translations for select using (true);
    grant select on all tables in schema public to anon, authenticated;
    insert into public.events (title, is_public, safety_gated, created_by, group_id) values
      ('gated', true, true, null, null), ('hidden', false, false, '${CREATOR}', '${GROUP}'),
      ('hidden and gated', false, true, null, null), ('public', true, false, null, null);
    insert into public.group_memberships values ('${GROUP}', '${GROUP_MEMBER}');
    insert into public.event_sources select id, title from public.events;
    insert into public.content_translations select 'events', id from public.events;
    insert into public.content_translations values ('venues', gen_random_uuid());
    ${policies}
  `);
});

describe('event public switch', () => {
  it('hides a non-public event from visitors and keeps the safety gate', async () => {
    expect(await visible('anon')).toEqual(['public']);
    expect(await visible('authenticated', OTHER)).toEqual(['gated', 'public']);
  });

  it('keeps it readable for its creator, its group and staff', async () => {
    expect(await visible('authenticated', CREATOR)).toEqual(['gated', 'hidden', 'public']);
    expect(await visible('authenticated', GROUP_MEMBER)).toEqual(['gated', 'hidden', 'public']);
    expect(await visible('authenticated', OTHER, true)).toHaveLength(4);
  });

  it('hides the copies of its content', async () => {
    await visible('authenticated', OTHER);
    const count = async (from: string) =>
      (await db.query<{ n: number }>(`select count(*)::int n from public.${from}`)).rows[0].n;
    expect(await count('event_sources')).toBe(2);
    expect(await count(`content_translations where table_name = 'events'`)).toBe(2);
    expect(await count(`content_translations where table_name = 'venues'`)).toBe(1);
  });

  it('re-indexes on a change and leaves non-public events out of search', () => {
    expect(sql).toContain('where e.is_public and e.duplicate_of_id is null');
    expect(sql).toContain('(old.is_public IS DISTINCT FROM new.is_public)');
  });
});
