import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

const migration = readFileSync(
  resolve('supabase/migrations/99991798486100_review_venue_location_only.sql'),
  'utf8',
);
const id = (n: number) => `ff000000-0000-0000-0000-${String(n).padStart(12, '0')}`;

it('saves an explicitly reviewed standalone venue location with exact concurrency and eligibility guards, no organisation or review decision', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create schema api_private;create schema auth;create role anon;create role authenticated;create role service_role;
create type public.app_role as enum('admin','user');
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
create function public.has_role_jwt(public.app_role) returns boolean language sql stable as $$select current_setting('test.role',true)=$1::text$$;
create table countries(id uuid primary key,code text);
create table cities(id uuid primary key,name text,country_id uuid,region_name text,region_code text,latitude numeric,longitude numeric,duplicate_of_id uuid,shell_status text default 'real',field_provenance jsonb);
create table venues(id uuid primary key,name text,slug text,city_id uuid,country_id uuid,city text,country text,state text,postal_code text,address text,street text,house_number text,address_extra text,latitude numeric,longitude numeric,organization_id uuid,duplicate_of_id uuid,review_status text default 'approved',safety_gated boolean default false,gated_location_private boolean default false,category text default 'bar',closed_at timestamptz,closure_status text default 'open',seo_indexable boolean default true,verified boolean default true,is_featured boolean default false,data_source text default 'spartacus',external_id text default 'exact-source',updated_at timestamptz default now());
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
create function public.fixture_bad_location_trigger() returns trigger language plpgsql as $$begin if new.postal_code='99999' then new.organization_id='${id(500)}';end if;return new;end$$;
create trigger fixture_bad_location before update on venues for each row execute function public.fixture_bad_location_trigger();`);
    await db.exec(migration);
    await db.exec(migration);
    await db.exec(
      readFileSync(
        resolve('supabase/migrations/99991798545083_review_city_twin_lookup.sql'),
        'utf8',
      ),
    );
    await db.query(`insert into countries values($1,'DE'),($2,'CH')`, [id(100), id(101)]);
    await db.query(
      `insert into cities(id,name,country_id,region_name,region_code,latitude,longitude) values($1,'Cologne',$5,'North Rhine-Westphalia','DE-NW',50.94,6.95),($2,'Düsseldorf',$5,'North Rhine-Westphalia','DE-NW',51.23,6.77),($3,'Berlin',$5,'Berlin','DE-BE',52.52,13.4),($4,'Foreign',$6,'Foreign','CH-X',51.23,6.77)`,
      [id(102), id(103), id(104), id(105), id(100), id(101)],
    );
    for (let n = 1; n <= 8; n++) {
      await db.query(
        `insert into venues(id,name,slug,city_id,country_id,city,country,state,postal_code,address,latitude,longitude) values($1,'Public venue','existing-venue',$2,$3,'Cologne','DE','North Rhine-Westphalia','50667','Example Street 18',51.225,6.78)`,
        [id(n), id(102), id(100)],
      );
      await db.query(
        `insert into review_queue select $1,v.id,'venue','city_link_conflict','pending',jsonb_build_object('reason','distant city','restricted',false,'hard_blocker',true,'evidence',md5(concat_ws('|',v.city_id,v.country_id,'distant city',v.state,v.city,c.region_code,null::text,v.latitude::float8,v.longitude::float8,v.safety_gated))) from venues v join cities c on c.id=v.city_id where v.id=$2`,
        [id(n + 200), id(n)],
      );
      await db.query(
        `insert into venue_sources values($1,$2,'{"original":"receipt remains unchanged"}')`,
        [id(n + 300), id(n)],
      );
    }
    await db.exec(`insert into trip_places values('${id(601)}','${id(1)}');insert into venue_checkins values('${id(602)}','${id(950)}','${id(1)}');insert into venue_personal_visits values('${id(603)}','${id(951)}','${id(1)}');
update venues set organization_id='${id(500)}' where id='${id(2)}';
insert into events values('${id(501)}','${id(3)}',null,null);
update venues set safety_gated=true,gated_location_private=true where id='${id(4)}';
update venues set review_status='pending' where id='${id(5)}';
update review_queue set details=jsonb_set(details,'{evidence}','"stale"') where id='${id(206)}';
update venues set street='Example Street',house_number='18' where id='${id(7)}';
update venues set closed_at=now() where id='${id(8)}';
select set_config('test.uid','${id(900)}',false);select set_config('test.role','admin',false);`);
    type Context = {
      venue_id: string;
      updated_at: string;
      evidence: string;
      candidates: Array<{ id: string }>;
      address_editable: boolean;
    };
    const context = async (n: number) =>
      (
        await db.query<{ value: Context | null }>(
          `select public.get_review_venue_location_only_context($1) value`,
          [id(n + 200)],
        )
      ).rows[0].value;
    const before = await context(1);
    // PGlite lacks PostGIS. Use native point/box overlap for the bounding box.
    await db.exec(`
      create schema extensions;
      create function extensions.st_makepoint(float8,float8) returns point language sql immutable as $$select point($1,$2)$$;
      create function extensions.st_makeenvelope(float8,float8,float8,float8) returns box language sql immutable as $$select box(point($1,$2),point($3,$4))$$;
      create function extensions.overlaps_box(point,box) returns boolean language sql immutable as $$select $1 <@ $2$$;
      create operator extensions.&& (leftarg=point,rightarg=box,function=extensions.overlaps_box);
    `);
    const nearby = readFileSync(
      resolve('supabase/migrations/99991798547875_nearby_review_cities.sql'),
      'utf8',
    );
    await db.exec(nearby);
    await db.exec(nearby);
    const c = await context(1);
    expect(c).toEqual(before);
    expect(c?.venue_id).toBe(id(1));
    expect(c?.candidates.map((x) => x.id)).toEqual([id(103)]);
    expect(c).not.toHaveProperty('latitude');
    expect(c).not.toHaveProperty('longitude');
    for (const n of [2, 3, 4, 5, 6, 8]) expect(await context(n)).toBeNull();
    expect((await context(7))?.address_editable).toBe(false);
    await db.exec(`
      grant usage on schema api_private to authenticated;
      create function api_private.resolve_content_identity(kind text,d jsonb) returns uuid language plpgsql as $$
      begin
        if d->>'address'='Ambiguous' then
          raise unique_violation using message='Multiple identity candidates require review';
        end if;
        if kind='venue' and d->>'id'='${id(1)}' and d->>'city_id'='${id(103)}'
          and d->>'city'='Düsseldorf' and d->>'state'='North Rhine-Westphalia'
          and d->>'postal_code'='40213' and d->>'address'='Example Street 18' then
          return '${id(7)}'::uuid;
        end if;
        return null;
      end$$;
    `);
    await db.exec(
      readFileSync(
        resolve('supabase/migrations/99991798547871_review_location_duplicate.sql'),
        'utf8',
      ),
    );
    const preview = async (address: string, city = id(103)) =>
      (
        await db.query<{ result: unknown }>(
          'select public.check_review_location_duplicate($1,$2,$3,$4) result',
          [id(201), city, address, ' 40213 '],
        )
      ).rows[0].result;
    await db.exec('set role authenticated');
    expect(await preview(' Example Street 18 ')).toEqual({
      duplicate: true,
      slug: 'existing-venue',
    });
    expect(await preview('Other address')).toEqual({ duplicate: false, slug: null });
    expect(await preview('Ambiguous')).toEqual({ duplicate: true });
    await expect(preview('Other address', id(104))).rejects.toThrow(/Reload/);
    await db.exec('reset role; set role anon');
    await expect(preview('Other address')).rejects.toThrow(/permission denied/);
    await db.exec('reset role');
    const save = (
      n: number,
      c: Context,
      city = id(103),
      postal = '40213',
      address = 'Example Street 18',
      confirmed = true,
    ) =>
      db.query(
        `select public.save_review_venue_location_only($1,$2,$3,$4,$5,$6,'https://example.org/official','Official source confirms the same venue and exact street and postcode.',$7)`,
        [id(n + 200), c.evidence, c.updated_at, city, postal, address, confirmed],
      );
    await expect(save(1, c!, id(104))).rejects.toThrow(/verified existing settlement/);
    await expect(save(1, c!, id(105))).rejects.toThrow(/same country/);
    await db.query(
      `insert into cities(id,name,country_id,region_name,region_code,latitude,longitude) values($1,'  düSSELDORF  ',$2,'North Rhine-Westphalia','DE-NW',51.23,6.77)`,
      [id(106), id(100)],
    );
    expect((await context(1))?.candidates).toEqual([]);
    await expect(save(1, c!)).rejects.toThrow(/verified existing settlement/);
    await db.query(`delete from cities where id=$1`, [id(106)]);
    await expect(save(1, c!, id(103), 'abc')).rejects.toThrow(/five-digit/);
    await expect(save(1, c!, id(103), '40213', 'Example Street 18', false)).rejects.toThrow(
      /Confirm this exact venue/,
    );
    await expect(save(1, c!, id(103), '99999')).rejects.toThrow(/no correction was saved/);
    expect(
      (await db.query<{ n: number }>(`select count(*)::int n from admin_review_repairs`)).rows[0].n,
    ).toBe(0);
    const structured = await context(7);
    await expect(save(7, structured!, id(103), '40213', 'Different street')).rejects.toThrow(
      /structured address parts/,
    );
    await db.exec('set role authenticated;');
    await save(1, c!);
    await expect(save(1, c!)).rejects.toThrow(/Venue changed/);
    await db.exec('reset role;');
    const row = (
      await db.query<{
        city: string;
        city_id: string;
        postal_code: string;
        organization_id: string | null;
        review_status: string;
        latitude: string;
        name: string;
        external_id: string;
      }>(
        `select city,city_id,postal_code,organization_id,review_status,latitude,name,external_id from venues where id=$1`,
        [id(1)],
      )
    ).rows[0];
    expect(row).toEqual({
      city: 'Düsseldorf',
      city_id: id(103),
      postal_code: '40213',
      organization_id: null,
      review_status: 'approved',
      latitude: '51.225',
      name: 'Public venue',
      external_id: 'exact-source',
    });
    expect(
      (await db.query<{ n: number }>(`select count(*)::int n from organizations`)).rows[0].n,
    ).toBe(0);
    for (const table of ['trip_places', 'venue_checkins', 'venue_personal_visits'])
      expect((await db.query<{ venue_id: string }>(`select venue_id from ${table}`)).rows).toEqual([
        { venue_id: id(1) },
      ]);
    expect(
      (await db.query<{ status: string }>(`select status from review_queue where id=$1`, [id(201)]))
        .rows[0].status,
    ).toBe('pending');
    expect(
      (
        await db.query<{ payload: Record<string, string> }>(
          `select payload from venue_sources where venue_id=$1`,
          [id(1)],
        )
      ).rows[0].payload,
    ).toEqual({ original: 'receipt remains unchanged' });
    expect(
      (
        await db.query<{ next_value: Record<string, unknown> }>(
          `select next_value from admin_review_repairs`,
        )
      ).rows[0].next_value,
    ).toMatchObject({
      review_id: id(201),
      review_evidence: c!.evidence,
      reviewer: id(900),
      source_url: 'https://example.org/official',
      organization_id: null,
    });
    const addressContext = async () =>
      (
        await db.query<{ value: Context | null }>(
          'select public.get_venue_address_only_context($1) value',
          [id(1)],
        )
      ).rows[0].value;
    expect(await addressContext()).toBeNull(); // cannot bypass a pending geography finding
    await db.query("update review_queue set status='resolved' where id=$1", [id(201)]);
    const a = await addressContext();
    expect(a?.venue_id).toBe(id(1));
    expect(a?.candidates).toEqual([]);
    expect(a).not.toHaveProperty('evidence');
    const saveAddress = (postal = '40212', confirmed = true) =>
      db.query(
        "select public.save_venue_address_only($1,$2,$3,'Example Street 18','https://example.org/official','Official source verifies the exact postal code.',$4)",
        [id(1), a!.updated_at, postal, confirmed],
      );
    await db.exec('set role authenticated;');
    await expect(saveAddress('40212', false)).rejects.toThrow(/Confirm this exact venue/);
    await expect(saveAddress('99999')).rejects.toThrow(/no correction was saved/);
    await saveAddress();
    await expect(saveAddress()).rejects.toThrow(/Venue changed/);
    await db.exec('reset role;');
    expect(
      (
        await db.query(
          'select city_id,postal_code,organization_id,latitude from venues where id=$1',
          [id(1)],
        )
      ).rows[0],
    ).toEqual({
      city_id: id(103),
      postal_code: '40212',
      organization_id: null,
      latitude: '51.225',
    });
    expect(
      (await db.query('select status from review_queue where id=$1', [id(201)])).rows[0],
    ).toEqual({ status: 'resolved' });
    expect(
      (
        await db.query(
          'select reason,next_value from admin_review_repairs order by id desc limit 1',
        )
      ).rows[0],
    ).toMatchObject({
      reason: 'venue_address_only:v1',
      next_value: {
        reviewer: id(900),
        source_url: 'https://example.org/official',
        organization_id: null,
      },
    });
    expect(
      (await db.query('select payload from venue_sources where venue_id=$1', [id(1)])).rows[0],
    ).toEqual({ payload: { original: 'receipt remains unchanged' } });
    for (const table of ['trip_places', 'venue_checkins', 'venue_personal_visits'])
      expect((await db.query('select venue_id from ' + table)).rows).toEqual([{ venue_id: id(1) }]);
    await db.exec(`select set_config('test.role','user',false);`);
    await expect(addressContext()).rejects.toThrow(/Admin account required/);
    await expect(saveAddress()).rejects.toThrow(/Admin account required/);
    await expect(preview('Other address')).rejects.toThrow(/Admin account required/);
    await expect(context(1)).rejects.toThrow(/Admin account required/);
    expect(
      (
        await db.query<{ allowed: boolean }>(
          `select has_function_privilege('anon','public.save_review_venue_location_only(uuid,text,timestamptz,uuid,text,text,text,text,boolean)','execute') allowed`,
        )
      ).rows[0].allowed,
    ).toBe(false);
  } finally {
    await db.close();
  }
}, 30000);
