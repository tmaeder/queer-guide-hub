import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
const migration = readFileSync(
  'supabase/migrations/99991798536542_venue_reverse_postal_point_guard.sql',
  'utf8',
);
const worker = readFileSync('supabase/functions/backfill-venue-cities/index.ts', 'utf8');
const legacy = readFileSync('scripts/data-quality/backfill-venue-postal.mjs', 'utf8');
const id = (n: number) => `ff000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
it('actual native snapshot RPCs fail closed for centroid, audited snap, private/unknown evidence, stale results, and preserve exact eligible queue outcomes', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create schema api_private;create role anon;create role authenticated;create role service_role;
 create table countries(id uuid primary key,code text,duplicate_of_id uuid);
 create table cities(id uuid primary key,name text,country_id uuid,latitude numeric,longitude numeric,duplicate_of_id uuid,shell_status text default 'real',field_provenance jsonb);
 create table venues(id uuid primary key,name text,city text,address text,city_id uuid,country_id uuid,latitude numeric,longitude numeric,duplicate_of_id uuid,organization_id uuid,postal_code text,state text,safety_gated bool default false,gated_location_private bool default false,category text default 'bar',closed_at timestamptz,review_status text default 'approved',seo_indexable bool default true,sensitivity_flags jsonb,booking_url text,website text);
 create table geo_address_queue(entity_type text,entity_id uuid,latitude numeric,longitude numeric,attempts int default 0,next_attempt_at timestamptz default now(),last_error text,primary key(entity_type,entity_id));
 create table venue_coord_fixes(venue_id uuid references venues(id),mode text,new_lat numeric,new_lng numeric,source text,old_lat numeric,old_lng numeric);
 create function public.is_private_host_listing(text,text) returns boolean language sql immutable as $$select coalesce($1 like 'https://airbnb.com/rooms/%',false) or coalesce($2 like 'https://airbnb.com/rooms/%',false)$$;
 create function public.venue_is_safety_gated(uuid,uuid,text,jsonb) returns boolean language sql stable as $$select coalesce($4 @> '{"keep_cruising_gate":true}',false)$$;
 insert into countries(id,code) values('${id(100)}','MX');insert into cities(id,name,country_id,latitude,longitude) values('${id(101)}','Playa del Carmen','${id(100)}',20.629,-87.073);`);
    for (let n = 1; n <= 20; n++)
      await db.exec(
        `insert into venues(id,name,city,address,city_id,country_id,latitude,longitude) values('${id(n)}','Example venue','Playa del Carmen','Example Street 18','${id(101)}','${id(100)}',20.63,-87.07);insert into geo_address_queue values('venue','${id(n)}',20.63,-87.07,0,now(),null)`,
      );
    await db.exec(`update venues set latitude=20.629,longitude=-87.073 where id='${id(2)}';update geo_address_queue set latitude=20.629,longitude=-87.073 where entity_id='${id(2)}';
 insert into venue_coord_fixes(venue_id,mode,new_lat,new_lng) values('${id(3)}','snap_to_city',20.63,-87.07);update venues set gated_location_private=true where id='${id(4)}';update venues set safety_gated=true where id='${id(5)}';update venues set category='cruising' where id='${id(6)}';update venues set sensitivity_flags='{"keep_cruising_gate":true}' where id='${id(7)}';update venues set address='Playa del Carmen' where id='${id(8)}';
 update venues set latitude=20.631 where id='${id(9)}';update venues set postal_code='existing' where id='${id(10)}';update venues set country_id=null where id='${id(13)}';update venues set booking_url='https://airbnb.com/rooms/1234' where id='${id(14)}';insert into venue_coord_fixes(venue_id,mode,source,old_lat,old_lng) values('${id(15)}','null_unknown','centroid_repair',20.63,-87.07);update venues set review_status='pending' where id='${id(16)}';update venues set review_status='rejected' where id='${id(17)}';update venues set review_status='draft' where id='${id(18)}';update venues set seo_indexable=false where id='${id(19)}';update venues set seo_indexable=null where id='${id(20)}';`);
    await db.exec(migration);
    await db.exec(migration);
    type Context = {
      action: string;
      snapshot: string | null;
      latitude?: number;
      longitude?: number;
      reason?: string;
    };
    const context = async (n: number) =>
      (
        await db.query<{ v: Context }>('select public.get_venue_reverse_postal_context($1) v', [
          id(n),
        ])
      ).rows[0].v;
    const commit = async (
      n: number,
      c: Context,
      provider = true,
      postal: string | null = '77710',
      state: string | null = 'Quintana Roo',
      country: string | null = 'MX',
    ) =>
      (
        await db.query<{ v: { action: string; filled: number; extras: number } }>(
          'select public.commit_venue_reverse_postal_context($1,$2,$3,$4,$5,$6) v',
          [id(n), c.snapshot, provider, postal, state, country],
        )
      ).rows[0].v;
    const perms = (
      await db.query(
        `select has_function_privilege('anon','public.get_venue_reverse_postal_context(uuid)','execute') a,has_function_privilege('authenticated','public.commit_venue_reverse_postal_context(uuid,text,boolean,text,text,text)','execute') b,has_function_privilege('service_role','public.get_venue_reverse_postal_context(uuid)','execute') c`,
      )
    ).rows[0];
    expect(perms).toEqual({ a: false, b: false, c: true });
    await db.exec('set role service_role');
    const ok = await context(1);
    await db.exec('reset role');
    expect((await context(14)).action).toBe('hold');
    expect(await context(14)).not.toHaveProperty('latitude');
    for (let n = 16; n <= 20; n++) {
      const hidden = await context(n);
      expect(hidden.action).toBe('hold');
      expect(hidden).not.toHaveProperty('latitude');
    }
    expect(await context(15)).toMatchObject({
      action: 'hold',
      reason: 'city_centroid_not_postal_evidence',
    });
    expect(ok).toMatchObject({ action: 'geocode', latitude: 20.63, longitude: -87.07 });
    for (let n = 2; n <= 8; n++) {
      const c = await context(n);
      expect(c.action).toBe('hold');
      expect(c).not.toHaveProperty('latitude');
      if (n === 2 || n === 3) expect(c.reason).toBe('city_centroid_not_postal_evidence');
      expect((await commit(n, c, false, null, null, null)).action).toBe('hold');
    }
    expect(await context(9)).toMatchObject({ action: 'refresh', latitude: 20.631 });
    expect((await commit(9, await context(9), false, null, null, null)).action).toBe('refresh');
    expect((await context(9)).action).toBe('geocode');
    expect((await context(10)).action).toBe('drop');
    expect((await commit(10, await context(10), false, null, null, null)).action).toBe('drop');
    const stale = await context(11);
    await db.exec(`update venues set gated_location_private=true where id='${id(11)}'`);
    expect((await commit(11, stale)).action).toBe('changed');
    const changed = await context(12);
    await db.exec(
      `insert into venue_coord_fixes(venue_id,mode,new_lat,new_lng) values('${id(12)}','snap_to_city',20.63,-87.07)`,
    );
    expect((await commit(12, changed)).action).toBe('changed');
    expect(await commit(1, ok)).toEqual({ action: 'done', filled: 1, extras: 1 });
    const c13 = await context(13);
    expect(await commit(13, c13, true, null, null, 'MX')).toEqual({
      action: 'parked',
      filled: 0,
      extras: 1,
    });
    expect(
      (await db.query(`select postal_code,state,country_id from venues where id='${id(1)}'`))
        .rows[0],
    ).toEqual({ postal_code: '77710', state: 'Quintana Roo', country_id: id(100) });
    expect(
      (
        await db.query(
          `select count(*)::int n from venues where postal_code is not null and id not in ('${id(1)}','${id(10)}')`,
        )
      ).rows[0],
    ).toEqual({ n: 0 });
    expect(
      (await db.query(`select country_id,postal_code from venues where id='${id(13)}'`)).rows[0],
    ).toEqual({ country_id: id(100), postal_code: null });
    expect(
      (
        await db.query(
          `select attempts,last_error from geo_address_queue where entity_id='${id(13)}'`,
        )
      ).rows[0],
    ).toEqual({ attempts: 4, last_error: 'no_postal_for_coordinates' });
    expect(
      (
        await db.query(
          `select count(*)::int n from geo_address_queue where entity_id in ('${id(1)}','${id(10)}')`,
        )
      ).rows[0],
    ).toEqual({ n: 0 });
    const valid = await context(9);
    expect((await commit(9, valid, true, '77710', null, 'US')).action).toBe('hold');
    expect((await db.query(`select postal_code from venues where id='${id(9)}'`)).rows[0]).toEqual({
      postal_code: null,
    });
  } finally {
    await db.close();
  }
}, 30000);
it('integrates the guarded worker before all legacy venue paths and retires the standalone bypass', () => {
  const branch = worker.indexOf("if (job.entity_type === 'venue') {");
  const ordinary = worker.indexOf('const readCurrent = async () => {', branch);
  expect(branch).toBeGreaterThan(0);
  expect(ordinary).toBeGreaterThan(branch);
  const block = worker.slice(branch, ordinary);
  expect(block).toContain("supabase.rpc('get_venue_reverse_postal_context'");
  expect(block).toContain("supabase.rpc('commit_venue_reverse_postal_context'");
  expect(block).toContain('continue');
  expect(legacy).not.toMatch(/\bfetch\(|photonReverse|execFileSync|\bupdate public\./i);
  expect(legacy).toContain('No requests or writes were made');
});

