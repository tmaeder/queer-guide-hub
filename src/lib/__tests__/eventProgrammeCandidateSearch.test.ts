import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const migration = readFileSync(
  'supabase/migrations/99991798473900_event_programme_candidate_search.sql',
  'utf8',
);
const old = readFileSync('supabase/migrations/20260826135943_event_programme.sql', 'utf8');
const baseline = old.slice(
  old.indexOf('CREATE FUNCTION public.event_programme_candidates'),
  old.indexOf('COMMENT ON FUNCTION public.event_programme_candidates'),
);
const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const CITY = id(1000);
let db: PGlite;

const row = (
  n: number,
  title: string,
  start = '2026-12-31T16:00:00Z',
  opts: {
    city?: string;
    end?: string;
    parent?: string;
    duplicate?: string;
    status?: string;
    gated?: boolean;
    published?: boolean;
  } = {},
) =>
  db.query(
    `insert into events(id,slug,title,start_date,end_date,city_id,city,parent_event_id,
      duplicate_of_id,status,gated,published)
      values ($1,$2,$3,$4,$5,$6,'Brussels',$7,$8,$9,$10,$11)`,
    [
      id(n),
      `event-${n}`,
      title,
      start,
      opts.end ?? null,
      opts.city ?? CITY,
      opts.parent ?? null,
      opts.duplicate ?? null,
      opts.status ?? 'active',
      opts.gated ?? false,
      opts.published ?? true,
    ],
  );

const search = async (parent: number, q: string, limit = 40) =>
  (
    await db.query<{ id: string }>(
      'select id from public.event_programme_candidates_search($1,$2,$3)',
      [id(parent), q, limit],
    )
  ).rows.map((r) => r.id);

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create table events(
      id uuid primary key, slug text, title text, start_date timestamptz, end_date timestamptz,
      city_id uuid, city text, parent_event_id uuid, duplicate_of_id uuid, status text,
      event_type text, venue_name text, data_source text, gated boolean, published boolean
    );
    alter table events enable row level security;
    grant select on events to authenticated, anon;
    create policy visible on events for select to authenticated, anon using (not gated and published);
  `);
  await db.exec(baseline);
  await row(1, 'FCKNYE Festival', '2026-12-30T16:00:00Z', { end: '2027-01-02T04:00:00Z' });
  // More than the original max 40 AND the original maximum 200, matching the
  // Brussels failure without relying on live records in a regression fixture.
  await db.exec(`
    insert into events(id,slug,title,start_date,city_id,city,status,gated,published)
    select ('00000000-0000-0000-0000-'||lpad((n+100)::text,12,'0'))::uuid,
      'earlier-'||n,'Earlier event '||n,'2026-12-23T00:00:00Z','${CITY}','Brussels','active',false,true
    from generate_series(1,220) n;
  `);
  await row(2, 'FCKNYE Festival – New Year’s Eve');
  await row(3, 'FCKNYE Festival – New Year’s Day', '2027-01-01T15:30:00Z');
  await row(4, 'FCKNYE different city', undefined, { city: id(999) });
  await row(5, 'FCKNYE outside window', '2027-02-01T00:00:00Z');
  await row(6, 'FCKNYE attached', undefined, { parent: id(1) });
  await row(7, 'FCKNYE duplicate', undefined, { duplicate: id(2) });
  await row(8, 'FCKNYE archived', undefined, { status: 'archived' });
  await row(9, 'FCKNYE already umbrella');
  await row(10, 'Child of other umbrella', undefined, { parent: id(9) });
  await row(11, 'FCKNYE gated', undefined, { gated: true });
  await row(12, 'FCKNYE unpublished', undefined, { published: false });
  await row(13, '100% FCKNYE _ exact');
  await db.exec(migration);
}, 30_000);
afterAll(() => db.close());

describe('programme title search', () => {
  it('finds both eligible late matches and literal wildcard characters, retaining all original gates', async () => {
    await db.exec('set role authenticated');
    try {
      const baselineRows = await db.query<{ id: string }>(
        'select id from public.event_programme_candidates($1,200)',
        [id(1)],
      );
      expect(baselineRows.rows.map((r) => r.id)).not.toContain(id(2));
      expect(await search(1, '  fcknye festival  ')).toEqual([id(2), id(3)]);
      expect(await search(1, 'fcknye')).toEqual([id(13), id(2), id(3)]);
      expect(await search(1, '100%')).toEqual([id(13)]);
      expect(await search(1, '_')).toEqual([id(13)]);
      expect(await search(1, 'x'.repeat(121))).toEqual([]);
      expect((await search(1, '')).length).toBe(40);
      expect(await search(6, 'FCKNYE')).toEqual([]); // a programme child cannot adopt
      expect(await search(9999, 'FCKNYE')).toEqual([]); // nonexistent parent
    } finally {
      await db.exec('reset role');
    }
    expect(
      (
        await db.query<{ n: number }>(
          'select count(*)::integer as n from events where parent_event_id is not null',
        )
      ).rows[0].n,
    ).toBe(2);
  });

  it('is invoker-only and grants the new admin search to the existing intended roles', async () => {
    const r = await db.query<{ invoker: boolean; auth: boolean; service: boolean; anon: boolean }>(
      `select not prosecdef as invoker,
        has_function_privilege('authenticated',oid,'EXECUTE') as auth,
        has_function_privilege('service_role',oid,'EXECUTE') as service,
        has_function_privilege('anon',oid,'EXECUTE') as anon
       from pg_proc where oid='public.event_programme_candidates_search(uuid,text,integer)'::regprocedure`,
    );
    expect(r.rows[0]).toEqual({ invoker: true, auth: true, service: true, anon: false });
  });
});
