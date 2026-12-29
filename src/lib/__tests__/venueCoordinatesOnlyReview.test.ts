import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

const base = readFileSync(
  resolve('supabase/migrations/99991798486100_review_venue_location_only.sql'),
  'utf8',
);
const migration = readFileSync(
  resolve('supabase/migrations/99991798515000_review_venue_coordinates_only.sql'),
  'utf8',
);
const id = (n: number) => `ff000000-0000-0000-0000-${String(n).padStart(12, '0')}`;

it('only corrects a current, public, source-confirmed hotel point with a complete audit', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create schema api_private;create schema auth;create role anon;create role authenticated;create role service_role;
create type public.app_role as enum('admin','user');
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
create function public.has_role_jwt(public.app_role) returns boolean language sql stable as $$select current_setting('test.role',true)=$1::text$$;
create table countries(id uuid primary key,code text);
create table cities(id uuid primary key,name text,country_id uuid,region_name text,region_code text,latitude numeric,longitude numeric,duplicate_of_id uuid,shell_status text default 'real',field_provenance jsonb);
create table venues(id uuid primary key,name text,slug text,city_id uuid,country_id uuid,city text,country text,state text,postal_code text,address text,street text,house_number text,address_extra text,latitude numeric,longitude numeric,lat_f double precision generated always as (latitude::double precision) stored,lng_f double precision generated always as (longitude::double precision) stored,sensitivity_flags jsonb,organization_id uuid,duplicate_of_id uuid,review_status text default 'approved',safety_gated boolean default false,gated_location_private boolean default false,category text default 'bar',closed_at timestamptz,closure_status text default 'open',seo_indexable boolean default true,verified boolean default true,is_featured boolean default false,data_source text default 'spartacus',external_id text default 'exact-source',updated_at timestamptz default now());
create table events(id uuid,venue_id uuid,organizer_id uuid,city_id uuid);
create table organizations(id uuid,primary_venue_id uuid);
create table venue_sources(id uuid,venue_id uuid,payload jsonb);
create table trip_places(id uuid,venue_id uuid references venues(id));
create table venue_checkins(id uuid,user_id uuid,venue_id uuid references venues(id));
create table venue_personal_visits(id uuid,user_id uuid,venue_id uuid references venues(id));
create table review_queue(id uuid primary key,entity_id uuid,entity_type text,review_type text,status text,details jsonb);
create table admin_review_repairs(id bigint generated always as identity,entity_type text,entity_id uuid,reason text,previous_value jsonb,next_value jsonb);
create function public.haversine_m(numeric,numeric,numeric,numeric) returns numeric language sql immutable as $$select abs($1-$3)*110000+abs($2-$4)*70000$$;

create function public.geo_country_at(numeric,numeric,numeric) returns table(iso_a2 text,match_kind text) language sql stable as $$
 select 'MX','contains' where $1 between 20.60 and 20.80 and $2 between -87.15 and -87
 union all select 'US','contains' where $2 < -87.15 or $1=20.72
 $$;
create function public.fixture_bad_coordinate_trigger() returns trigger language plpgsql as $$
begin if new.latitude=20.71 then new.address='unexpected';end if;return new;end$$;
create trigger fixture_bad_coordinate before update on venues for each row execute function public.fixture_bad_coordinate_trigger();`);
    await db.exec(base);
    await db.exec(migration);
    await db.exec(migration);
    await db.query('insert into countries values($1,\'MX\')', [id(100)]);
    await db.query(
      `insert into cities(id,name,country_id,region_name,region_code,latitude,longitude)
      values($1,'Playa del Carmen',$2,'Quintana Roo','MX-ROO',20.6274,-87.07987)`,
      [id(102), id(100)],
    );
    for (let n = 1; n <= 9; n++) {
      await db.query(
        `insert into venues(id,name,slug,city_id,country_id,city,country,state,address,latitude,longitude,category)
        values($1,'Public hotel','existing-hotel',$2,$3,'Playa del Carmen','MX','Quintana Roo','Federal highway km 298',18.8016859,-89.7426971,'hotel')`,
        [id(n), id(102), id(100)],
      );
      await db.query(
        `insert into review_queue select $1,v.id,'venue','city_link_conflict','pending',
        jsonb_build_object('reason','distant city','restricted',false,'hard_blocker',true,
        'evidence',md5(concat_ws('|',v.city_id,v.country_id,'distant city',v.state,v.city,c.region_code,
        null::text,v.latitude::float8,v.longitude::float8,v.safety_gated)))
        from venues v join cities c on c.id=v.city_id where v.id=$2`,
        [id(n + 200),id(n)],
      );
      await db.query(
        `insert into venue_sources values($1,$2,'{"original":"receipt remains unchanged"}')`,
        [id(n + 300),id(n)],
      );
    }
    await db.exec(`
update venues set organization_id='${id(500)}' where id='${id(2)}';
insert into events values('${id(501)}','${id(3)}',null,null);
update venues set safety_gated=true,gated_location_private=true where id='${id(4)}';
update venues set sensitivity_flags='["private"]' where id='${id(5)}';
update review_queue set details=jsonb_set(details,'{evidence}','"stale"') where id='${id(206)}';
update venues set seo_indexable=false where id='${id(7)}';
update venues set category='bar' where id='${id(8)}';
update venues set duplicate_of_id='${id(1)}' where id='${id(9)}';
insert into trip_places values('${id(601)}','${id(1)}');
select set_config('test.uid','${id(900)}',false);select set_config('test.role','admin',false);`);
    type Context = {
      venue_id: string;
      fingerprint: string;
      evidence: string;
      updated_at: string;
    };
    const context = async (n: number) =>
      (
        await db.query<{ value: Context | null }>(
          'select public.get_review_venue_coordinates_context($1) value',
          [id(n + 200)],
        )
      ).rows[0].value;
    const c = (await context(1))!;
    expect(c.venue_id).toBe(id(1));
    for (const n of [2,3,4,5,6,7,8,9]) expect(await context(n)).toBeNull();
    const save = (patch: Record<string, unknown> = {}) => {
      const p = {
        review: id(201),
        venue: c.venue_id,
        fingerprint: c.fingerprint,
        evidence: c.evidence,
        updated: c.updated_at,
        lat: 20.679979,
        lon: -87.022125,
        source: 'https://all.accor.com/hotel/B1T9/index.en.shtml',
        identity: 'https://www.example.com/hotel/address',
        note: 'Official hotel page reports the exact coordinates and corroborating street address.',
        confirmed: true,
        ...patch,
      };
      return db.query('select public.save_review_venue_coordinates($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)', [
        p.review,p.venue,p.fingerprint,p.evidence,p.updated,p.lat,p.lon,p.source,p.identity,p.note,p.confirmed,
      ]);
    };
    const initial = (await db.query<{row: unknown}>(
      'select to_jsonb(v) row from venues v where id=$1',[id(1)]
    )).rows[0].row;
    const untouched = async () => {
      expect((await db.query<{row: unknown}>(
        'select to_jsonb(v) row from venues v where id=$1',[id(1)]
      )).rows[0].row).toEqual(initial);
      expect((await db.query('select * from admin_review_repairs')).rows).toHaveLength(0);
    };
    await db.exec("select set_config('test.role','user',false)");
    await expect(context(1)).rejects.toThrow('Admin account required');
    await expect(save()).rejects.toThrow('Admin account required');
    await db.exec("select set_config('test.role','admin',false)");
    await expect(save({confirmed:false})).rejects.toThrow('Confirm the exact public hotel');
    await expect(save({source:'http://example.com/hotel'})).rejects.toThrow('Confirm the exact public hotel');
    await expect(save({identity:'https://all.accor.com/hotel/B1T9/index.en.shtml'})).rejects.toThrow('Confirm the exact public hotel');
    await expect(save({fingerprint:'stale'})).rejects.toThrow('Review changed');
    await expect(save({evidence:'stale'})).rejects.toThrow('Review changed');
    await expect(save({venue:id(2)})).rejects.toThrow('Review changed');
    await expect(save({updated:'2000-01-01T00:00:00Z'})).rejects.toThrow('Venue changed');
    for (const patch of [{lat:91},{lon:-181},{lat:0,lon:0},{lat:null},{lat:20.679979001}]) {
      await expect(save(patch)).rejects.toThrow('valid coordinate pair');
    }
    await expect(save({lat:20.6274,lon:-87.07987})).rejects.toThrow('not a city midpoint');
    await expect(save({lat:21.5})).rejects.toThrow('existing city');
    await expect(save({lat:20.65,lon:-87.16})).rejects.toThrow('Point country');
    await expect(save({lat:20.72})).rejects.toThrow('Point country');
    await expect(save({lat:20.58})).rejects.toThrow('Point country');
    await expect(save({lat:20.71})).rejects.toThrow('Unexpected venue change');
    await untouched();
    // Unrelated row change with unchanged updated_at must invalidate the full fingerprint.
    await db.exec(`update venues set name='Changed hotel' where id='${id(1)}'`);
    await expect(save()).rejects.toThrow('Review changed');
    await db.exec(`update venues set name='Public hotel' where id='${id(1)}'`);
    await untouched();
    const priorReview = (await db.query('select * from review_queue where id=$1',[id(201)])).rows;
    const priorSources = (await db.query('select * from venue_sources where venue_id=$1',[id(1)])).rows;
    await save();
    const after = (await db.query<{row: Record<string,unknown>}>(
      'select to_jsonb(v) row from venues v where id=$1',[id(1)]
    )).rows[0].row;
    expect(after.latitude).toBe(20.679979);
    expect(after.longitude).toBe(-87.022125);
    const immutable = (row: unknown) => {
      const x = {...(row as Record<string,unknown>)};
      for (const k of ['latitude','longitude','lat_f','lng_f','updated_at']) delete x[k];
      return x;
    };
    expect(immutable(after)).toEqual(immutable(initial));
    expect((await db.query('select * from review_queue where id=$1',[id(201)])).rows).toEqual(priorReview);
    expect((await db.query('select * from venue_sources where venue_id=$1',[id(1)])).rows).toEqual(priorSources);
    expect((await db.query('select * from trip_places')).rows).toHaveLength(1);
    expect((await db.query('select * from organizations')).rows).toHaveLength(0);
    const audit = (await db.query<{next_value: Record<string,unknown>}>('select * from admin_review_repairs')).rows;
    expect(audit).toHaveLength(1);
    expect(audit[0].next_value).toMatchObject({
      review_id:id(201),before_fingerprint:c.fingerprint,reviewer:id(900),
      coordinate_source_url:'https://all.accor.com/hotel/B1T9/index.en.shtml',
    });
    await expect(save()).rejects.toThrow('Venue changed');
    const privileges = await db.query<{ anon: boolean; auth: boolean; private: boolean }>(
      `select has_function_privilege('anon','public.get_review_venue_coordinates_context(uuid)','execute') anon,
      has_function_privilege('authenticated','public.get_review_venue_coordinates_context(uuid)','execute') auth,
      has_function_privilege('authenticated','api_private.get_review_venue_coordinates_context(uuid)','execute') private`,
    );
    expect(privileges.rows[0]).toEqual({anon:false,auth:true,private:false});
  } finally {
    await db.close();
  }
});
