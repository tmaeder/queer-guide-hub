import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';

const sql = name => readFileSync(new URL('../../supabase/migrations/' + name, import.meta.url), 'utf8');
const eventBody = sql('20261211193750_duplicate_write_identity_guards.sql')
  .match(/CREATE OR REPLACE FUNCTION public\.commit_event_staging_item[\s\S]+?\$function\$\s*;/)[0];
const eventIdentityPatch = sql('20261211194716_duplicate_staging_and_alias_evidence.sql')
  .match(/do \$patch\$[\s\S]+?end \$patch\$;/g)[1];
const batchBody = sql('20261118175042_outxout_atomic_source_batches.sql')
  .match(/create or replace function public\.outxout_commit_batch[\s\S]+?end \$\$;/)[0];
const migration = sql('99991798461219_outxout_event_commit_venue_resolution.sql');

const fixture = `
create schema api_private;
create schema extensions;
create role anon;create role authenticated;create role service_role;
create table countries(id uuid primary key,code text,name text,duplicate_of_id uuid);
create table cities(id uuid primary key,country_id uuid,name text,region_code text,duplicate_of_id uuid);
create table city_aliases(city_id uuid,alias_key text);
create table venues(id uuid primary key,name text,address text,city_id uuid,country_id uuid,
 duplicate_of_id uuid,closed_at timestamptz,closure_status text default 'open',
 review_status text default 'approved',seo_indexable boolean default true,safety_gated boolean default false,
 enrichment_status jsonb default '{}');
create table ingestion_staging(id uuid primary key default gen_random_uuid(),source_name text,
 source_type text,source_entity_id text,target_table text default 'events',raw_data jsonb,normalized_data jsonb,
 enriched_data jsonb,dedup_match_id uuid,dedup_match_table text,dedup_status text default 'unique',
 disposition text default 'pending',target_record_id uuid,ai_confidence_score numeric,
 pipeline_run_id uuid,ai_validation_status text default 'approved',review_status text default 'auto',
 error_message text,created_at timestamptz default now(),updated_at timestamptz,processed_at timestamptz);
create table outxout_sync_entities(source_entity_id text primary key,target_table text,native_id text,staging_id uuid,target_id uuid,normalized jsonb);
create table outxout_sync_changes(run_id uuid,staging_id uuid,target_id uuid,outcome text);
create table events(id uuid primary key default gen_random_uuid(),title text,description text,event_type text,
 start_date timestamptz,end_date timestamptz,venue_id uuid,venue_name text,address text,city text,country text,
 city_id uuid,country_id uuid,state text,postal_code text,latitude numeric,longitude numeric,website text,
 ticket_url text,edition text,timezone text,images text[],data_source text,external_id text,last_synced_at timestamptz,
 last_refreshed_at timestamptz,status text,created_at timestamptz,updated_at timestamptz,duplicate_of_id uuid,
 parent_event_id uuid,festival_id uuid,field_provenance jsonb);
create table event_sources(event_id uuid,source_slug text,source_entity_id text,source_url text,payload jsonb,payload_hash text,
 confidence numeric,is_primary boolean,first_seen_at timestamptz,last_seen_at timestamptz,unique(source_slug,source_entity_id));
create table ingestion_events(staging_id uuid,stage text,old_status text,new_status text,actor text,payload jsonb);
create table festivals(id uuid primary key,listed boolean,merged_into_id uuid);
create table review_queue(entity_type text,entity_id uuid,review_type text,status text,details jsonb);
create function public.city_canonical_key(text) returns text language sql immutable strict as $$select lower(btrim($1))$$;
create function public.normalize_name(text) returns text language sql immutable strict as $$select lower(btrim($1))$$;
create function public.resolve_region_code(text,text) returns text language sql as $$select case when $1='US' and $2='New York' then 'US-NY' when $2='California' then 'US-CA' end$$;
create function public.city_resolve_or_create(p_name text,p_country_id uuid,p_region_hint text,p_lat numeric,p_lng numeric,p_allow_create boolean,
 p_source_slug text,p_actor text,p_requester text,p_requester_ref uuid,p_postal_code text) returns table(city_id uuid,reason text)
 language sql as $$select null::uuid,'create_not_allowed'::text$$;
create function extensions.digest(text,text) returns bytea language sql as $$select decode(md5($1)||md5($1),'hex')$$;
create function public.merge_gap_value(text,text) returns text language sql as $$select coalesce($1,$2)$$;
create function public.merge_gap_normalized(text,jsonb,jsonb) returns jsonb language sql as $$select $2$$;
create function public.merge_gap_write(text,uuid,jsonb) returns void language sql as $$select null::void$$;
create function public.merge_gap_patch(text,jsonb,jsonb) returns jsonb language sql as $$select '{}'::jsonb$$;
create function public.merge_gap_changes(text,jsonb,jsonb) returns jsonb language sql as $$select '{}'::jsonb$$;

-- The event commit's identity cache is an independent subsystem. Capture the
-- exact document supplied to it and resolve only exact same-instant/venue
-- matches in this isolated fixture; production identity logic is tested
-- elsewhere. The actual commit body and both migration patches run unchanged.
create table identity_inputs(kind text,document jsonb);
create function api_private.lock_content_identity(text,jsonb) returns void language sql as $$
 insert into identity_inputs values($1,$2) $$;
create function api_private.resolve_content_identity(text,jsonb) returns uuid language sql as $$
 select id from public.events where $1='event' and events.title=$2->>'title'
  and events.venue_id is not null and events.venue_id=($2->>'venue_id')::uuid
  and events.start_date=($2->>'start_date')::timestamptz limit 1 $$;
`;

