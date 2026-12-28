/**
 * Runs the migration in PGlite with reduced stand-ins for the merge helpers:
 * who may merge, what stops a merge, and that choices and undo reach the
 * recorded audit rows in the right order.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { beforeEach, describe, expect, it } from 'vitest';

const DIR = join(process.cwd(), 'supabase', 'migrations');
const MIGRATION = readFileSync(
  join(
    DIR,
    readdirSync(DIR).find((f) => f.endsWith('_admin_merge_selected_events.sql'))!,
  ),
  'utf8',
);
const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const [A, B, C, ADMIN, MODERATOR, DE, CH] = [1, 2, 3, 4, 5, 6, 7].map(id);

let db: PGlite;
const value = async <T>(sql: string) =>
  Object.values((await db.query<Record<string, unknown>>(sql)).rows[0])[0] as T;
type Preview = {
  revision: string;
  automatic: Record<string, unknown>;
  blockers: { code: string }[];
  warnings: { code: string }[];
  records: { id: string; sources: unknown[]; redirects: string[] }[];
};
const list = (ids: string[]) => `array[${ids.map((x) => `'${x}'`).join(',')}]::uuid[]`;
const preview = (keep: string, drops: string[]) =>
  value<Preview>(`select public.admin_event_merge_preview('${keep}', ${list(drops)})`);
const merge = async (keep: string, drops: string[], choices = {}, confirmed = '{}') =>
  value<{ audit_ids: string[] }>(`select public.admin_merge_events('${keep}', ${list(drops)},
    '${(await preview(keep, drops)).revision}', '${JSON.stringify(choices)}', '${confirmed}')`);
const as = (user: string) =>
  db.exec(`select set_config('request.jwt.claims', '{"sub":"${user}"}', false)`);

beforeEach(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema api_private; create schema auth;
    create function auth.uid() returns uuid language sql stable as
      $$ select (nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'sub')::uuid $$;
    create table public.user_roles(user_id uuid, role text);
    insert into public.user_roles values ('${ADMIN}', 'admin'), ('${MODERATOR}', 'moderator');
    create table public.countries(id uuid, code text);
    insert into public.countries values ('${DE}', 'DE'), ('${CH}', 'CH');
    create function public.geo_countries_equivalent(text, text) returns boolean language sql as 'select $1 = $2';
    create table public.events(id uuid primary key, title text, slug text, description text, start_date timestamptz,
      timezone text, city text, city_id uuid, country_id uuid default '${DE}', venue_id uuid, venue_name text,
      latitude numeric, longitude numeric, is_public boolean default true, parent_event_id uuid, series_key text,
      duplicate_of_id uuid, status text, created_at timestamptz);
    create table public.event_sources(id uuid default gen_random_uuid(), event_id uuid, source_slug text,
      source_url text, is_primary boolean default true);
    create table public.event_slug_redirects(old_slug text primary key, event_id uuid);
    create table public.event_attendees(event_id uuid); create table public.trip_places(event_id uuid);
    create table public.event_favorites(event_id uuid);
    create table public.guide_picks(entity_type text, entity_id uuid);
    create table public.dedup_review_queue(id uuid default gen_random_uuid(), entity_type text, keep_id uuid, drop_id uuid,
      status text, decision_kind text, merge_audit_id uuid, reviewer_id uuid, reviewed_at timestamptz);
    create table public.entity_merge_audit(id uuid primary key default gen_random_uuid(), entity_type text,
      keep_id uuid, drop_id uuid, details jsonb, position int generated always as identity, undone_at timestamptz);
    create table undo_log(audit uuid, position int generated always as identity);
    create function api_private.dedup_review_merge_keys(text) returns text[] language sql as
      $$ select array['title','description','start_date','venue_name','latitude','longitude'] $$;
    create function public.merge_gap_patch(text, a jsonb, b jsonb) returns jsonb language sql as $$
      select coalesce(jsonb_object_agg(key, value), '{}') from jsonb_each(b)
      where key = 'description' and value <> 'null' and a->key = 'null' $$;
    create function public.merge_gap_write(text, target uuid, patch jsonb) returns void language sql as $$
      update public.events e set title = coalesce(patch->>'title', e.title),
        description = case when patch ? 'description' then patch->>'description' else e.description end where id = target $$;
    create function public._dedup_write_corroboration_signal(text, uuid, uuid, uuid, text) returns void language sql as 'select';
    create function public._event_merge_core(k uuid, d uuid, actor uuid) returns jsonb language plpgsql as $$
      declare a uuid; p jsonb; k_row jsonb; d_row jsonb; begin
      select to_jsonb(e) into k_row from public.events e where e.id = k;
      select to_jsonb(e) into d_row from public.events e where e.id = d;
      p := public.merge_gap_patch('event', k_row, d_row);
      update public.event_sources set event_id = k where event_id = d;
      insert into public.event_slug_redirects values (d_row->>'slug', k);
      update public.events set duplicate_of_id = k where id = d;
      perform public.merge_gap_write('events', k, p);
      insert into public.entity_merge_audit(entity_type, keep_id, drop_id, details) values ('event', k, d,
        jsonb_build_object('field_transfer', jsonb_build_object('before', '{}'::jsonb, 'after', p))) returning id into a;
      return jsonb_build_object('audit_id', a); end $$;
    create function public.unmerge_entities(a uuid, boolean) returns void language sql as
      'insert into public.undo_log(audit) values (a)';
    insert into public.events(id, title, slug, description, start_date, latitude, longitude) values
      ('${A}', 'A', 'a', null, '2027-01-01 20:00+00', 1, 2),
      ('${B}', 'B', 'b', 'from b', '2027-01-01 20:00+00', 3, 4),
      ('${C}', 'C', 'c', 'from c', '2027-01-01 20:00+00', 5, null);
    insert into public.event_sources(event_id, source_slug) values ('${A}', 'one'), ('${B}', 'two'), ('${C}', 'three');
    insert into public.event_slug_redirects values ('older-b', '${B}');`);
  await db.exec(MIGRATION);
  await as(ADMIN);
}, 30000);

describe('merge selected events', () => {
  it('previews values, sources and redirects without changing anything', async () => {
    const result = await preview(A, [B, C]);
    expect(result.automatic).toMatchObject({
      title: 'A',
      description: 'from b',
      coordinates: { latitude: 1, longitude: 2 },
    });
    expect(result.records.map((r) => [r.id, r.sources.length, r.redirects])).toEqual([
      [A, 1, []],
      [B, 1, ['older-b']],
      [C, 1, []],
    ]);
    expect(
      await value('select count(*)::int from public.events where duplicate_of_id is null'),
    ).toBe(3);
  });

  it('merges several events, applies the choices and records them for the undo', async () => {
    const result = await merge(A, [B, C], { title: B, description: C });
    expect(
      await value(`select title || '/' || description from public.events where id = '${A}'`),
    ).toBe('B/from c');
    expect(
      await value(`select count(*)::int from public.event_sources where event_id = '${A}'`),
    ).toBe(3);
    const details = await value<Record<string, Record<string, unknown>>>(
      `select details from public.entity_merge_audit where id = '${result.audit_ids[1]}'`,
    );
    // The state ahead of the last merge: the first one had filled the description.
    expect(details.field_transfer).toMatchObject({
      before: { title: 'A', description: 'from b' },
      after: { title: 'B', description: 'from c' },
      field_choices: { title: B, description: C },
    });
    await value(`select public.admin_undo_event_merges(${list(result.audit_ids)})`);
    expect(await value('select jsonb_agg(audit order by position) from undo_log')).toEqual(
      [...result.audit_ids].reverse(),
    );
  });

  it('closes open review pairs of the merged events', async () => {
    await db.exec(`insert into public.dedup_review_queue(entity_type, keep_id, drop_id, status) values
      ('event', '${B}', '${A}', 'open'), ('event', '${B}', '${C}', 'open')`);
    await merge(A, [B]);
    expect(
      await value('select jsonb_agg(status order by status) from public.dedup_review_queue'),
    ).toEqual(['approved', 'superseded']);
  });

  it('asks for a confirmation of different times and earlier decisions', async () => {
    await db.exec(`update public.events set start_date = '2027-01-08 20:00+00' where id = '${B}';
      insert into public.dedup_review_queue(entity_type, keep_id, drop_id, status, decision_kind)
        values ('event', '${B}', '${A}', 'rejected', 'human_distinct')`);
    await expect(merge(A, [B], {}, '{start}')).rejects.toThrow('confirm first: decided_distinct');
    await merge(A, [B], {}, '{start,decided_distinct}');
  });

  it.each([
    ['visibility', `is_public = false`],
    ['programme', `parent_event_id = '${A}'`],
    ['country', `country_id = '${CH}'`],
  ])('never merges with a %s conflict', async (code, change) => {
    await db.exec(`update public.events set ${change} where id = '${B}'`);
    await expect(merge(A, [B])).rejects.toThrow(`these events cannot be merged: ${code}`);
  });

  it('refuses stale previews, foreign values and half coordinates', async () => {
    await expect(
      db.query(`select public.admin_merge_events('${A}', ${list([B])}, 'old')`),
    ).rejects.toMatchObject({ code: 'PT409' });
    await expect(merge(A, [B], { title: C })).rejects.toThrow('cannot be taken');
    await expect(merge(A, [B], { slug: B })).rejects.toThrow('cannot be taken');
    await expect(merge(A, [C], { coordinates: C })).rejects.toThrow('complete coordinates');
  });

  it('is for admins only', async () => {
    await as(MODERATOR);
    await expect(preview(A, [B])).rejects.toMatchObject({ code: '42501' });
    expect(
      await value(`select bool_or(has_function_privilege('anon', oid, 'execute')) from pg_proc
        where proname in ('admin_event_merge_preview', 'admin_merge_events', 'admin_undo_event_merges')`),
    ).toBe(false);
  });
});
