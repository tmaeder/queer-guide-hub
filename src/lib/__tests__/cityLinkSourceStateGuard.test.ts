import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

const migration = readFileSync(
  resolve('supabase/migrations/99991798482100_city_link_preserve_conflicting_source_state.sql'),
  'utf8',
);
const id = (n: number) => `98700000-0000-0000-0000-${String(n).padStart(12, '0')}`;
// Executable dispatcher fixture with the exact four guarded anchors from
// #81846. A second local run used the full deployed dispatcher definition.
const dispatcher = `create function api_private.reconcile_city_links() returns jsonb language plpgsql set search_path=pg_catalog,public as $fn$
declare f record;corrected uuid;moved int:=0;normalized int:=0;queued int;closed int;
begin
  create temporary table city_link_scan on commit drop as select * from public.scan_fixture;
  alter table pg_temp.city_link_scan add column proof text;
  for f in select s.*,(select city from public.venues where id=s.entity) previous_city from pg_temp.city_link_scan s
    where (s.candidate is not null or s.new_state is not null)
    and not exists(select from public.review_queue q where q.review_type='city_link_conflict'
      and q.entity_type=s.kind and q.entity_id=s.entity and q.details->>'evidence'=s.evidence
      and q.status in ('rejected','resolved') and not q.details ? 'auto_closed')
    order by s.entity
  loop
    begin
      update public.venues v set city_id=coalesce(f.candidate,v.city_id),
        state=coalesce(f.new_state,v.state),updated_at=now()
      from public.cities c
      where v.id=f.entity and not v.safety_gated and v.city_id=f.linked and v.duplicate_of_id is null
        and c.id=v.city_id and c.duplicate_of_id is null and v.country_id=c.country_id
        and v.updated_at<=transaction_timestamp()
        and md5(concat_ws('|',v.city_id,v.country_id,f.issue,v.state,v.city,c.region_code,f.expected,
          v.latitude::float8,v.longitude::float8,v.safety_gated))=f.evidence
      returning v.city_id into corrected;
      if not found then continue; end if;
      if corrected is distinct from coalesce(f.candidate,f.linked) or not exists(
        select from public.venues v where v.id=f.entity and v.city_id=corrected
          and v.state is not distinct from coalesce(f.new_state,f.old_state) and not v.safety_gated
      ) then raise exception 'Location changed during correction'; end if;
      insert into review_queue(entity_type,entity_id,review_type,status,details)
        values ('venue',f.entity,'city_link_corrected','resolved',jsonb_build_object('evidence',f.evidence));
      delete from city_link_scan where entity=f.entity and kind=f.kind;
      if f.candidate is not null then moved:=moved+1; else normalized:=normalized+1; end if;
    exception when raise_exception then raise log 'City link review retained'; end;
  end loop;
  create temporary table city_link_tasks on commit drop as
    select kind,entity,issue,linked,expected,restricted,evidence,'{}'::jsonb extra from pg_temp.city_link_scan;
  update review_queue q set status='resolved',details=q.details||jsonb_build_object('auto_closed','evidence_changed')
    where q.review_type='city_link_conflict' and q.status='pending'
    and not exists(select from city_link_tasks s where s.kind=q.entity_type and s.entity=q.entity_id and s.evidence=q.details->>'evidence');
  get diagnostics closed=row_count;
  insert into review_queue(entity_type,entity_id,review_type,status,details)
    select s.kind,s.entity,'city_link_conflict','pending',jsonb_build_object('evidence',s.evidence)||s.extra from city_link_tasks s
    where not exists(select from review_queue q where q.review_type='city_link_conflict' and q.entity_type=s.kind and q.entity_id=s.entity and q.details->>'evidence'=s.evidence and not q.details ? 'auto_closed');
  get diagnostics queued=row_count;
  drop table city_link_tasks,city_link_scan;
  return jsonb_build_object('relinked',moved,'normalized',normalized,'queued',queued,'closed',closed);
end $fn$;`;

