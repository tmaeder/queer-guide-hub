import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

const migration = readFileSync(
  resolve('supabase/migrations/99991798486000_city_boundary_review_context.sql'),
  'utf8',
);
const id = (n: number) => `ab000000-0000-0000-0000-${String(n).padStart(12, '0')}`;

it('classifies coarse polygon evidence without authorizing a location change, and redacts non-city and restricted cases', async () => {
  const db = new PGlite();
  try {
    // Synthetic geometry fixture: measured edge distance is encoded in a point
    // rather than claiming a precise geographic model in an in-memory database.
    // Gersau's 28m observed coarse edge distance is a true error control: even
    // near-edge results must retain the same pending decision and fingerprint.
    await db.exec(`create schema extensions;create schema api_private;create schema auth;
create domain extensions.geometry as point;create domain extensions.geography as point;
create role anon;create role authenticated;create role service_role;
create type public.app_role as enum ('admin','user');
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
create function public.has_role_jwt(public.app_role) returns boolean language sql stable as $$select current_setting('test.role',true)=$1::text$$;
create table public.countries(id uuid primary key,code text);
create table public.cities(id uuid primary key,name text,region_code text,country_id uuid,latitude numeric,longitude numeric,duplicate_of_id uuid,shell_status text default 'real',field_provenance jsonb);
create table public.review_queue(id uuid primary key,entity_id uuid,entity_type text,review_type text,status text,details jsonb);
create table public.geo_boundaries(id bigint,boundary_kind text,source text,source_version text,geom extensions.geometry);
create table public.synthetic_hits(x float8,id bigint,polygon_country text,region_code text);
create function extensions.st_makepoint(float8,float8) returns extensions.geometry language sql immutable as $$select point($1,$2)::extensions.geometry$$;
create function extensions.st_setsrid(extensions.geometry,int) returns extensions.geometry language sql immutable as $$select $1$$;
create function extensions.st_boundary(extensions.geometry) returns extensions.geometry language sql immutable as $$select $1$$;
create function extensions.st_distance(extensions.geography,extensions.geography) returns float8 language sql immutable as $$select abs(($1::point)[0]-($2::point)[0])*1000$$;
create function extensions.st_intersects(extensions.geometry,extensions.geometry) returns boolean language sql immutable as $$select floor(($1::point)[0]/10)=floor(($2::point)[0]/10)$$;
create function public.city_region_polygon_lookup(text,extensions.geometry) returns table(boundary_id bigint,polygon_country text,region_code text) language sql stable as $$select id,polygon_country,region_code from public.synthetic_hits where x=($2::point)[0] order by id limit 1$$;
`);
    await db.exec(migration);
    await db.exec(migration);
    await db.query(`insert into countries values($1,'CH'),($2,'US')`, [id(100), id(101)]);
    await db.query(
      `insert into cities(id,name,region_code,country_id,latitude,longitude) values($1,'Gersau','CH-SZ',$9,1,10),($2,'Allschwil','CH-BL',$9,1,40),($3,'Interior synthetic','US-PA',$10,1,20),($4,'Overlap synthetic','CH-BE',$9,1,30),($5,'Restricted synthetic','CH-SZ',$9,1,10),($6,'Grouped synthetic','CH-SZ',$9,1,10),($7,'Stale synthetic','CH-SZ',$9,1,10),($8,'Resolved synthetic','CH-SZ',$9,1,10)`,
      [id(1), id(2), id(3), id(4), id(5), id(6), id(7), id(8), id(100), id(101)],
    );
    await db.exec(`insert into geo_boundaries values (1,'admin1','natural_earth','v5.1.2',point(10.028,1)),(2,'admin1','natural_earth','v5.1.2',point(24.6,1)),(3,'admin1','natural_earth','v5.1.2',point(30.02,1)),(4,'admin1','natural_earth','v5.1.2',point(30.03,1)),(5,'admin1','natural_earth','v5.1.2',point(40.707,1));
insert into synthetic_hits values(10,1,'CH','CH-NW'),(20,2,'US','US-NY'),(30,3,'CH','CH-FR'),(30,4,'CH','CH-BE'),(40,5,'CH','CH-BS');`);
    for (let n = 1; n <= 8; n++)
      await db.query(
        `insert into review_queue select $2,c.id,'city','city_link_conflict','pending',jsonb_build_object('reason','city region boundary','restricted',false,'hard_blocker',true,'evidence',md5(concat_ws('|',c.id,k.code,c.region_code,c.latitude,c.longitude,p.region_code,p.polygon_country))) from cities c join countries k on k.id=c.country_id cross join lateral public.city_region_polygon_lookup(k.code,point(c.longitude::float8,c.latitude::float8)::extensions.geometry) p where c.id=$1`,
        [id(n), id(200 + n)],
      );
    await db.exec(`update review_queue set details=jsonb_set(details,'{restricted}','true') where id='${id(205)}';
update review_queue set details=details||'{"member_ids":["private-member"],"member_count":1}'::jsonb where id='${id(206)}';
update review_queue set details=jsonb_set(details,'{evidence}','"old-fingerprint"') where id='${id(207)}';
update review_queue set status='resolved' where id='${id(208)}';
insert into review_queue values('${id(209)}','${id(1)}','venue','city_link_conflict','pending','{"reason":"city region boundary","restricted":false}');`);
    await db.exec(
      `select set_config('test.uid','${id(500)}',false);select set_config('test.role','admin',false);`,
    );
    const before = (await db.query(`select id,status,details from review_queue order by id`)).rows;
    const get = async (n: number) =>
      (
        await db.query<{ value: Record<string, unknown> | null }>(
          `select public.get_city_boundary_review_context($1) value`,
          [id(n)],
        )
      ).rows[0].value;
    expect(await get(201)).toMatchObject({
      assessment: 'near_generalized_boundary',
      edge_distance_m: 100,
      source: 'natural_earth',
      source_version: 'v5.1.2',
      reference_url: 'https://docs.geo.admin.ch/access-data/identify-features.html',
    });
    expect(await get(202)).toMatchObject({
      assessment: 'near_generalized_boundary',
      edge_distance_m: 800,
    });
    expect(await get(203)).toMatchObject({
      assessment: 'interior_disagreement',
      reference_url: 'https://tigerweb.geo.census.gov/tigerwebmain/TIGERweb_restmapservice.html',
    });
    expect(await get(204)).toMatchObject({ assessment: 'overlapping_polygons' });
    expect(await get(205)).toBeNull();
    expect(await get(206)).toBeNull();
    expect(await get(207)).toEqual({ assessment: 'stale' });
    expect(await get(208)).toBeNull();
    expect(await get(209)).toBeNull();
    expect(Object.keys((await get(201)) ?? {}).sort()).toEqual([
      'assessment',
      'edge_distance_m',
      'reference_name',
      'reference_url',
      'scale',
      'source',
      'source_version',
    ]);
    expect((await db.query(`select id,status,details from review_queue order by id`)).rows).toEqual(
      before,
    );
    await db.exec(`set role authenticated;`);
    expect(await get(201)).toMatchObject({ assessment: 'near_generalized_boundary' });
    await db.exec(`select set_config('test.role','user',false);`);
    await expect(get(201)).rejects.toThrow(/Admin account required/);
    await db.exec('reset role;');
    expect(
      (
        await db.query<{ allowed: boolean }>(
          `select has_function_privilege('anon','public.get_city_boundary_review_context(uuid)','execute') allowed`,
        )
      ).rows[0].allowed,
    ).toBe(false);
    expect(
      (
        await db.query<{ allowed: boolean }>(
          `select has_function_privilege('authenticated','api_private.get_city_boundary_review_context(uuid)','execute') allowed`,
        )
      ).rows[0].allowed,
    ).toBe(false);
  } finally {
    await db.close();
  }
}, 30000);
