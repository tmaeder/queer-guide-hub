/** Synthetic-only migration tests; no production data, cron or importer. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const migration = readFileSync(
  join(process.cwd(), 'supabase/migrations/99991798587837_marketplace_untagged_worklist_index.sql'),
  'utf8',
);
const name = 'marketplace_listings_untagged_worklist_idx';
const shape =
  "on public.marketplace_listings (updated_at, id) where status = 'active' and tagged_at is null";
let db: PGlite;

beforeAll(async () => {
  db = await PGlite.create();
}, 60_000);
afterAll(async () => {
  await db?.close();
});
beforeEach(async () => {
  await db.exec(`
    drop table if exists public.marketplace_listings cascade;
    drop table if exists public.other_listings cascade;
    create table public.marketplace_listings (
      id uuid primary key, status text, tagged_at timestamptz, updated_at timestamptz,
      title text);
    create table public.other_listings (like public.marketplace_listings);
    create index marketplace_listings_updated_at_idx on public.marketplace_listings(updated_at desc);
    create index marketplace_listings_tagged_order_idx on public.marketplace_listings(tagged_at,updated_at,id)
      where status='active' and tagged_at is not null;
  `);
});
const install = () => db.exec('begin; ' + migration + ' commit;');
const index = async () =>
  (
    await db.query<{
      oid: number;
      valid: boolean;
      ready: boolean;
      live: boolean;
      predicate: string;
      definition: string;
    }>(`
  select c.oid, x.indisvalid valid, x.indisready ready, x.indislive live,
    pg_get_expr(x.indpred,x.indrelid) as predicate, pg_get_indexdef(c.oid) as definition
  from pg_class c join pg_index x on x.indexrelid=c.oid
  where c.oid=to_regclass('public.${name}')
`)
  ).rows[0];

describe('marketplace untagged worklist index: exact usable shape', () => {
  it('creates the right partial index and is idempotent without rebuilding', async () => {
    await install();
    const first = await index();
    expect(first).toMatchObject({
      valid: true,
      ready: true,
      live: true,
      predicate: "((status = 'active'::text) AND (tagged_at IS NULL))",
    });
    expect(first.definition).toContain(
      'ON public.marketplace_listings USING btree (updated_at, id)',
    );
    await install();
    expect(await index()).toEqual(first);
  });
  it.each([
    [
      'wrong table with otherwise exact shape',
      "on public.other_listings (updated_at,id) where status='active' and tagged_at is null",
    ],
    [
      'missing active predicate',
      'on public.marketplace_listings (updated_at,id) where tagged_at is null',
    ],
    [
      'wrong status',
      "on public.marketplace_listings (updated_at,id) where status='archived' and tagged_at is null",
    ],
    [
      'extra filter',
      "on public.marketplace_listings (updated_at,id) where status='active' and tagged_at is null and title is not null",
    ],
    [
      'wrong null order',
      "on public.marketplace_listings (updated_at nulls first,id) where status='active' and tagged_at is null",
    ],
    [
      'wrong direction',
      "on public.marketplace_listings (updated_at desc,id) where status='active' and tagged_at is null",
    ],
    [
      'wrong key order',
      "on public.marketplace_listings (id,updated_at) where status='active' and tagged_at is null",
    ],
    [
      'extra included column',
      "on public.marketplace_listings (updated_at,id) include(title) where status='active' and tagged_at is null",
    ],
    [
      'wrong access method',
      "on public.marketplace_listings using hash(updated_at) where status='active' and tagged_at is null",
    ],
  ])('fails closed and preserves an existing same-name index: %s', async (_label, ddl) => {
    await db.exec('create index ' + name + ' ' + ddl);
    const before = await index();
    await expect(install()).rejects.toThrow(/missing or wrong shape/);
    await db.exec('rollback');
    expect(await index()).toEqual(before);
  });
  it('rejects a unique same-name index instead of silently accepting it', async () => {
    await db.exec('create unique index ' + name + ' ' + shape);
    const before = await index();
    await expect(install()).rejects.toThrow(/missing or wrong shape/);
    await db.exec('rollback');
    expect(await index()).toEqual(before);
  });
  // Synthetic catalog fault injection only: a failed concurrent build can
  // leave a same-name invalid/unready index. Never mutate real catalogs.
  it.each(['indisvalid', 'indisready', 'indislive'])(
    'rejects exact shape when %s is false',
    async (flag) => {
      await install();
      await db.exec(
        `update pg_catalog.pg_index set ${flag}=false where indexrelid='public.${name}'::regclass`,
      );
      const before = await index();
      try {
        await expect(install()).rejects.toThrow(/missing or wrong shape/);
        await db.exec('rollback');
        expect(await index()).toEqual(before);
      } finally {
        await db.exec(
          `update pg_catalog.pg_index set ${flag}=true where indexrelid='public.${name}'::regclass`,
        );
      }
    },
  );
  it('preserves exact worklist IDs and ordering across installation', async () => {
    await db.exec(`
      insert into public.marketplace_listings(id,status,tagged_at,updated_at,title)
      select lpad(to_hex(i),32,'0')::uuid,
        case when i%4=0 then 'active' else 'archived' end,
        case when i%16=0 then null else now() end,
        '2026-01-01'::timestamptz + (i/2)*interval '1 second', 'Synthetic'
      from generate_series(1,24012) i;
      create table if not exists attributes_fixture(entity_id uuid primary key);
      truncate attributes_fixture;
      insert into attributes_fixture select id from public.marketplace_listings
        where status='active' and tagged_at is null and mod(('x'||right(replace(id::text,'-',''),4))::bit(16)::int,32)=0;
    `);
    const q = (not: boolean) =>
      db.query(`
      select id from public.marketplace_listings l where status='active' and tagged_at is null
      and l.id ${not ? 'not' : ''} in (select entity_id from attributes_fixture)
      order by updated_at asc,id limit 150
    `);
    const first = (await q(true)).rows;
    const second = (await q(false)).rows;
    expect(first).toHaveLength(150);
    expect(second).toHaveLength(150);
    await install();
    expect((await q(true)).rows).toEqual(first);
    expect((await q(false)).rows).toEqual(second);
  });
});