it('retains contradictory publisher state and durable receipt evidence, while preserving safe state and relink processing', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create schema api_private;create schema extensions;
create role anon;create role authenticated;create role service_role;
create table countries(id uuid primary key,code text);
create table cities(id uuid primary key,country_id uuid,name text,region_code text,region_name text,latitude numeric,longitude numeric,duplicate_of_id uuid,shell_status text default 'real',field_provenance jsonb);
create table venues(id uuid primary key,city_id uuid,country_id uuid,city text,city_raw text,state text,address text,postal_code text,data_source text,latitude numeric,longitude numeric,duplicate_of_id uuid,safety_gated boolean default false,gated_location_private boolean default false,updated_at timestamptz default now());
create table venue_sources(id uuid primary key,venue_id uuid,source_slug text,source_entity_id text,payload_hash text,payload jsonb);
create table review_queue(id uuid default gen_random_uuid(),entity_type text,entity_id uuid,review_type text,status text default 'pending',resolved_at timestamptz,details jsonb);
create table events(id uuid,venue_id uuid,city_id uuid,country_id uuid,duplicate_of_id uuid,safety_gated boolean,city text,state text,address text,venue_name text,city_raw text,latitude numeric,longitude numeric,data_source text);
create table organizations(id uuid,primary_venue_id uuid,city_id uuid,duplicate_of_id uuid);
create table geo_subdivisions(country_code text,name text);
create table scan_fixture(kind text,entity uuid,linked uuid,issue text,expected text,candidate uuid,old_state text,new_state text,restricted boolean,evidence text);
create function api_private.city_link_conflicts() returns setof scan_fixture language sql stable as $$select * from scan_fixture$$;
create function public.resolve_region_code(text,text) returns text language sql stable as $$select case when lower($2) in('mx-mex','state of mexico','mexico') then 'MX-MEX' when lower($2) in('mx-cmx','mexico city') then 'MX-CMX' else null end$$;
create function public.geo_subdivision_root(text) returns text language sql stable as $$select $1$$;
create function public.haversine_m(numeric,numeric,numeric,numeric) returns numeric language sql immutable as $$select abs($1-$3)*110000+abs($2-$4)*110000$$;
create function extensions.st_makepoint(float8,float8) returns point language sql immutable as $$select point($1,$2)$$;
create function extensions.st_setsrid(point,int) returns point language sql immutable as $$select $1$$;
create function public.city_region_polygon_lookup(text,point) returns table(region_code text) language sql stable as $$select 'MX-CMX'::text$$;
`);
    await db.exec(dispatcher);
    await db.exec(migration);
    await db.exec(migration);
    await db.query(`insert into countries values($1,'MX')`, [id(100)]);
    await db.query(
      `insert into cities(id,country_id,name,region_code,region_name,latitude,longitude) values ($1,$2,'Mexico City','MX-CMX','Mexico City',19.4,-99.1),($3,$2,'Mexico City','MX-MEX','Mexico',19.4,-99.1)`,
      [id(101), id(100), id(102)],
    );
    for (let n = 1; n <= 7; n++) {
      await db.query(
        `insert into venues(id,city_id,country_id,city,state,data_source,latitude,longitude) values($1,$2,$3,'Mexico City','State of Mexico','provider',19.4,-99.1)`,
        [id(n), n === 6 ? id(102) : id(101), id(100)],
      );
      await db.query(
        `insert into scan_fixture select 'venue',v.id,v.city_id,'region conflict','MX-MEX',$2,'State of Mexico',$3,false,md5(concat_ws('|',v.city_id,v.country_id,'region conflict',v.state,v.city,c.region_code,'MX-MEX',v.latitude::float8,v.longitude::float8,v.safety_gated)) from venues v join cities c on c.id=v.city_id where v.id=$1`,
        [id(n), n === 6 ? id(101) : null, n === 6 ? null : 'Mexico City'],
      );
    }
    const receipts = [
      { normalized: { location: { state: 'State of Mexico' } } },
      { raw: { region_code: 'MX-MEX' } },
      { raw: { jsonLd: { address: { addressRegion: 'State of Mexico' } } } },
      { normalized: { location: { city: 'Mexico City' } } },
      { normalized: { location: { state: 'MX-CMX' } } },
      { raw: { region: 'State of Mexico' } },
      { raw: { region: 'State of Mexico' } },
    ];
    for (let n = 1; n <= 7; n++)
      await db.query(
        `insert into venue_sources values($1,$2,'provider','opaque-id','hash-initial',$3)`,
        [id(200 + n), id(n), JSON.stringify(receipts[n - 1])],
      );
    await db.exec(
      `update venues set safety_gated=true,gated_location_private=true where id='${id(7)}'; update scan_fixture set restricted=true,new_state=null where entity='${id(7)}';`,
    );
    const run = async () => db.query(`select api_private.reconcile_city_links()`);
    await run();
    const states = await db.query<{ id: string; state: string; city_id: string }>(
      `select id,state,city_id from venues order by id`,
    );
    expect(states.rows.map((r) => r.state)).toEqual([
      'State of Mexico',
      'State of Mexico',
      'State of Mexico',
      'Mexico City',
      'Mexico City',
      'State of Mexico',
      'State of Mexico',
    ]);
    expect(states.rows[5].city_id).toBe(id(101));
    const review = await db.query<{
      entity_id: string;
      details: {
        source_state_conflicts?: Array<{
          receipt_id: string;
          field: string;
          asserted_region: string;
        }>;
        evidence: string;
      };
    }>(
      `select entity_id,details from review_queue where review_type='city_link_conflict' and status='pending' order by entity_id`,
    );
    expect(
      review.rows.filter((r) => r.details.source_state_conflicts).map((r) => r.entity_id),
    ).toEqual([id(1), id(2), id(3)]);
    expect(review.rows[0].details.source_state_conflicts).toMatchObject([
      { receipt_id: id(201), field: 'normalized.location.state', asserted_region: 'MX-MEX' },
    ]);
    expect(
      review.rows.find((r) => r.entity_id === id(7))?.details.source_state_conflicts,
    ).toBeUndefined();
    const firstFingerprint = review.rows[0].details.evidence;
    await db.query(`update venue_sources set payload_hash='hash-new' where venue_id=$1`, [id(1)]);
    await run();
    const latest = await db.query<{ details: { evidence: string }; status: string }>(
      `select details,status from review_queue where entity_id=$1 and review_type='city_link_conflict'`,
      [id(1)],
    );
    expect(latest.rows.filter((r) => r.status === 'pending')).toHaveLength(1);
    expect(latest.rows.find((r) => r.status === 'pending')?.details.evidence).not.toBe(
      firstFingerprint,
    );
    expect(
      (
        await db.query<{ ok: boolean }>(
          `select has_function_privilege('authenticated','api_private.city_link_state_receipt_conflicts(uuid,text)','execute') ok`,
        )
      ).rows[0].ok,
    ).toBe(false);
  } finally {
    await db.close();
  }
}, 30000);
