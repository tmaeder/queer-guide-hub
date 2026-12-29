import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';

const migration = readFileSync(
  resolve(process.cwd(), 'supabase/migrations/99991798512625_marketplace_enrichment_worklist.sql'),
  'utf8',
);
const caller = readFileSync(
  resolve(process.cwd(), 'supabase/functions/marketplace-enrich/index.ts'),
  'utf8',
);
const cutoff = '2026-12-21T00:00:00Z';
const signature = 'public.marketplace_due_for_enrichment(timestamptz,integer)';

it('selects the same exact gaps, bounds both date ranges, and restricts the RPC', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      create table public.marketplace_listings (
        id uuid primary key, external_url text, affiliate_url text,
        description text, images text[], status text, duplicate_of_id uuid,
        link_checked_at timestamptz
      );
      alter table public.marketplace_listings enable row level security;
      grant select on public.marketplace_listings to service_role;
      -- Competing active-only index, as on production.
      create index marketplace_link_stale_idx
        on public.marketplace_listings(link_checked_at nulls first, id)
        where status = 'active';
      insert into public.marketplace_listings values
        ('00000000-0000-0000-0000-000000000001','a',null,null,array['img'],'active',null,null),
        ('00000000-0000-0000-0000-000000000002','b',null,'',array['img'],'active',null,null),
        ('00000000-0000-0000-0000-000000000003','c',null,'text',null,'active',null,'2026-12-01'),
        ('00000000-0000-0000-0000-000000000004','d','affiliate','text','{}','active',null,'2026-12-02'),
        ('00000000-0000-0000-0000-000000000005','e',null,'text',array['img'],'active',null,null),
        ('00000000-0000-0000-0000-000000000006','f',null,null,null,'inactive',null,null),
        ('00000000-0000-0000-0000-000000000007','g',null,null,null,'active','00000000-0000-0000-0000-000000000001',null),
        ('00000000-0000-0000-0000-000000000008',null,'affiliate',null,null,'active',null,null),
        ('00000000-0000-0000-0000-000000000009','i',null,null,null,'active',null,'2026-12-21'),
        ('00000000-0000-0000-0000-000000000010','j',null,null,null,'active',null,'2026-12-22'),
        ('00000000-0000-0000-0000-000000000011','k',null,' ',array['img'],'active',null,null),
        ('00000000-0000-0000-0000-000000000012','',null,null,null,'active',null,'2026-12-03');
      -- A large fresh gap population and a large complete never-checked
      -- population. The old selector would walk the latter even for zero due.
      insert into public.marketplace_listings
      select ('10000000-0000-0000-0000-' || lpad(n::text,12,'0'))::uuid,
        'fresh',null,null,null,'active',null,'2026-12-28'
      from generate_series(1,12000) n;
      insert into public.marketplace_listings
      select ('20000000-0000-0000-0000-' || lpad(n::text,12,'0'))::uuid,
        'complete',null,'text',array['img'],'active',null,null
      from generate_series(1,12000) n;
    `);
    await db.exec(migration);
    await db.exec(migration); // retry-safe DDL
    await db.exec('analyze public.marketplace_listings');
    const permissions = await db.query(
      `select has_function_privilege('anon',$1,'EXECUTE') anon,
         has_function_privilege('authenticated',$1,'EXECUTE') authenticated,
         has_function_privilege('service_role',$1,'EXECUTE') service,
         prosecdef from pg_proc where oid=$1::regprocedure`,
      [signature],
    );
    expect(permissions.rows).toEqual([
      { anon: false, authenticated: false, service: true, prosecdef: false },
    ]);
    await db.exec('set role service_role');
    const rpc = (limit: number | null, before = cutoff) =>
      db.query('select * from public.marketplace_due_for_enrichment($1,$2)', [before, limit]);
    for (const limit of [1, 2, 3, 10, 60]) {
      const old = await db.query(
        `
        select id,external_url,affiliate_url,description,images
          from public.marketplace_listings
          where status = 'active' and duplicate_of_id is null and external_url is not null
            and (description is null or description = '' or images is null or images = '{}'::text[])
            and (link_checked_at is null or link_checked_at < $1)
          order by link_checked_at asc nulls first,id limit $2
      `,
        [cutoff, limit],
      );
      expect((await rpc(limit)).rows).toEqual(old.rows);
    }
    const expectedIds = [1, 2, 3, 4, 12].map(
      (n) => '00000000-0000-0000-0000-' + String(n).padStart(12, '0'),
    );
    const actual = await rpc(10);
    expect(actual.rows.map((row) => (row as { id: string }).id)).toEqual(expectedIds);
    expect((await rpc(null)).rows).toEqual(actual.rows);
    expect((await rpc(-5)).rows).toEqual(actual.rows);
    expect((await rpc(1000, '2027-01-01')).rows).toHaveLength(60);
    await expect(
      db.query('select * from public.marketplace_due_for_enrichment(null,10)'),
    ).rejects.toThrow('p_stale_before is required');
    await db.exec('reset role');

    // Freshen the five due fixture rows. Both index ranges are now empty;
    // dozens of thousands of unrelated rows must not become new work.
    await db.query(
      'update public.marketplace_listings set link_checked_at = $1 where id = any($2::uuid[])',
      ['2026-12-28', expectedIds],
    );
    await db.exec('analyze public.marketplace_listings');
    expect((await rpc(10)).rows).toEqual([]);

    // Run native plans for the exact two SQL statements inside the RPC,
    // not a separate approximation. No force-enable or disabled scan types.
    const ranges = [...migration.matchAll(/return query\s+([\s\S]*?)limit v_left;/g)];
    expect(ranges).toHaveLength(2);
    for (const [i, range] of ranges.entries()) {
      const select = range[1].replace('p_stale_before', `'${cutoff}'::timestamptz`);
      const result = await db.query(`explain (analyze, buffers, format json) ${select}limit 10`);
      const plan = JSON.stringify(result.rows);
      expect(plan).toContain('marketplace_listings_enrich_due_idx');
      expect(plan).toContain('Index Cond');
      expect(plan).toMatch(i === 0 ? /link_checked_at IS NULL/ : /link_checked_at </);
      expect(plan).not.toContain('Seq Scan');
      expect(plan).not.toContain('Sort');
    }
    expect(caller).toContain("rpc('marketplace_due_for_enrichment', {");
    expect(caller).toContain('p_stale_before: staleThreshold');
    expect(caller).toContain('p_limit: batchSize');
    expect(caller).toContain('requireInternalOrAdmin(req, supabase)');
  } finally {
    await db.close();
  }
}, 30000);
