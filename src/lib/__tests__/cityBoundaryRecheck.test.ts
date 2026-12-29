import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

const migration = readFileSync(
  resolve('supabase/migrations/99991798525704_recheck_corrected_city_boundary.sql'),
  'utf8',
);
const id = (n: number) => `98710000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const old = 'a'.repeat(32);

// Execute the actual migration with deterministic PostgreSQL box/point
// geometry, preserving the native lookup contract and transactional SQL.
it('retire only a version-bound corrected public city finding, never current or ambiguous findings', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create schema api_private; create schema extensions; create schema auth;
      create role anon; create role authenticated; create role service_role;
      create type public.app_role as enum('admin','moderator');
      create function auth.uid() returns uuid language sql stable as
        $$select nullif(current_setting('test.uid',true),'')::uuid$$;
      create function public.has_role_jwt(public.app_role) returns boolean language sql stable as
        $$select $1::text=current_setting('test.admin_role',true)$$;
      create domain extensions.geometry as point;
      create function extensions.st_makepoint(float8,float8) returns extensions.geometry language sql immutable as $$select point($1,$2)::extensions.geometry$$;
      create function extensions.st_setsrid(extensions.geometry,int) returns extensions.geometry language sql immutable as $$select $1$$;
      create function extensions.st_intersects(box,extensions.geometry) returns boolean language sql immutable as $$select $1 @> $2::point$$;
      create table countries(id uuid primary key,code text);
      create table cities(id uuid primary key,country_id uuid,region_code text,latitude numeric,longitude numeric,
        updated_at timestamptz,duplicate_of_id uuid,shell_status text default 'real',field_provenance jsonb default '{}',seo_indexable bool default false);
      create table review_queue(id uuid primary key,entity_type text,entity_id uuid,review_type text,status text default 'pending',
        details jsonb,created_at timestamptz default '2026-12-20',resolved_at timestamptz,resolved_by uuid);
      create table geo_boundaries(id bigint primary key,boundary_kind text,iso_3166_2 text,geom box,
        source text,source_version text,source_sha256 text);
      create table geo_boundary_region_map(polygon_code text,region_code text);
      create table geo_subdivisions(code text primary key,root_code text);
      create function public.geo_subdivision_root(text) returns text language sql stable as
        $$select root_code from public.geo_subdivisions where code=$1$$;
      create function public.city_region_polygon_lookup(text,extensions.geometry,
        out boundary_id bigint,out polygon_code text,out polygon_country text,out region_code text)
      returns record language sql stable as $$select g.id,g.iso_3166_2,split_part(g.iso_3166_2,'-',1),
        coalesce(m.region_code,g.iso_3166_2)
        from public.geo_boundaries g left join public.geo_boundary_region_map m on g.iso_3166_2=m.polygon_code
        where boundary_kind='admin1' and extensions.st_intersects(g.geom,$2)
        order by g.id limit 1$$;
      grant usage on schema api_private to authenticated,anon,service_role;
    `);
    await db.exec(migration);
    await db.exec(migration);
    await db.exec(`
      insert into countries values ('${id(100)}','MX');
      insert into geo_boundaries values
        (1,'admin1','MX-TAB',box(point(-96,16),point(-91,20)),'natural_earth','v5','hash-a'),
        (2,'admin1','MX-ZAC',box(point(-104,22),point(-101,25)),'natural_earth','v5','hash-b'),
        (3,'admin1','MX-TAB',box(point(-95,16),point(-94,17)),'natural_earth','v5','hash-c'),
        (4,'admin1','US-TX',box(point(-100,28),point(-97,31)),'natural_earth','v5','hash-d');
      insert into geo_subdivisions values ('MX-TAB','MX-TAB'),('MX-TAB-01','MX-TAB');
    `);
    // 1 matching; 2 still wrong; 3 overlapping; 4 no hit; 5 restricted;
    // 6 grouped; 7 reference-only; 8 old fingerprint still matches;
    // 9 country disagreement; 10 wrong region; 11 untouched after finding.
    for (let n = 1; n <= 11; n++) {
      const coord: [number, number] =
        n === 2
          ? [23.6345, -102.5527]
          : n === 3
            ? [16.5, -94.5]
            : n === 4
              ? [45, 0]
              : n === 9
                ? [29, -98]
                : [18.11902, -92.85016];
      await db.query(
        `insert into cities(id,country_id,region_code,latitude,longitude,updated_at,field_provenance)
        values($1,$2,$3,$4,$5,$6,$7)`,
        [
          id(n),
          id(100),
          n === 10 ? 'MX-ZAC' : 'MX-TAB',
          ...coord,
          n === 11 ? '2026-12-19' : '2026-12-29',
          JSON.stringify(n === 7 ? { city_place_audit: { status: 'reference_only' } } : {}),
        ],
      );
      await db.query(
        `insert into review_queue(id,entity_type,entity_id,review_type,details)
          values($1,'city',$2,'city_link_conflict',$3)`,
        [
          id(n + 200),
          id(n),
          JSON.stringify({
            reason: 'city region boundary',
            restricted: n === 5,
            city_id: id(n),
            linked_region: n === 10 ? 'MX-ZAC' : 'MX-TAB',
            evidence: old,
            source_receipt: 'keep original',
            ...(n === 6 ? { member_ids: [id(5)], member_count: 1 } : {}),
          }),
        ],
      );
    }
    await db.exec(
      `update review_queue q set details=details||jsonb_build_object('evidence',md5(concat_ws('|',c.id,'MX',c.region_code,c.latitude,c.longitude,'MX-TAB','MX'))) from cities c where q.entity_id=c.id and c.id='${id(8)}'`,
    );
    const preview = async (n: number) =>
      (
        await db.query<{ v: { token: string } | null }>(
          'select public.preview_city_boundary_recheck($1) v',
          [id(n + 200)],
        )
      ).rows[0].v;
    const apply = async (n: number, token: string, evidence = old) =>
      (
        await db.query<{ v: { ok: boolean; error?: string } }>(
          'select public.recheck_corrected_city_boundary($1,$2,$3) v',
          [id(n + 200), evidence, token],
        )
      ).rows[0].v;
    await db.exec(
      `set role authenticated; set test.uid='${id(999)}'; set test.admin_role='moderator';`,
    );
    await expect(preview(1)).rejects.toThrow('Admin account required');
    await expect(apply(1, old)).rejects.toThrow('Admin account required');
    await db.exec(`set test.admin_role='admin'; set test.uid='';`);
    await expect(preview(1)).rejects.toThrow('Admin account required');
    await db.exec(`set test.uid='${id(999)}';`);
    const first = await preview(1);
    expect(first).toEqual({ token: expect.stringMatching(/^[0-9a-f]{32}$/) });
    for (let n = 2; n <= 11; n++) {
      expect(await preview(n)).toBeNull();
      expect(await apply(n, first!.token)).toMatchObject({ ok: false });
    }
    expect(await apply(1, first!.token, 'b'.repeat(32))).toMatchObject({ ok: false });
    // A new city version and a new boundary version each invalidate the
    // previous preview even when the new point remains in the same region.
    await db.exec(
      `reset role; update cities set latitude=18.11903,updated_at='2026-12-29 07:00Z' where id='${id(1)}'; set role authenticated;`,
    );
    expect(await apply(1, first!.token)).toMatchObject({ ok: false });
    const second = await preview(1);
    expect(second?.token).not.toBe(first?.token);
    await db.exec(
      `reset role; update geo_boundaries set source_version='v6' where id=1; set role authenticated;`,
    );
    expect(await apply(1, second!.token)).toMatchObject({ ok: false });
    const third = await preview(1);
    expect((await apply(1, third!.token)).ok).toBe(true);
    expect(await preview(1)).toBeNull();
    expect(await apply(1, third!.token)).toMatchObject({ ok: false });
    await db.exec('reset role');
    const resolved = (
      await db.query<{
        id: string;
        status: string;
        resolved_by: string;
        details: Record<string, unknown>;
      }>('select id,status,resolved_by,details from review_queue order by id')
    ).rows;
    expect(resolved.filter((r) => r.status === 'resolved')).toHaveLength(1);
    expect(resolved[0]).toMatchObject({
      id: id(201),
      status: 'resolved',
      resolved_by: id(999),
      details: {
        evidence: old,
        source_receipt: 'keep original',
        auto_closed: 'evidence_changed',
        targeted_recheck: {
          version: 'city_boundary_v1',
          previous_evidence: old,
          source_version: 'v6',
        },
      },
    });
    expect(
      (
        await db.query(
          'select latitude::text,longitude::text,region_code,seo_indexable,duplicate_of_id from cities where id=$1',
          [id(1)],
        )
      ).rows[0],
    ).toEqual({
      latitude: '18.11903',
      longitude: '-92.85016',
      region_code: 'MX-TAB',
      seo_indexable: false,
      duplicate_of_id: null,
    });
    expect(
      (
        await db.query<{ v: boolean }>(
          "select has_function_privilege('anon','public.preview_city_boundary_recheck(uuid)','execute') v",
        )
      ).rows[0].v,
    ).toBe(false);
    expect(
      (
        await db.query<{ v: boolean }>(
          "select has_function_privilege('anon','public.recheck_corrected_city_boundary(uuid,text,text)','execute') v",
        )
      ).rows[0].v,
    ).toBe(false);
    expect(
      (
        await db.query<{ v: boolean }>(
          "select has_function_privilege('authenticated','api_private.city_boundary_recheck_snapshot(uuid)','execute') v",
        )
      ).rows[0].v,
    ).toBe(false);
  } finally {
    await db.close();
  }
}, 30000);
