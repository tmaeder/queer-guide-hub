import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
const id = (n: number) =>
  `ff000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const read = (p: string) => readFileSync(p, 'utf8');
it('limits region-city correction to exact current distant regional evidence, preserving original context and audit', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create schema api_private;create schema auth;create role anon;create role authenticated;create role service_role;
create schema extensions;
-- Model the already-deployed PostGIS bounding-box predicate in PGlite. Production
-- runs the real PostGIS geometry functions; this fixture preserves candidate sets.
create function extensions.st_makepoint(float8,float8) returns point language sql immutable as $$select point($1,$2)$$;
create function extensions.st_makeenvelope(numeric,numeric,numeric,numeric) returns box language sql immutable as $$select box(point($1::float8,$2::float8),point($3::float8,$4::float8))$$;
create function extensions.point_box_overlap(point,box) returns boolean language sql immutable as $$select $1 <@ $2$$;
create operator extensions.&& (leftarg=point,rightarg=box,function=extensions.point_box_overlap);
create type public.app_role as enum('admin','user');
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
create function public.has_role_jwt(public.app_role) returns boolean language sql stable as $$select current_setting('test.role',true)=$1::text$$;
create table countries(id uuid primary key,code text);
create table cities(id uuid primary key,name text,country_id uuid,region_name text,region_code text,latitude numeric,longitude numeric,duplicate_of_id uuid,shell_status text default 'real',field_provenance jsonb);
create table venues(id uuid primary key,name text,slug text,city_id uuid,country_id uuid,city text,country text,state text,postal_code text,address text,street text,house_number text,address_extra text,latitude numeric,longitude numeric,organization_id uuid,duplicate_of_id uuid,review_status text default 'approved',safety_gated boolean default false,gated_location_private boolean default false,sensitivity_flags jsonb,category text default 'bar',closed_at timestamptz,closure_status text default 'open',seo_indexable boolean default true,verified boolean default true,is_featured boolean default false,data_source text default 'spartacus',external_id text default 'exact-source',updated_at timestamptz default now());
create table events(id uuid,venue_id uuid,organizer_id uuid,city_id uuid);
create table organizations(id uuid,primary_venue_id uuid);
create table venue_sources(id uuid,venue_id uuid,payload jsonb);
create table trip_places(id uuid,venue_id uuid references venues(id));
create table venue_checkins(id uuid,user_id uuid,venue_id uuid references venues(id));
create table venue_personal_visits(id uuid,user_id uuid,venue_id uuid references venues(id));
create table review_queue(id uuid primary key,entity_id uuid,entity_type text,review_type text,status text,details jsonb);
create table admin_review_repairs(id bigint generated always as identity,entity_type text,entity_id uuid,reason text,previous_value jsonb,next_value jsonb);
create function public.haversine_m(numeric,numeric,numeric,numeric) returns numeric language sql immutable as $$select abs($1-$3)*110000+abs($2-$4)*70000$$;
-- Simulates a bad native trigger to prove the transactional postcondition rolls back.
create function public.fixture_bad_location_trigger() returns trigger language plpgsql as $$begin if new.postal_code='99999' then new.organization_id='ff000000-0000-0000-0000-000000000500';end if;return new;end$$;
create trigger fixture_bad_location before update on venues for each row execute function public.fixture_bad_location_trigger();`);
    await db.exec(
      read('supabase/migrations/99991798486100_review_venue_location_only.sql'),
    );
    await db.exec(
      read('supabase/migrations/99991798550772_nearby_review_cities.sql'),
    );
    await db.exec(
      `create function api_private.resolve_content_identity(text,jsonb) returns uuid language sql stable as $$select case when $2->>'address'='Collision Street' then '${id(3)}'::uuid end$$;`,
    );
    await db.exec(
      read('supabase/migrations/99991798550773_review_location_duplicate.sql'),
    );
    await db.exec(
      read(
        'supabase/migrations/99991798570371_review_venue_region_location_only.sql',
      ),
    );
    await db.exec(
      read(
        'supabase/migrations/99991798570371_review_venue_region_location_only.sql',
      ),
    );
    await db.query("insert into countries values($1,'US'),($2,'CA')", [
      id(100),
      id(101),
    ]);
    await db.query(
      `insert into cities(id,name,country_id,region_name,region_code,latitude,longitude) values
 ($1,'Berlin',$6,'New Hampshire','US-NH',44.46,-71.18),
 ($2,'Berlin',$6,'Connecticut','US-CT',41.60,-72.78),
 ($3,'Other',$6,'Massachusetts','US-MA',41.62,-72.79),
 ($4,'Near Berlin',$6,'New Hampshire','US-NH',41.61,-72.77),
 ($5,'Foreign',$7,'Quebec','CA-QC',41.61,-72.77)`,
      [id(102), id(103), id(104), id(105), id(106), id(100), id(101)],
    );
    async function seed(
      n: number,
      reason = 'region conflict',
      expected = 'US-CT',
      oldCity = 102,
    ) {
      await db.query(
        `insert into venues(id,name,slug,city_id,country_id,city,country,state,postal_code,address,latitude,longitude) values($1,'Public venue',$2,$3,$4,'Berlin','US','Connecticut','06037','Example Street 18',41.605,-72.78)`,
        [id(n), 'fixture-' + n, id(oldCity), id(100)],
      );
      await db.query(
        `insert into review_queue select $1,v.id,'venue','city_link_conflict','pending',jsonb_build_object('reason',$3::text,'restricted',false,'hard_blocker',true,'expected_region',$4::text,'evidence',md5(concat_ws('|',v.city_id,v.country_id,$3::text,v.state,v.city,c.region_code,$4::text,v.latitude::float8,v.longitude::float8,v.safety_gated))) from venues v join cities c on c.id=v.city_id where v.id=$2`,
        [id(200 + n), id(n), reason, expected],
      );
    }
    for (let n = 1; n <= 7; n++) await seed(n);
    await seed(8, 'region conflict', 'US-CT', 105);
    await seed(9, 'region conflict', 'US-NH');
    await seed(10, 'region conflict', 'CA-QC');
    await seed(11, 'distant city', 'US-CT');
    await seed(12, 'source region conflict', 'US-CT');
    await db.exec(`update venues set sensitivity_flags='["restricted"]' where id='${id(2)}';
  update venues set gated_location_private=true where id='${id(3)}';
  update review_queue set details=details||'{"member_count":2}'::jsonb where id='${id(204)}';
  update review_queue set details=jsonb_set(details,'{evidence}','"stale"') where id='${id(205)}';
  insert into events values('${id(500)}','${id(6)}',null,null);
  update venues set closed_at=now() where id='${id(7)}';
  select set_config('test.uid','${id(900)}',false);select set_config('test.role','admin',false);`);
    type Context = {
      candidates: Array<{ id: string }>;
      evidence: string;
      updated_at: string;
    };
    const ctx = async (n: number) =>
      (
        await db.query<{ value: Context | null }>(
          'select public.get_review_venue_location_only_context($1) value',
          [id(200 + n)],
        )
      ).rows[0].value;
    const c = await ctx(1);
    if (!c) throw new Error('expected region context');
    expect(c.candidates.map((x) => x.id)).toEqual([id(103)]);
    expect(
      (
        await db.query<{ value: string }>(
          "select pg_get_functiondef('api_private.get_review_venue_location_only_context(uuid)'::regprocedure) value",
        )
      ).rows[0].value,
    ).toContain('operator(extensions.&&) extensions.st_makeenvelope');
    const duplicateCheck = async (cityId: string, address: string) =>
      (
        await db.query<{ value: { duplicate: boolean; slug: string | null } }>(
          'select public.check_review_location_duplicate($1,$2,$3,$4) value',
          [id(201), cityId, address, '06037'],
        )
      ).rows[0].value;
    expect(await duplicateCheck(id(103), 'Example Street 18')).toEqual({
      duplicate: false,
      slug: null,
    });
    expect(await duplicateCheck(id(103), 'Collision Street')).toEqual({
      duplicate: true,
      slug: null,
    });
    await expect(duplicateCheck(id(104), 'Example Street 18')).rejects.toThrow(
      /Reload and verify/,
    );
    for (const n of [2, 3, 4, 5, 6, 7, 8, 9, 10, 12])
      expect(await ctx(n)).toBeNull();
    const distant = await ctx(11);
    if (!distant) throw new Error('expected legacy distant context');
    expect(distant.candidates.map((x) => x.id)).toContain(id(104));
    const old = (
      await db.query<{ value: string | null }>(
        'select api_private.review_venue_location_current_evidence($1,$2) value',
        [id(1), id(201)],
      )
    ).rows[0].value;
    expect(old).toBeNull(); // separate protected hotel coordinate helper is deliberately unchanged.
    const save = (target = id(103), evidence = c.evidence, confirmed = true) =>
      db.query(
        'select public.save_review_venue_location_only($1,$2,$3,$4,$5,$6,$7,$8,$9)',
        [
          id(201),
          evidence,
          c.updated_at,
          target,
          '06037',
          'Example Street 18',
          'https://example.org/official',
          'Official venue and administrative city identity confirmed.',
          confirmed,
        ],
      );
    await expect(save(id(104))).rejects.toThrow(/verified existing settlement/);
    await expect(save(id(106))).rejects.toThrow(/verified existing settlement/);
    await expect(save(id(103), 'stale')).rejects.toThrow(/evidence changed/);
    await expect(save(id(103), c.evidence, false)).rejects.toThrow(
      /Confirm this exact venue/,
    );
    await save();
    expect(
      (
        await db.query<Record<string, unknown>>(
          'select city_id,state,latitude::text,longitude::text,organization_id,review_status,seo_indexable from venues where id=$1',
          [id(1)],
        )
      ).rows[0],
    ).toMatchObject({
      city_id: id(103),
      state: 'Connecticut',
      latitude: '41.605',
      longitude: '-72.78',
      organization_id: null,
      review_status: 'approved',
      seo_indexable: true,
    });
    expect(
      (
        await db.query<{ status: string }>(
          'select status from review_queue where id=$1',
          [id(201)],
        )
      ).rows[0].status,
    ).toBe('pending');
    expect(
      (
        await db.query<{ next_value: Record<string, unknown> }>(
          'select next_value from admin_review_repairs',
        )
      ).rows[0].next_value,
    ).toMatchObject({
      review_id: id(201),
      city_id: id(103),
      reviewer: id(900),
      source_url: 'https://example.org/official',
    });
    expect(await ctx(1)).toBeNull(); // stale repaired finding cannot be applied again.
    await db.exec("select set_config('test.role','user',false)");
    await expect(ctx(11)).rejects.toThrow(/Admin account required/);
  } finally {
    await db.close();
  }
}, 30000);