const id = n => `00000000-0000-0000-0000-${String(n).padStart(12,'0')}`;
const country = id(1), city = id(2), canonical = id(3), alias = id(4), alternate = id(5), middle = id(7);
const native = id(6), run = id(8);
const address = '37 W 20th St, New York, NY 10011, United States';
const src = 'boxersnycnewyorkcity';
const loc = {city:'New York City',state:'New York',country:'US',address};
const raw = {venue_id:native,venue_slug:src,event_address:address};
const norm = date => ({title:'Boxers Request Live',start_date:`2027-01-${date}T02:00:00Z`,venue_name:'Boxers NYC',event_type:'other',
  location:loc, metadata:{source_venue_slug:src,url:`https://outxout.com/event/boxers-${date}`,date_status:'source_published'}});
async function stage(db,date,override={},rawOverride={},source='outxout') {
  const out = await db.query(`insert into ingestion_staging(source_name,source_entity_id,raw_data,normalized_data,pipeline_run_id)
 values($1,$2,$3,$4,$5) returning id`,[source,`event/boxers-${date}-${source}`,{...raw,...rawOverride},{...norm(date),...override},run]);
  return out.rows[0].id;
}
async function commit(db,staging) {
  const r=await db.query("select * from public.commit_event_staging_item($1,'manual:restore_merged_dates')",[staging]);
  const e=await db.query('select venue_id,start_date,city_id,country_id from events where id=$1',[r.rows[0].event_id]);
  return {...r.rows[0],...e.rows[0]};
}
test('shared commit resolves exact OutXOut identity for both restored and normal distinct dates; holds unsafe associations', async () => {
  const db=new PGlite();
  try {
    await db.exec(fixture);
    await db.exec(eventBody);
    await db.exec(batchBody);
    await db.exec(sql('99991797678537_outxout_venue_mapping_follows_merge.sql'));
    await db.exec(eventIdentityPatch);
    await db.exec(migration);
    // Safe migration retries must not duplicate the inferred path.
    await db.exec(migration);
    await db.query('insert into countries(id,code,name) values($1,$2,$3)',[country,'US','United States']);
    await db.query('insert into cities(id,country_id,name,region_code) values($1,$2,$3,$4)',[city,country,'New York','US-NY']);
    await db.query('insert into city_aliases values($1,$2)',[city,'new york city']);
    await db.query("insert into venues(id,name,address,city_id,country_id,duplicate_of_id) values($1,'Boxers NYC','37 W 20th St (btwn 5th Ave) New York, NY 10011',$2,$3,null),($4,'Boxers NYC',$5,$2,$3,$6),($6,'Boxers',$5,$2,$3,$1),($7,'Venue chosen by reviewer','100 Other Street',$2,$3,null)",[canonical,city,country,alias,address,middle,alternate]);
    await db.query('insert into outxout_sync_entities values($1,$2,$3,null,$4,$5)',[`venue/${src}`,'venues',native,alias,{metadata:{source_native_id:native},location:loc}]);

    const first=await commit(db,await stage(db,'07'));
    const second=await commit(db,await stage(db,'14'));
    assert.equal(first.venue_id,canonical);
    assert.equal(second.venue_id,canonical);
    assert.notEqual(first.event_id,second.event_id);
    assert.notEqual(first.start_date.toISOString(),second.start_date.toISOString());
    assert.equal(first.action,'inserted');
    assert.equal(first.city_id,city);
    const identities=(await db.query("select document from identity_inputs where kind='event'")).rows;
    assert.equal(identities.length,2);
    assert.equal(identities[0].document.venue_id,canonical);
    assert.equal(identities[1].document.venue_id,canonical);
    assert.notEqual(identities[0].document.start_date,identities[1].document.start_date);
    assert.equal((await db.query('select target_id from outxout_sync_entities')).rows[0].target_id,alias);
    assert.equal((await db.query('select count(*)::int n from event_sources')).rows[0].n,2);
    // A later receipt may not change a previously selected venue association.
    await db.query('update events set venue_id=$2 where id=$1',[first.event_id,alternate]);
    const repeat=await stage(db,'07');
    assert.equal((await commit(db,repeat)).venue_id,alternate);

    const explicit=await commit(db,await stage(db,'21',{venue_id:alternate}));
    assert.equal(explicit.venue_id,alternate);

    // Normal wrapper must use the same resolver, including preserving explicit decisions.
    const batch=await stage(db,'28');
    const reviewed=await stage(db,'29',{venue_id:alternate});
    for(const s of [batch,reviewed]) await db.query("insert into outxout_sync_entities values('event/'||$1::text,'events',null,$1::uuid,null,'{}')",[s]);
    assert.deepEqual((await db.query('select public.outxout_commit_batch($1,20) r',[run])).rows[0].r,{committed:2,held:0});
    const result=await db.query('select s.id,e.venue_id from ingestion_staging s join events e on e.id=s.target_record_id where s.id=any($1::uuid[])',[ [batch,reviewed] ]);
    assert.equal(result.rows.find(r=>r.id===batch).venue_id,canonical);
    assert.equal(result.rows.find(r=>r.id===reviewed).venue_id,alternate);
    const negative=async (day,n={},r={},source='outxout')=>assert.equal((await commit(db,await stage(db,day,n,r,source))).venue_id,null);
    await negative('08',{}, {venue_id:id(99)});
    await negative('09',{}, {venue_slug:'different'});
    await negative('10',{location:{...loc,country:'CA'}});
    await negative('11',{location:{...loc,address:'99 Wrong Street'}},{event_address:'99 Wrong Street'});
    await negative('12',{}, {},'other-source');
    await negative('20',{location:{...loc,state:'California'}});
    await db.query('update outxout_sync_entities set target_id=$1 where source_entity_id=$2',[canonical,`venue/${src}`]);
    assert.equal((await commit(db,await stage(db,'22'))).venue_id,canonical);
    await db.query('update outxout_sync_entities set target_id=$1 where source_entity_id=$2',[alias,`venue/${src}`]);
    await db.query("update venues set closure_status='closed' where id=$1",[alias]);
    await negative('23'); // the publisher's mapped alias is closed
    await db.query("update venues set closure_status='open' where id=$1",[alias]);
    await db.query("update venues set closure_status='closed' where id=$1",[canonical]);
    await negative('13');
    await db.query("update venues set closure_status='open',safety_gated=true where id=$1",[canonical]);
    await negative('15');
    await db.query("update venues set safety_gated=false,review_status='pending' where id=$1",[canonical]);
    await negative('16');
    await db.query("update venues set review_status='approved',duplicate_of_id=$2 where id=$1",[canonical,alias]);
    await negative('17'); // alias loop
    await db.query("update venues set duplicate_of_id=null,address='37 W 21st St' where id=$1",[canonical]);
    await negative('18'); // relocated venue
    await db.query("update venues set address=$2 where id=$1",[canonical,address]);
    await db.query("insert into outxout_sync_entities values('venue/conflicting','venues',$1,null,$2,'{}')",[native,alternate]);
    await negative('19'); // same publisher native ID points at conflicting venue

    // Existing wrapper's explicit official-verification hold is not bypassed.
    const unconfirmed=await stage(db,'30',{metadata:{...norm('30').metadata,date_status:'unconfirmed'}});
    assert.deepEqual((await db.query('select public.outxout_commit_batch($1,20) r',[run])).rows[0].r,{committed:0,held:1});
    assert.equal((await db.query('select review_status from ingestion_staging where id=$1',[unconfirmed])).rows[0].review_status,'pending_review');
  } finally {
    await db.close();
  }
});
