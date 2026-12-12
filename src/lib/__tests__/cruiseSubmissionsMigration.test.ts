import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const MIGRATION = 'supabase/migrations/99991797104381_cruise_submissions.sql';
const raw = readFileSync(MIGRATION, 'utf8');
// Comments quote the rules being asserted, so assertions run on code only.
const sql = raw.replace(/--[^\n]*/g, '');

describe('cruise candidate search in PostgreSQL', () => {
  let db: PGlite;
  const submission = '00000000-0000-0000-0000-000000000001';
  const port = '00000000-0000-0000-0000-000000000002';

  beforeAll(async () => {
    db = await PGlite.create();
    await db.exec(`
      create type public.app_role as enum ('admin', 'moderator');
      create function public.has_any_role_jwt(public.app_role[]) returns boolean
        language sql as $$ select current_setting('test.admin', true) is distinct from 'false' $$;
      create table public.community_submissions(id uuid, content_type text, data jsonb);
      create table public.events(id uuid, title text, slug text, start_date timestamptz,
        end_date timestamptz, event_type text, city text, venue_name text, city_id uuid,
        duplicate_of_id uuid);
      create table public.cruise_sailings(event_id uuid, ship_name text);
    `);
    const start = raw.indexOf('create or replace function public.cruise_submission_candidates(');
    const end = raw.indexOf('$fn$;', start) + '$fn$;'.length;
    await db.exec(raw.slice(start, end));
    await db.query(`insert into public.community_submissions values ($1, 'cruise', $2)`, [
      submission,
      JSON.stringify({
        title: 'Queer cruise',
        start_date: '2027-05-20',
        end_date: '2027-05-27',
        cruise: { ports: [{ city_id: port }], sailing: { ship_name: 'Different ship' } },
      }),
    ]);
    await db.query(
      `insert into public.events(id,title,start_date,event_type,city_id) values
      (gen_random_uuid(), 'Adriatic holiday', '2027-05-20', 'trip', $1),
      (gen_random_uuid(), 'Unrelated holiday', '2027-05-20', 'trip', null),
      (gen_random_uuid(), 'Old holiday', '2026-05-20', 'trip', $1)`,
      [port],
    );
  }, 30000);

  afterAll(async () => {
    await db?.close();
  });

  it('finds a sailing by its port without requiring a title, type or ship match', async () => {
    const { rows } = await db.query(
      `select title,reasons from public.cruise_submission_candidates($1)`,
      [submission],
    );
    expect(rows).toEqual([{ title: 'Adriatic holiday', reasons: ['port_city'] }]);
  });

  it('denies candidate access without a staff role', async () => {
    await db.exec(`set test.admin = 'false'`);
    await expect(
      db.query(`select * from public.cruise_submission_candidates($1)`, [submission]),
    ).rejects.toThrow('admin or moderator role required');
  });
});

const fn = (name: string) => {
  const start = sql.indexOf(`create or replace function public.${name}(`);
  expect(start, `${name} defined`).toBeGreaterThanOrEqual(0);
  const end = sql.indexOf('$fn$;', start);
  return sql.slice(start, end);
};

describe('cruise submissions migration', () => {
  it('accept_cruise_submission is admin-gated and never reachable by anon', () => {
    const body = fn('accept_cruise_submission');
    expect(body).toMatch(/if not public\.has_role_jwt\('admin'\) then\s+raise exception/);
    expect(sql).toMatch(
      /revoke all on function public\.accept_cruise_submission\(uuid, uuid, jsonb\) from public, anon;/,
    );
  });

  it('candidate search and port preview are gated to admin or moderator', () => {
    expect(fn('cruise_submission_candidates')).toMatch(
      /has_any_role_jwt\(array\['admin', 'moderator'\]::public\.app_role\[\]\)/,
    );
    expect(fn('cruise_submission_port_cities')).toMatch(
      /has_any_role_jwt\(array\['admin', 'moderator'\]::public\.app_role\[\]\)/,
    );
    for (const f of ['cruise_submission_candidates(uuid)', 'cruise_submission_port_cities(uuid[])'])
      expect(sql).toContain(`revoke all on function public.${f} from public, anon;`);
  });

  it('refuses a port call without a city instead of publishing a hole in the route', () => {
    expect(fn('accept_cruise_submission')).toMatch(
      /not coalesce\(\(p->>'is_sea_day'\)::boolean, false\)\s+and nullif\(p->>'city_id', ''\) is null/,
    );
  });

  it('saves the itinerary through admin_save_cruise, the same path as the CMS', () => {
    expect(fn('accept_cruise_submission')).toContain(
      'perform public.admin_save_cruise(v_event, v_sailing, v_port_rows);',
    );
  });

  it('marks the submission approved in the same statement that records its event', () => {
    const body = fn('accept_cruise_submission');
    const upd = body.slice(body.indexOf('update public.community_submissions set'));
    const stmt = upd.slice(0, upd.indexOf(';'));
    expect(stmt).toContain("status            = 'approved'");
    expect(stmt).toContain('promoted_to_id    = v_event');
  });

  it('completing an existing event only fills empty fields, except the type', () => {
    const body = fn('accept_cruise_submission');
    const upd = body.slice(body.indexOf('update public.events e set'));
    const stmt = upd.slice(0, upd.indexOf('returning'));
    expect(stmt).toContain("event_type  = 'cruise'");
    expect(stmt).toMatch(/ticket_url\s+= coalesce\(nullif\(e\.ticket_url, ''\)/);
    expect(stmt).toMatch(/description = coalesce\(nullif\(e\.description, ''\)/);
    expect(stmt).not.toMatch(/\btitle\s*=/);
  });

  it('a plain approve of a cruise submission is refused when nothing was created', () => {
    const body = fn('tg_cruise_submission_requires_event');
    expect(body).toMatch(/new\.content_type = 'cruise'/);
    expect(body).toMatch(/new\.promoted_to_id is null then\s+raise exception/);
    expect(sql).toMatch(
      /create trigger cruise_submission_requires_event\s+before update of status on public\.community_submissions/,
    );
  });

  it('the community stager never picks up cruise submissions', () => {
    const stager = readFileSync('supabase/functions/source-community-submissions/index.ts', 'utf8');
    const map = stager.slice(
      stager.indexOf('const TARGET_TABLE'),
      stager.indexOf('}', stager.indexOf('const TARGET_TABLE')),
    );
    expect(map).not.toMatch(/\bcruise\b/);
  });
});
