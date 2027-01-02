import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

const read = (name: string) => readFileSync(resolve('supabase/migrations', name), 'utf8');
const baseline = read('99991798480977_city_link_integrity.sql');
const migration = read('99991798482000_city_link_gaycities_source_state_ambiguity.sql');
const id = (n: number) => `12300000-0000-0000-0000-${String(n).padStart(12, '0')}`;

it('rechecks exact publisher receipt, retains distinct region and private or independent geographic evidence', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create schema api_private; create schema extensions;
create role anon;create role authenticated;create role service_role;
create table countries(id uuid primary key,code text);
create table cities(id uuid primary key,name text,country_id uuid,region_name text,region_code text,latitude numeric,longitude numeric,duplicate_of_id uuid,geonames_id bigint,field_provenance jsonb,shell_status text default 'real');
create table events(id uuid primary key,city_id uuid,country_id uuid,state text,city text,city_raw text,latitude numeric,longitude numeric,duplicate_of_id uuid,safety_gated boolean default false,gated_location_private boolean default false,data_source text);
create table event_sources(id uuid primary key,event_id uuid,source_slug text,source_url text,payload jsonb);
create table cruise_ports(id uuid,city_id uuid);
create table festivals(id uuid,city_id uuid,country_id uuid,city text,latitude numeric,longitude numeric);
create table geo_sources(id uuid,city_id uuid,country_id uuid);
create table guides(id uuid,city_id uuid,safety_gated boolean);
create table hotels(like events including defaults);
create table milestones(id uuid,city_id uuid,country_id uuid,safety_gated boolean,duplicate_of_id uuid);
create table news_article_cities(id uuid,city_id uuid);
create table organizations(like events including defaults);
create table personalities(id uuid,city_id uuid,country_id uuid,duplicate_of_id uuid);
create table queer_villages(like events including defaults);
create table venue_event_staging(like events including defaults);
create table venues(like events including defaults,review_status text,enrichment_status jsonb);
create function public.resolve_region_code(text,text) returns text language sql immutable as $$select case when lower($2) in('buenos aires','buenos aires province','ar-b') then 'AR-B' when lower($2)='autonomous city of buenos aires' then 'AR-C' else null end$$;
create function public.geo_countries_equivalent(text,text) returns boolean language sql immutable as $$select $1=$2$$;
create function public.geo_subdivision_root(text) returns text language sql immutable as $$select $1$$;
create function public.haversine_m(numeric,numeric,numeric,numeric) returns numeric language sql immutable as $$select abs($1-$3)*110000+abs($2-$4)*110000$$;
create function extensions.st_makepoint(float8,float8) returns point language sql immutable as $$select point($1,$2)$$;
create function extensions.st_setsrid(point,int) returns point language sql immutable as $$select $1$$;
create function public.city_region_polygon_lookup(text,point) returns table(region_code text,polygon_country text) language sql stable as $$select null::text,null::text where false$$;
`);
    await db.exec(
      baseline.slice(
        baseline.indexOf('create or replace function api_private.city_link_conflicts()'),
        baseline.indexOf('-- Only source rows that still match the scan'),
      ),
    );
    await db.exec(migration);
    await db.exec(migration);
    await db.query(`insert into countries values ($1,'AR'),($2,'UY')`, [id(100), id(101)]);
    await db.query(
      `insert into cities(id,name,country_id,region_name,region_code,latitude,longitude,geonames_id) values($1,'Buenos Aires',$2,'Autonomous City of Buenos Aires','AR-C',-34.6118,-58.3960,3435910)`,
      [id(102), id(100)],
    );
    await db.exec(read('20270101153151_exclude_archived_nonvenues_from_city_conflicts.sql'));
    await db.exec(read('20270102075037_exclude_confirmed_nonvenue_archives.sql'));
    await db.exec(`
      insert into venues(id,city_id,country_id,state,review_status,enrichment_status)
      select gen_random_uuid(),id,country_id,'Buenos Aires','archived','{"disposition":{"state":"archived_non_venue"}}'
      from cities;
    `);
    const scan = "select entity from api_private.city_link_conflicts() where kind='venue'";
    expect((await db.query(scan)).rows).toHaveLength(0);
    await db.exec("update venues set review_status='approved'");
    expect((await db.query(scan)).rows).toHaveLength(1);
    await db.exec("update venues set review_status='archived',enrichment_status=null");
    expect((await db.query(scan)).rows).toHaveLength(1);
    await db.exec(
      `update venues set enrichment_status='{"nonvenue_candidate":{"status":"confirmed"}}'`,
    );
    expect((await db.query(scan)).rows).toHaveLength(0);
    await db.exec("update venues set review_status='approved'");
    expect((await db.query(scan)).rows).toHaveLength(1);
    await db.exec(
      `update venues set review_status='archived',enrichment_status='{"nonvenue_candidate":{"status":"rejected"}}'`,
    );
    expect((await db.query(scan)).rows).toHaveLength(1);
    await db.exec('delete from venues');
    const receipt = {
      raw: {
        subdomain: 'buenosaires',
        jsonLd: { location: { address: { addressLocality: 'Buenos Aires' } } },
      },
      normalized: {
        location: { city: 'Buenos Aires', country: 'AR', country_code: 'AR', lat: null, lng: null },
      },
    };
    for (let n = 1; n <= 13; n++) {
      await db.query(
        `insert into events(id,city_id,country_id,state,city,latitude,longitude,data_source) values($1,$2,$3,'Buenos Aires','Buenos Aires',-34.6118,-58.3960,'gaycities')`,
        [id(n), id(102), id(100)],
      );
      await db.query(
        `insert into event_sources values($1,$2,'gaycities','https://buenosaires.gaycities.com/events/one',$3)`,
        [id(200 + n), id(n), JSON.stringify(receipt)],
      );
    }
    await db.exec(`update events set state='Buenos Aires Province' where id='${id(2)}';
update events set safety_gated=true where id='${id(3)}';
update events set longitude=-58.0 where id='${id(4)}';
update events set city_raw='La Plata' where id='${id(5)}';
update event_sources set payload=jsonb_set(payload,'{raw,jsonLd,location,address,addressRegion}','"Buenos Aires Province"') where event_id='${id(6)}';
update event_sources set payload=jsonb_set(payload,'{normalized,location,state}','"AR-B"') where event_id='${id(7)}';
update event_sources set payload=jsonb_set(payload,'{normalized,location,lat}','-34.5') where event_id='${id(8)}';
insert into event_sources values('${id(350)}','${id(9)}','other','https://example.org/event','{}');
update events set country_id='${id(101)}' where id='${id(10)}';
update event_sources set source_url='https://example.org/event' where event_id='${id(11)}';
update event_sources set payload=jsonb_set(payload,'{raw,jsonLd,location}','null') where event_id='${id(12)}';
update event_sources set payload=jsonb_set(payload,'{normalized,location,address}','"Provincia de Buenos Aires"') where event_id='${id(13)}';`);
    const rows = (
      await db.query<{ entity: string; issue: string }>(
        `select entity,issue from api_private.city_link_conflicts() where kind='event' order by entity`,
      )
    ).rows;
    expect(rows.map((r) => r.entity)).toEqual([
      ...Array.from({ length: 10 }, (_, i) => id(i + 2)),
      id(13),
    ]);
    expect(rows.find((r) => r.entity === id(10))?.issue).toBe('country conflict');
    expect(rows.filter((r) => r.issue === 'region conflict')).toHaveLength(10);
    expect((await db.query<{ n: number }>(`select count(*)::int n from events`)).rows[0].n).toBe(
      13,
    );
    expect(
      (
        await db.query<{ ok: boolean }>(
          `select has_function_privilege('authenticated','api_private.city_link_gaycities_capital_hint_ambiguous(uuid)','execute') ok`,
        )
      ).rows[0].ok,
    ).toBe(false);
  } finally {
    await db.close();
  }
}, 30000);

it('keeps archived non-venues out of the queue after import without blocking restore', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create schema api_private;
      create role anon; create role authenticated; create role service_role;
      create table venues(review_status text, seo_indexable boolean, enrichment_status jsonb);
      grant select,insert,update on venues to service_role;`);
    await db.exec(read('20270102075947_retain_confirmed_geographic_archives.sql'));
    await db.exec(read('20270102081202_retain_confirmed_archive_on_empty_import.sql'));
    await db.exec(`create trigger confirmed before insert or update on venues
      for each row execute function api_private.preserve_confirmed_nonvenue();
      set role service_role;
      insert into venues values ('approved',true,'{"nonvenue_candidate":{"status":"confirmed","archived":{"review_status":"approved"}}}');
      update venues set review_status='approved',seo_indexable=true,enrichment_status=null;
      update venues set review_status='approved',seo_indexable=true,enrichment_status='null';
      update venues set review_status='approved',seo_indexable=true,enrichment_status='{"nonvenue_candidate":null}';
      update venues set review_status='approved',seo_indexable=true,enrichment_status='{"nonvenue_candidate":{}}';
      update venues set review_status='approved',seo_indexable=true,enrichment_status='{"fresh":1}';`);
    expect((await db.query('select * from venues')).rows).toEqual([
      {
        review_status: 'archived',
        seo_indexable: false,
        enrichment_status: {
          fresh: 1,
          nonvenue_candidate: { status: 'confirmed', archived: { review_status: 'approved' } },
        },
      },
    ]);
    await db.exec(`update venues set review_status='approved',seo_indexable=true,
      enrichment_status='{"nonvenue_candidate":{"status":"rejected"}}';
      update venues set enrichment_status='{}';`);
    expect((await db.query('select * from venues')).rows).toEqual([
      { review_status: 'approved', seo_indexable: true, enrichment_status: {} },
    ]);
  } finally {
    await db.close();
  }
});
