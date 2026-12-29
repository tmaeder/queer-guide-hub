import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

const migration = readFileSync(
  resolve('supabase/migrations/99991798573960_gaycities_typed_event_time.sql'),
  'utf8',
);
const id = (n: number) => `ff000000-0000-0000-0000-${String(n).padStart(12, '0')}`;

const fixture = `
create schema api_private;
create role anon;create role authenticated;create role service_role;
create table countries(id uuid primary key,code text,name text,duplicate_of_id uuid);
create table cities(id uuid primary key,country_id uuid,name text,timezone text,duplicate_of_id uuid,shell_status text default 'real',field_provenance jsonb);
create table events(id uuid primary key default gen_random_uuid(),title text,city_id uuid,country_id uuid,timezone text,data_source text,external_id text,start_date timestamptz,end_date timestamptz,duplicate_of_id uuid,status text,created_at timestamptz,updated_at timestamptz,field_provenance jsonb not null default '{}');
create table pipeline_explanations(key text primary key,title text,body text,what_now text,severity text);
create table ingestion_staging(id uuid primary key,source_name text,source_entity_id text,raw_data jsonb,normalized_data jsonb);
create table event_sources(event_id uuid,source_slug text,source_entity_id text,payload jsonb,unique(source_slug,source_entity_id));
create function api_private.resolve_content_identity(text,jsonb) returns uuid language sql stable as $$
 select id from events where title=$2->>'title' and start_date=($2->>'start_date')::timestamptz limit 1 $$;
-- Exact production anchors plus the relevant insert and binding behavior.
create or replace function public.commit_event_staging_item(p_staging_id uuid,p_actor text)
returns jsonb language plpgsql as $$
declare
  v_stage ingestion_staging;
  v_norm jsonb;v_enr jsonb:='{}';v_payload jsonb;
  v_start       TIMESTAMPTZ;
  v_end timestamptz;v_city_id uuid;v_country_id uuid;v_timezone text;
  v_existing_id uuid;v_result_id uuid;v_source_eid text;v_source_slug text;v_title text;
begin
  select * into strict v_stage from ingestion_staging where id=p_staging_id;
  v_norm:=v_stage.normalized_data;
  v_start       := nullif(coalesce(v_norm->>'start_date', v_norm->'dates'->>'start'),'')::timestamptz;
  v_end:=nullif(v_norm->>'end_date','')::timestamptz;
  v_timezone:=v_norm->>'timezone';v_title:=v_norm->>'title';
  v_source_eid:=v_stage.source_entity_id;v_source_slug:=v_stage.source_name;
  select event_id into v_existing_id from event_sources where source_slug=v_source_slug and source_entity_id=v_source_eid;
  select id,country_id into v_city_id,v_country_id from cities where name=v_norm#>>'{location,city}';
  v_payload := jsonb_build_object('raw', v_stage.raw_data, 'normalized', v_norm, 'enriched', v_enr);
  IF v_existing_id IS NULL THEN v_existing_id:=api_private.resolve_content_identity('event',jsonb_build_object('title',v_title,'start_date',v_start)); END IF;
  -- Avoid a second exact Lila occurrence
  IF v_existing_id IS NULL THEN
    insert into events(title,city_id,country_id,timezone,data_source,external_id,start_date,end_date,
      status, created_at, updated_at
    ) VALUES (
      v_title,v_city_id,v_country_id,v_timezone,v_source_slug,v_source_eid,v_start,v_end,
      'active', now(), now()
    ) RETURNING id INTO v_result_id;
  else
    v_result_id:=v_existing_id;
  end if;
  insert into event_sources values(v_result_id,v_source_slug,v_source_eid,v_payload) on conflict do nothing;
  return jsonb_build_object('id',v_result_id);
end $$;
create function api_private.run_data_invariants(p_dry_run boolean default true) returns bigint language plpgsql as $$
declare n bigint;
begin
  select count(*) into n from events where duplicate_of_id is null and end_date < start_date;
  if not p_dry_run then
   update events set end_date=null where duplicate_of_id is null and end_date < start_date;
  end if;
  return n;
end $$;
create function public.event_quality_findings(uuid) returns bigint language sql stable as $$
 with e as(select * from events where id=$1)
 select count(*)
      from e where end_date is not null and end_date < start_date
 $$;
grant usage on schema api_private to service_role;
grant select,insert,update on all tables in schema public to service_role;
revoke all on function public.commit_event_staging_item(uuid,text) from public,anon,authenticated;
grant execute on function public.commit_event_staging_item(uuid,text) to service_role;
insert into countries values('${id(100)}','US','United States',null);
insert into cities(id,country_id,name,timezone) values('${id(101)}','${id(100)}','Chicago','America/Chicago');
`;

