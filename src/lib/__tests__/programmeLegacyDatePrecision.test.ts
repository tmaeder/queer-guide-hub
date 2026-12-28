import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const migration = readFileSync(
  'supabase/migrations/99991798467900_programme_legacy_date_precision.sql',
  'utf8',
);
const old = readFileSync(
  'supabase/migrations/99991796556793_event_programme_date_precision.sql',
  'utf8',
).split('\n\nupdate public.events')[0];
const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
type Child = { id: string; date_precision: 'day' | 'datetime' };
let db: PGlite;

const event = (
  n: number,
  start: string,
  end: string | null,
  precision: string | null,
  extra: { parent?: string | null; status?: string; duplicate?: string; gated?: boolean } = {},
) =>
  db.query(
    `insert into events(id,title,slug,start_date,end_date,field_provenance,parent_event_id,status,duplicate_of_id,gated)
      values ($1,$2,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [
      id(n),
      `event-${n}`,
      start,
      end,
      precision ? JSON.stringify({ start_date: { precision } }) : null,
      extra.parent === undefined ? id(1) : extra.parent,
      extra.status ?? 'active',
      extra.duplicate ?? null,
      extra.gated ?? false,
    ],
  );

const programme = async (n: number) =>
  (
    await db.query<{ programme: { children: Child[] } }>(
      'select public.event_programme($1) as programme',
      [id(n)],
    )
  ).rows[0].programme.children;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    set timezone='America/Los_Angeles';
    create role anon;
    create table events(
      id uuid primary key, slug text, title text, start_date timestamptz, end_date timestamptz,
      city text, country text, pride_subtypes text[], event_type text, venue_name text, venue_id uuid,
      address text, ticket_url text, is_free boolean, price_min numeric, price_max numeric,
      currency text, status text, images text[], programme_role text, programme_official boolean,
      field_provenance jsonb, parent_event_id uuid, duplicate_of_id uuid, gated boolean default false
    );
    alter table events enable row level security;
    grant select on events to anon;
    create policy read_not_gated on events for select to anon using (not gated);
  `);
  await db.exec(old);
  await db.exec(
    'revoke all on function public.event_programme(uuid) from public; grant execute on function public.event_programme(uuid) to anon;',
  );
  await event(1, '2027-06-26T00:00:00Z', null, null, { parent: null });
  await event(2, '2027-06-26T00:00:00Z', null, null);
  await event(3, '2027-06-26T00:00:00Z', null, 'minute');
  await event(4, '2027-06-26T00:00:00Z', null, 'datetime');
  await event(5, '2027-06-26T00:00:00Z', '2027-06-27T00:00:00Z', null);
  await event(6, '2027-06-26T00:00:00Z', '2027-06-26T23:59:59Z', null);
  await event(7, '2027-06-26T00:00:00Z', '2027-06-26T02:00:00Z', null);
  await event(8, '2027-06-26T14:00:00Z', null, 'day');
  await event(9, '2027-06-26T22:00:00Z', null, null);
  await event(10, '2027-06-26T00:00:00Z', null, null, { gated: true });
  await event(11, '2027-06-26T00:00:00Z', null, null, { status: 'archived' });
  await event(12, '2027-06-26T00:00:00Z', null, null, { duplicate: id(2) });
  await db.exec(migration);
}, 30_000);

afterAll(() => db.close());

describe('programme RPC source precision', () => {
  it('distinguishes Basel-style legacy dates from explicit UTC-midnight and timed children', async () => {
    const children = await programme(1);
    const byId = new Map(children.map((c) => [c.id, c.date_precision]));
    expect([2, 5, 6, 8].map((n) => byId.get(id(n)))).toEqual(['day', 'day', 'day', 'day']);
    expect([3, 4, 7, 9].map((n) => byId.get(id(n)))).toEqual([
      'datetime',
      'datetime',
      'datetime',
      'datetime',
    ]);
    expect(await programme(2)).toEqual(children);
    expect(byId.has(id(11))).toBe(false);
    expect(byId.has(id(12))).toBe(false);
    expect(
      (
        await db.query<{ field_provenance: unknown }>(
          'select field_provenance from events where id=$1',
          [id(2)],
        )
      ).rows[0].field_provenance,
    ).toBeNull();
  });

  it('retains invoker permissions and gated-record visibility', async () => {
    const check = await db.query<{ prosecdef: boolean }>(
      "select prosecdef from pg_proc where oid='public.event_programme(uuid)'::regprocedure",
    );
    expect(check.rows[0].prosecdef).toBe(false);
    await db.exec('set role anon');
    try {
      expect((await programme(1)).map((c) => c.id)).not.toContain(id(10));
      expect(await programme(10)).toEqual([]);
    } finally {
      await db.exec('reset role');
    }
  });
});
