/** @vitest-environment jsdom */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const sql = (name: string) =>
  readFileSync(resolve(process.cwd(), 'supabase/migrations', name), 'utf8');

const db = new PGlite();
const titles = async (query: string, descriptions: boolean) =>
  (
    await db.query<{ title: string }>(
      'select title from public.public_event_matches($1, $2) order by title',
      [query, descriptions],
    )
  ).rows.map((row) => row.title);

beforeAll(async () => {
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema api_private; create schema auth;
    create function auth.uid() returns uuid language sql stable as 'select null::uuid';
    create table public.events (
      id uuid primary key default gen_random_uuid(), title text, description text,
      start_date timestamptz, end_date timestamptz, is_public boolean default true,
      safety_gated boolean default false, duplicate_of_id uuid, review_status text);
    insert into public.events (title, description, start_date, end_date) values
      ('Running', 'by the river', now() - interval '1 day', now() + interval '1 day'),
      ('Future', 'by the river', now() + interval '1 day', null),
      ('Ended', 'by the river', now() - interval '3 days', now() - interval '1 day'),
      ('Started, no end', 'by the river', now() - interval '1 day', null),
      ('River night', null, now() - interval '900 days', null);
  `);
  await db.exec(sql('99991798541523_indexed_public_event_matches.sql'));
  await db.exec(sql('99991798541524_pin_event_matches_search_path.sql'));
  await db.exec(sql('99991798574006_event_matches_keep_running_events.sql'));
}, 30000);
afterAll(() => db.close());

describe('public_event_matches', () => {
  it('finds running and future events by description, and titles of any year', async () => {
    expect(await titles('river', true)).toEqual(['Future', 'River night', 'Running']);
  });

  it('does not let running events push out future ones', async () => {
    await db.exec(`insert into public.events (title, description, start_date, end_date)
      select 'Crowd', 'crowded river', now() - interval '2 days', now() + interval '9 days'
      from generate_series(1, 150)`);
    const found = await titles('river', true);
    expect(found).toContain('Future');
    expect(found.filter((title) => title === 'Crowd').length).toBeLessThanOrEqual(100);
    expect(found).toContain('Running');
  });

  it('does not let editorially hidden running matches consume the visible running limit', async () => {
    await db.exec(`insert into public.events
      (title, description, start_date, end_date, review_status) values
      ('Visible running', 'find the cedar', now() - interval '2 days', now() + interval '1 day', 'approved'),
      ('Visible future', 'find the cedar', now() + interval '1 day', null, 'approved');
      insert into public.events (title, description, start_date, end_date, review_status)
      select 'Hidden running', 'find the cedar', now() - interval '1 hour', now() + interval '1 day',
        (array['archived', 'pending', 'pending_review', 'rejected'])[(n % 4) + 1]
      from generate_series(1, 104) as series(n)`);
    expect(await titles('cedar', true)).toEqual(['Visible future', 'Visible running']);
  });

  it('searches titles only when descriptions are off', async () => {
    expect(await titles('river', false)).toEqual(['River night']);
  });

  it('keeps the pinned search path and caller permissions', async () => {
    const { rows } = await db.query(
      "select prosecdef, proconfig, has_function_privilege('anon', oid, 'execute') as anon from pg_proc where proname = 'public_event_matches'",
    );
    expect(rows).toEqual([{ prosecdef: false, proconfig: ['search_path=""'], anon: true }]);
  });
});