type Bound = { raw: string; kind: string; precision: 'day' | 'minute'; local_day: string; wall: string | null; iso: string };
const day = (date: string): Bound => ({ raw: date, kind: 'day', precision: 'day', local_day: date, wall: null, iso: date+'T00:00:00.000Z' });
const clock = (raw: string, iso: string, kind = 'local-clock', wall = raw): Bound => ({
  raw, kind, precision: 'minute', wall, iso, local_day: wall.slice(0,10),
});

function receipt(n: number, start: Bound, end: Bound | null, extra: {
  legacy?: boolean; zone?: string; archive?: Record<string, unknown>; sourceName?: string; sourceId?: string;
  title?: string;
} = {}) {
  const sourceId = extra.sourceId ?? String(n);
  const title = extra.title ?? 'Event ' + n;
  const zone = extra.zone ?? 'America/Chicago';
  const url = 'https://chicago.gaycities.com/events/'+ sourceId +'-example';
  const raw = { url, subdomain: 'chicago', fromWayback: !!extra.archive, archiveCapture: extra.archive ?? null,
    jsonLd: { name: title, startDate: start.raw, endDate: end?.raw ?? null,
      location: { address: { addressLocality: 'Chicago', addressCountry: extra.legacy ? 'United States' : 'US' } },
      ...(extra.legacy ? { _legacyTemplate: true, _legacyDatePrecision: { start: start.precision, end: end?.precision ?? null } } : {}),
    },
  };
  const normalized = { title, start_date: start.iso, end_date: end?.iso ?? null, timezone: zone,
    location: { city: 'Chicago', country: 'US' },
    metadata: { url, source_url: url, gaycities_metro_id: '7', gaycities_time_contract: {
      version: 'gaycities-bound-time:v1', source_id: sourceId, source_url: url, timezone: zone,
      geo: { metro_id: '7', subdomain: 'chicago', city: 'Chicago', country: 'US', country_name: 'United States' },
      start, end, archive: extra.archive ?? null,
    } },
  };
  return { sourceId, sourceName: extra.sourceName ?? 'gaycities', raw, normalized };
}

it('validates typed source clock before identity, persists per-bound precision, holds conflicts, and protects valid mixed bounds', async () => {
  const db = new PGlite();
  try {
    await db.exec(fixture);
    await db.exec(migration);
    await db.exec(migration);
    expect((await db.query('select severity from pipeline_explanations where key=$1',['pipeline-validate:W_GAYCITIES_TIME_CONTRACT_REVIEW'])).rows).toEqual([{severity:'warning'}]);
    const insert = async (n: number, r: ReturnType<typeof receipt>) => {
      await db.query('insert into ingestion_staging values($1,$2,$3,$4,$5)', [
        id(n),r.sourceName,r.sourceId,JSON.stringify(r.raw),JSON.stringify(r.normalized),
      ]);
      return db.query<{value:{id:string}}>('select public.commit_event_staging_item($1,$2) value', [id(n),'test']);
    };
    const row = async (n: number) => (await db.query<{value:Record<string,unknown>}>(
      'select to_jsonb(events) value from events where external_id=$1',[String(n)]
    )).rows[0]?.value;
    const minute = clock('2027-06-12T19:00:00','2027-06-13T00:00:00.000Z');
    const good = receipt(1,minute,day('2027-06-12'));
    // The real commit function is SECURITY INVOKER, called by service_role.
    const grants = await db.query<{anon:boolean;auth:boolean;service:boolean}>(
      "select has_function_privilege('anon','api_private.gaycities_event_time_evidence(text,jsonb,jsonb)','execute') anon,has_function_privilege('authenticated','api_private.gaycities_event_time_evidence(text,jsonb,jsonb)','execute') auth,has_function_privilege('service_role','api_private.gaycities_event_time_evidence(text,jsonb,jsonb)','execute') service",
    );
    expect(grants.rows[0]).toEqual({anon:false,auth:false,service:true});
    await db.exec('set role service_role');
    const result = await insert(1,good);
    await db.exec('reset role');
    const eventId = result.rows[0].value.id;
    expect(await row(1)).toMatchObject({field_provenance:{
      start_date:{precision:'minute',source_id:'1',value:minute.iso},
      end_date:{precision:'day',time_status:'pending',source_local_day:'2027-06-12'},
    }});
    expect((await db.query('select public.event_quality_findings($1)::int n',[eventId])).rows[0]).toEqual({n:0});
    await db.query('select api_private.run_data_invariants(false)');
    expect(await row(1)).toMatchObject({field_provenance:{end_date:{precision:'day'}}});
    expect((await row(1))?.end_date).not.toBeNull();
    const before = await row(1);
    await insert(2,good); // another staging row for exactly the same source occurrence
    expect(await row(1)).toEqual(before);

    await insert(3,receipt(3,day('2027-07-01'),null));
    expect(await row(3)).toMatchObject({field_provenance:{start_date:{precision:'day'}}});
    const midnight=clock('2027-06-12T00:00:00','2027-06-12T05:00:00.000Z');
    await insert(4,receipt(4,midnight,null,{legacy:true}));
    expect(await row(4)).toMatchObject({field_provenance:{start_date:{precision:'minute'}}});
    const offset=clock('2027-06-12T20:00:00Z','2027-06-12T20:00:00.000Z','offset-clock','2027-06-12T15:00:00');
    await insert(5,receipt(5,offset,null));
    expect(await row(5)).toMatchObject({field_provenance:{start_date:{source_bound:offset.raw,value:offset.iso}}});

    await expect(insert(6,receipt(6,midnight,null))).rejects.toThrow('gaycities_naive_midnight_ambiguous');
    await expect(insert(7,receipt(7,clock('2027-03-14T02:30:00','2027-03-14T08:30:00.000Z'),null)))
      .rejects.toThrow('gaycities_wall_clock_ambiguous_or_missing');
    await expect(insert(8,receipt(8,clock('2027-11-07T01:30:00','2027-11-07T06:30:00.000Z'),null)))
      .rejects.toThrow('gaycities_wall_clock_ambiguous_or_missing');
    await expect(insert(9,receipt(9,clock('2027-06-12T19:00:00-06:00','2027-06-13T01:00:00.000Z','offset-clock','2027-06-12T19:00:00'),null)))
      .rejects.toThrow('gaycities_offset_zone_conflict');
    await expect(insert(10,receipt(10,day('2027-07-01'),null,{zone:'Invalid/Zone'})))
      .rejects.toThrow('gaycities_source_geography_missing');
    const mismatch=receipt(11,day('2027-07-01'),null);
    mismatch.raw.jsonLd.location.address.addressCountry='Canada';
    await expect(insert(11,mismatch)).rejects.toThrow('gaycities_source_geography_conflict');
    const spoof=receipt(12,day('2027-07-01'),null);
    spoof.raw.url='https://gaycities.com.example.org/events/12-example';
    await expect(insert(12,spoof)).rejects.toThrow('gaycities_typed_source_evidence_required');
    const collision=receipt(13,minute,day('2027-06-12'),{title:'Event 1'});
    await expect(insert(13,collision)).rejects.toThrow('gaycities_existing_occurrence_requires_review');
    const old=receipt(14,minute,null);
    await db.exec(`insert into events(title,external_id,data_source,start_date,timezone,city_id,country_id,status) values('Old','14','gaycities','2027-06-12T19:00:00Z','America/Chicago','${id(101)}','${id(100)}','active');
      insert into event_sources select id,'gaycities','14','{}' from events where external_id='14';`);
    const oldBefore=await row(14);
    await expect(insert(14,old)).rejects.toThrow('gaycities_existing_occurrence_requires_review');
    expect(await row(14)).toEqual(oldBefore);

    const archiveUrl='https://chicago.gaycities.com/events/15-example';
    const capture={url:'https://web.archive.org/web/20150908181003id_/'+archiveUrl,timestamp:'20150908181003',source_url:archiveUrl,html_sha256:'a'.repeat(64)};
    await insert(15,receipt(15,day('2011-02-19'),null,{archive:capture}));
    expect(await row(15)).toMatchObject({field_provenance:{start_date:{archive_capture:capture}}});
    const wrong=receipt(16,day('2011-02-19'),null,{archive:capture});
    await expect(insert(16,wrong)).rejects.toThrow('gaycities_archive_evidence_missing');

    const edge=receipt(17,day('2027-07-02'),null,{sourceId:'gc-edge-17'});
    delete (edge.normalized.metadata as Partial<typeof edge.normalized.metadata>).gaycities_time_contract;
    await insert(17,edge);
    expect((await db.query<{value:Record<string,unknown>}>('select field_provenance value from events where external_id=$1',['gc-edge-17'])).rows[0].value).toEqual({});
    expect((await db.query('select count(*)::int n from events where external_id in (\'6\',\'7\',\'8\',\'9\',\'10\',\'11\',\'12\',\'13\',\'16\')')).rows[0]).toEqual({n:0});
  } finally {
    await db.close();
  }
});
