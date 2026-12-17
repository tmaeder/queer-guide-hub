\set ON_ERROR_STOP on
begin;
create role anon; create role authenticated; create role service_role;
create schema api_private; create schema auth;
create function auth.uid() returns uuid language sql as $$select null::uuid$$;
create function public.assert_admin_or_internal() returns void language sql as $$select$$;
create function public.city_canonical_key(text) returns text language sql immutable as $$select lower(btrim($1))$$;
create function public.haversine_m(numeric,numeric,numeric,numeric) returns numeric language sql immutable as $$select sqrt(power($1-$3,2)+power($2-$4,2))*100000$$;
create function public.geo_country_at(numeric,numeric) returns table(iso_a2 text) language sql as $$select case when $1>=39 then 'CA' else 'US' end$$;
create table public.admin_automations(slug text primary key,enabled boolean);
insert into public.admin_automations values('review_automatic_resolution',true),('event_venue_link',true);
create table public.cities(id uuid primary key,country_id uuid,name text,duplicate_of_id uuid);
create table public.countries(id uuid primary key,code text);
create table public.venues(id uuid primary key,name text,address text,city_id uuid,country_id uuid,latitude numeric,longitude numeric,duplicate_of_id uuid,closed_at timestamptz);
create table public.events(id uuid primary key,title text,venue_name text,address text,start_date timestamptz,city_id uuid,country_id uuid,
 data_source text,external_id text,venue_id uuid,duplicate_of_id uuid,is_public boolean,safety_gated boolean,status text,
 latitude numeric,longitude numeric,field_provenance jsonb,updated_at timestamptz);
create table public.event_sources(id uuid primary key,event_id uuid,source_slug text,source_entity_id text,source_url text,payload jsonb,payload_hash text);
create table public.venue_sources(id uuid primary key,venue_id uuid,source_slug text,source_entity_id text,source_url text,payload jsonb,payload_hash text);
create table public.content_revisions(source_table text,source_id uuid,actor_kind text,changed_fields text[]);
create table public.review_queue(id uuid primary key,entity_type text,entity_id uuid,review_type text,status text,resolved_by uuid,resolved_at timestamptz,details jsonb);
create table public.event_quality_issues(id uuid primary key,event_id uuid,issue_code text,status text,reviewed_by uuid,reviewed_at timestamptz,resolved_at timestamptz,resolution text,evidence jsonb);
create table public.event_quality_current(event_id uuid primary key,issue_codes text[],open_issue_codes text[]);
create table public.admin_review_repairs(entity_type text,entity_id uuid,reason text,previous_value jsonb,next_value jsonb);
create table public.admin_review_cases(id uuid primary key,family text,item jsonb,members jsonb,active boolean default true,updated_at timestamptz);
create function public.admin_review_item(p_queue text,p_id uuid) returns jsonb language plpgsql as $$
begin
 if p_queue='general-review' then return (select to_jsonb(q) from public.review_queue q where id=p_id and status='pending');end if;
 if p_queue='event-quality' then return (select to_jsonb(i) from public.event_quality_issues i where id=p_id and status='open');end if;
 return '{"still_open":true}'::jsonb;
end$$;
create function api_private.run_review_automatic_resolution(p_batch integer,p_dry_run boolean) returns jsonb language plpgsql as $$
declare v_limit integer:=p_batch;begin return jsonb_build_object('dry_run',p_dry_run,'base',true);end$$;
\ir ../../migrations/99991797262000_review_publisher_venue_references.sql
\ir ../../migrations/99991797262001_review_venue_reference_bounds.sql
\ir ../../migrations/99991797262002_review_venue_reference_lookup.sql
\ir ../../migrations/99991797262003_review_venue_identity_lookups.sql
\ir ../../migrations/99991797262004_review_venue_city_labels.sql
\ir ../../migrations/99991797262005_review_venue_pending_locks.sql
\ir ../../migrations/99991797262006_review_venue_publisher_labels.sql
\ir ../../migrations/99991797262007_review_venue_centroid_repairs.sql
\ir ../../migrations/99991797262008_review_venue_pin_check_bounds.sql
\ir ../../migrations/99991797262009_review_completed_venue_cases.sql
\ir ../../migrations/99991797262010_review_venue_automation_batch.sql

create function public.fixture_id(text) returns uuid language sql immutable as $$select md5($1)::uuid$$;
insert into public.countries values(fixture_id('country'),'US');
insert into public.cities values(fixture_id('city'),fixture_id('country'),'Washington, D.C.',null);
create function public.add_venue_fixture(n integer) returns void language plpgsql as $$
declare eid uuid:=fixture_id('event'||n);vid uuid:=fixture_id('venue'||n);publisher_id uuid:=fixture_id('publisher'||n);
begin
 insert into public.venues values(vid,'Kiki','915 U St NW',fixture_id('city'),fixture_id('country'),38,-77,null,null);
 insert into public.events values(eid,'Event '||n,'Kiki, Washington D.C','915 U St NW, Washington, DC 20001, United States',
  '2027-01-01T03:00Z',fixture_id('city'),fixture_id('country'),'outxout','event/event-'||n,null,null,true,false,'active',null,null,'{}',now());
 insert into public.event_sources values(fixture_id('event-source'||n),eid,'outxout','event/event-'||n,'https://outxout.com/event/event-'||n,
  jsonb_build_object('raw',jsonb_build_object('venue_id',publisher_id,'venue_slug','kiki-'||n,'venue_name','Kiki, Washington D.C',
   'event_display_name','Event '||n,'start_date','2027-01-01T03:00Z','event_address','915 U St NW, Washington, DC 20001, United States'),
   'normalized',jsonb_build_object('sourceId','event/event-'||n,'title','Event '||n,'venue_name','Kiki, Washington D.C',
    'start_date','2027-01-01T03:00Z','metadata',jsonb_build_object('source_venue_slug','kiki-'||n),
    'location',jsonb_build_object('city','Washington D.C.','country','US','address','915 U St NW, Washington, DC 20001, United States'))),repeat('a',64));
 insert into public.venue_sources values(fixture_id('venue-source'||n),vid,'outxout','venue/kiki-'||n,'https://outxout.com/venue/kiki-'||n,
  jsonb_build_object('normalized',jsonb_build_object('metadata',jsonb_build_object('source_native_id',publisher_id),
   'location',jsonb_build_object('city','Washington D.C.','country','US','address','915 U St NW, Washington, DC 20001, United States'))),repeat('b',64));
 insert into public.review_queue values(fixture_id('review'||n),'event',eid,'venue_link_candidate','pending',null,null,'{}');
 insert into public.event_quality_issues values(fixture_id('issue'||n),eid,'NAMED_VENUE_UNLINKED','open',null,null,null,null,'{}');
 insert into public.event_quality_current values(eid,array['NAMED_VENUE_UNLINKED','OTHER_DEFECT'],array['NAMED_VENUE_UNLINKED','OTHER_DEFECT']);
 insert into public.admin_review_cases values(fixture_id('case'||n),'venue',
  jsonb_build_object('entity_table','events','entity_id',eid),jsonb_build_array(
   jsonb_build_object('id',fixture_id('review'||n),'queue_type','general-review','meta',jsonb_build_object('review_type','venue_link_candidate')),
   jsonb_build_object('id',fixture_id('issue'||n),'queue_type','event-quality','meta',jsonb_build_object('issue_code','NAMED_VENUE_UNLINKED'))),true,now());
end$$;
select add_venue_fixture(n) from generate_series(1,20)n;
select add_venue_fixture(21);
update public.events set venue_name='Kiki' where id=fixture_id('event21');
update public.event_sources set payload=jsonb_set(jsonb_set(payload,'{normalized,venue_name}','"Kiki"'),
 '{raw,venue_name}','"Kiki, Washington D.C."') where event_id=fixture_id('event21');
select add_venue_fixture(22);
update public.event_sources set payload=jsonb_set(payload,'{raw,venue_name}','"Unrelated venue, Washington D.C."') where event_id=fixture_id('event22');
select add_venue_fixture(n) from generate_series(23,25)n;
update public.events set latitude=38.01,longitude=-77,field_provenance=
 '{"latitude":{"source":"derived:city_centroid","value":38.01},"longitude":{"source":"derived:city_centroid","value":-77}}'
 where id in(fixture_id('event23'),fixture_id('event24'),fixture_id('event25'));
update public.events set latitude=38.02 where id=fixture_id('event24');
insert into public.content_revisions values('events',fixture_id('event25'),'human',array['latitude']);
select add_venue_fixture(26);
update public.venues set latitude=40 where id=fixture_id('venue26');
update public.events set latitude=40.01,longitude=-77,field_provenance=
 '{"latitude":{"source":"derived:city_centroid","value":40.01},"longitude":{"source":"derived:city_centroid","value":-77}}'
 where id=fixture_id('event26');
insert into public.admin_review_cases select fixture_id('mixed-case'),family,item,members||
 '[{"id":"00000000-0000-0000-0000-000000000001","queue_type":"event-quality","meta":{"issue_code":"OTHER_DEFECT"}}]'::jsonb,true,now()
 from public.admin_review_cases where id=fixture_id('case1');
insert into public.admin_review_cases values(fixture_id('empty-case'),'venue',
 jsonb_build_object('entity_table','events','entity_id',fixture_id('event1')),'[]',true,now());
update public.event_sources set payload=jsonb_set(payload,'{raw,venue_id}',to_jsonb(fixture_id('wrong-publisher')::text)) where event_id=fixture_id('event2');
update public.events set start_date='2027-01-02T03:00Z' where id=fixture_id('event3');
update public.venues set city_id=fixture_id('different-city') where id=fixture_id('venue4');
update public.venues set country_id=fixture_id('different-country') where id=fixture_id('venue5');
update public.events set address='913 U St NW, Washington, DC 20001, United States' where id=fixture_id('event6');
update public.events set field_provenance='{"venue_id":{"source":"human"}}' where id=fixture_id('event7');
insert into public.content_revisions values('events',fixture_id('event8'),'human',array['venue_id']);
update public.review_queue set details='{"manual_hold":true}' where entity_id=fixture_id('event9');
update public.event_quality_issues set reviewed_by=fixture_id('human') where event_id=fixture_id('event10');
update public.events set safety_gated=true where id=fixture_id('event11');
insert into public.venue_sources select fixture_id('duplicate-source'),venue_id,source_slug,source_entity_id,source_url,payload,payload_hash from public.venue_sources where venue_id=fixture_id('venue12');
update public.event_sources set source_url='https://unrelated.example/event' where event_id=fixture_id('event13');
update public.venues set closed_at=now() where id=fixture_id('venue14');
update public.events set latitude=45,longitude=-77 where id=fixture_id('event15');
update public.event_sources set payload=jsonb_set(payload,'{normalized,sourceId}','"event/wrong"') where event_id=fixture_id('event16');
update public.review_queue set resolved_by=fixture_id('human'),status='rejected' where entity_id=fixture_id('event17');
insert into public.events select fixture_id('canonical-collision'),title,venue_name,address,start_date,city_id,country_id,data_source,'collision',fixture_id('venue18'),null,true,false,'active',null,null,'{}',now() from public.events where id=fixture_id('event18');
update public.event_sources set payload=jsonb_set(payload,'{normalized,location,city}','"Philadelphia"') where event_id=fixture_id('event19');
update public.event_sources set payload=jsonb_set(payload,'{normalized,title}','"Different event"') where event_id=fixture_id('event20');

alter table public.cities add column latitude numeric,add column longitude numeric;
alter table public.events add column city text,add column state text,add column country text,add column review_status text;
\ir ../../migrations/99991797492395_review_outxout_municipality_venues.sql

do $test$
declare result jsonb; before_state jsonb;
begin
 select jsonb_agg(to_jsonb(e) order by e.id) into before_state from public.events e;
 result:=api_private.reconcile_outxout_event_venues(100,true);
 assert result->>'candidates'='3', 'Identity or refusal guard failed: '||result::text;
 assert result->>'linked_events'='0';
 assert before_state=(select jsonb_agg(to_jsonb(e) order by e.id) from public.events e), 'Dry run mutated events';
 assert (select count(*) from public.admin_review_repairs)=0;
 assert api_private.reconcile_outxout_event_venues(100,null)->>'dry_run'='true';
 assert api_private.reconcile_outxout_event_venues(0,false)->>'candidates'='0';
 assert api_private.reconcile_outxout_event_venues(1,true)->>'candidates'='1', 'Batch cap ignored';
 update public.admin_automations set enabled=false where slug='event_venue_link';
 assert api_private.reconcile_outxout_event_venues(100,false)->>'skipped'='paused';
 update public.admin_automations set enabled=true;
 result:=api_private.run_review_automatic_resolution(100,false);
 assert result#>>'{outxout_venue_references,linked_events}'='3', 'Recurring runner not wired';
 assert (select venue_id=fixture_id('venue1') from public.events where id=fixture_id('event1'));
 assert (select field_provenance#>>'{venue_id,human_reviewed}'='false' from public.events where id=fixture_id('event1'));
 assert (select count(*) from public.admin_review_repairs where reason='publisher_venue_reference_outxout:v1')=9, 'Missing event/finding audit';
 assert (select count(*) from public.admin_review_cases where not active)=3, 'Resolved cases stay stuck';
 assert (select active from public.admin_review_cases where id=fixture_id('mixed-case')), 'Unrelated finding hidden';
 assert (select active from public.admin_review_cases where id=fixture_id('empty-case')), 'Empty case closed without evidence';
 assert api_private.reconcile_completed_venue_review_cases(array[fixture_id('event1')])=0, 'Case reconciliation not idempotent';
 assert (select latitude=38 and longitude=-77 and field_provenance#>>'{latitude,previous_value}'='38.01'
  from public.events where id=fixture_id('event23')), 'Recorded centroid not repaired/audited';
 assert (select status='resolved' and resolved_by is null from public.review_queue where entity_id=fixture_id('event1'));
 assert (select status='resolved' and reviewed_at is null and reviewed_by is null from public.event_quality_issues where event_id=fixture_id('event1'));
 assert (select open_issue_codes=array['OTHER_DEFECT'] and issue_codes=array['OTHER_DEFECT'] from public.event_quality_current where event_id=fixture_id('event1'));
 assert (select count(*) from public.events where venue_id is null)=23, 'Refused event was changed';
 assert api_private.reconcile_outxout_event_venues(100,false)->>'linked_events'='0', 'Repair not idempotent';
 assert not has_function_privilege('anon','api_private.reconcile_outxout_event_venues(integer,boolean)','execute');
 assert not has_function_privilege('authenticated','api_private.reconcile_outxout_event_venues(integer,boolean)','execute');
 raise notice 'Publisher venue references: dry run, recurring repair, city suffix, centroid repair, batch cap, idempotence, 23 refusal cases and ACLs passed';
end $test$;

insert into public.cities values
 (fixture_id('metro'),fixture_id('country'),'Los Angeles',null,34,-118.2),
 (fixture_id('municipality'),fixture_id('country'),'Redondo Beach',null,33.81,-118.38);
select add_venue_fixture(n) from generate_series(30,35) n;
update public.venues set name='Artesia Bar',address='1995 Artesia Blvd., Redondo Beach, California, 90278',
 city_id=fixture_id('municipality'),latitude=33.81,longitude=-118.38 where id=fixture_id('venue30');
update public.venue_sources set source_entity_id='venue/artesiabarlosangeles',
 source_url='https://outxout.com/venue/artesiabarlosangeles',payload='{"normalized":{"metadata":{"source_native_id":"e1a91bc9-d7fd-43ea-80f4-ec62b5422dba"},
 "location":{"city":"Los Angeles","country":"US","address":"1995 Artesia Blvd, Redondo Beach, CA 90278, United States"}}}'
 where venue_id=fixture_id('venue30');
update public.events set venue_name='Artesia Bar',address='1995 Artesia Blvd, Redondo Beach, CA 90278, United States',
 city_id=fixture_id('metro'),city='Los Angeles',state='CA',country='US',review_status='approved',latitude=34,longitude=-118.2,
 field_provenance='{"latitude":{"source":"derived:city_centroid","value":34},"longitude":{"source":"derived:city_centroid","value":-118.2}}'
 where id in(select fixture_id('event'||n) from generate_series(30,35) n);
update public.event_sources es set payload=jsonb_build_object(
 'raw',jsonb_build_object('venue_id','e1a91bc9-d7fd-43ea-80f4-ec62b5422dba','venue_slug','artesiabarlosangeles',
  'venue_name',e.venue_name,'event_display_name',e.title,'start_date',e.start_date,'event_address',e.address),
 'normalized',jsonb_build_object('sourceId',e.external_id,'title',e.title,'venue_name',e.venue_name,'start_date',e.start_date,
  'metadata',jsonb_build_object('source_venue_slug','artesiabarlosangeles'),'location',
  jsonb_build_object('city','Los Angeles','country','US','address',e.address)))
 from public.events e where es.event_id=e.id and e.city_id=fixture_id('metro');
insert into public.content_revisions values('events',fixture_id('event31'),'human',array['state']);
update public.events set review_status='pending' where id=fixture_id('event32');
update public.events set field_provenance=jsonb_set(field_provenance,'{latitude,value}','34.1') where id=fixture_id('event33');
update public.events set address='1997 Artesia Blvd, Redondo Beach, CA 90278, United States' where id=fixture_id('event34');
update public.review_queue set details='{"manual_hold":true}' where entity_id=fixture_id('event35');
do $municipality$
declare result jsonb; captures jsonb;
begin
 select jsonb_agg(to_jsonb(es) order by es.id) into captures from public.event_sources es;
 result:=api_private.reconcile_outxout_event_venues(100,true);
 assert result->'event_ids'=jsonb_build_array(fixture_id('event30')), 'Unsafe municipality candidate: '||result::text;
 result:=api_private.run_review_automatic_resolution(100,false);
 assert result#>>'{outxout_venue_references,linked_events}'='1', 'Municipality did not resolve: '||result::text;
 assert (select venue_id=fixture_id('venue30') and city_id=fixture_id('municipality') and city='Redondo Beach'
  and (latitude,longitude)=(33.81,-118.38) and review_status='approved'
  and field_provenance#>>'{city_id,evidence_url}'='https://www.artesiabar.com/'
  from public.events where id=fixture_id('event30'));
 assert (select not active from public.admin_review_cases where id=fixture_id('case30'));
 assert (select count(*)=5 from public.events where id in(select fixture_id('event'||n) from generate_series(31,35) n)
  and venue_id is null and city_id=fixture_id('metro'));
 assert captures=(select jsonb_agg(to_jsonb(es) order by es.id) from public.event_sources es), 'Publisher evidence changed';
 assert api_private.reconcile_outxout_event_venues(100,false)->>'linked_events'='0';
 raise notice 'Verified municipality repair requires exact venue ID, street, centroid provenance, publication and no human holds';
end $municipality$;

alter table public.admin_automations add column name text,add column description text,add column managed_by text,
 add column trigger jsonb,add column schedule text,add column action jsonb,add column lifecycle_state text;
alter table public.events add column location_kind text default 'venue',add column landmark_id uuid,
 add column seo_indexable boolean default true,add column parent_event_id uuid,add column website text,add column geo_linked_at timestamptz;
alter table public.cities add column shell_status text default 'real';
alter table public.venues add column closure_status text default 'open',add column review_status text default 'approved',
 add column seo_indexable boolean default true,add column safety_gated boolean default false;
alter table public.event_sources add column is_primary boolean default true;
alter table public.event_quality_issues add column detector text default 'event-quality-scan';
alter table public.admin_review_cases add column case_key text,add column fingerprint text default 'current';
create table public.admin_review_automation_jobs(case_id uuid primary key,fingerprint text,status text,review_block_reason text);
create table public.admin_review_research_jobs(case_id uuid,status text,lease_expires_at timestamptz);
create schema cron;
create function cron.schedule(text,text,text) returns bigint language sql as $$select 1::bigint$$;
create function public.admin_automation_effective_command(text,text) returns text language sql as $$select $2$$;
create function api_private.try_lock_review_case(uuid) returns boolean language sql as $$select pg_try_advisory_xact_lock(hashtext($1::text))$$;
create function public.dedup_despace(text) returns text language sql as $$select regexp_replace(lower($1),'[^[:alnum:]]','','g')$$;
create function public.extract_website_domain(text) returns text language sql as $$select split_part(split_part($1,'://',2),'/',1)$$;
create function api_private.jev_venue_candidate_ids(uuid) returns table(id uuid) language sql as $$select null::uuid where false$$;
create function api_private.jev_venue_automation_allowed(uuid) returns boolean language sql as $$select not exists(
 select 1 from public.review_queue where entity_id=$1 and status='pending' and (resolved_by is not null or details ? 'manual_hold'))$$;
create function api_private.event_source_confirms_ticketmaster_location(uuid,text,text,text,text) returns boolean language sql as $$select false$$;
create function public.event_quality_findings(uuid) returns table(issue_code text) language sql as $$
 select 'NAMED_VENUE_UNLINKED'::text from public.events e where e.id=$1 and e.venue_id is null
 and not api_private.event_source_confirms_ticketmaster_location(e.id,e.data_source,e.external_id,e.venue_name,e.address)$$;
create function public.reconcile_event_venue_link_reviews() returns void language plpgsql as $$
declare v_event public.events;
begin
 for v_event in select * from public.events loop
  IF v_event.venue_id is not null OR api_private.event_source_confirms_ticketmaster_location(v_event.id,v_event.data_source,v_event.external_id,v_event.venue_name,v_event.address)
  THEN CONTINUE;END IF;
 end loop;
end$$;
\ir ../../migrations/99991797550004_review_confirmed_venue_aliases.sql

select add_venue_fixture(n) from generate_series(41,49) n;
update public.events set review_status='approved',country='US' where id in(select fixture_id('event'||n) from generate_series(41,49)n);
update public.event_sources set payload=jsonb_set(jsonb_set(payload,'{normalized,sourceName}','"outxout"'),
 '{normalized,location,city}','"Washington, D.C."')
 where event_id in(select fixture_id('event'||n) from generate_series(41,49)n);
delete from public.venues where id in(select fixture_id('venue'||n) from generate_series(41,48)n);
delete from public.venue_sources where venue_id in(select fixture_id('venue'||n) from generate_series(41,49)n);
update public.events set address='41 Fixture Avenue' where id in(select fixture_id('event'||n) from generate_series(41,48)n);
update public.event_sources set payload=jsonb_set(jsonb_set(payload,'{normalized,location,address}','"41 Fixture Avenue"'),
 '{raw,event_address}','"41 Fixture Avenue"') where event_id in(select fixture_id('event'||n) from generate_series(41,48)n);
update public.events set address='42 Fixture Avenue' where id=fixture_id('event42');
update public.review_queue set details='{"manual_hold":true}' where entity_id=fixture_id('event43');
update public.events set safety_gated=true where id=fixture_id('event44');
update public.event_sources set payload=jsonb_set(payload,'{normalized,location,city}','"Philadelphia"') where event_id=fixture_id('event45');
update public.events set start_date='2027-01-02T03:00Z' where id=fixture_id('event46');
update public.events set is_public=false where id=fixture_id('event47');
insert into public.content_revisions values('events',fixture_id('event48'),'human',array['address']);
update public.admin_review_cases set case_key='venue:'||(item->>'entity_id'),item=item||'{"risk":"integrity"}'::jsonb,
 members=(select jsonb_agg(m||jsonb_build_object('entity_id',item->>'entity_id')) from jsonb_array_elements(members)m)
 where id in(select fixture_id('case'||n) from generate_series(41,49)n);
insert into public.admin_review_automation_jobs select fixture_id('case'||n),'current','blocked','missing_action_candidate' from generate_series(41,49)n;

do $publisher_address$
declare result jsonb;original jsonb;
begin
 select to_jsonb(e) into original from public.events e where e.id=fixture_id('event41');
 assert api_private.publisher_confirmed_event_address(fixture_id('event41')) is not null;
 assert not exists(select 1 from public.event_quality_findings(fixture_id('event41')));
 assert not exists(select 1 from generate_series(42,49) n where api_private.publisher_confirmed_event_address(fixture_id('event'||n)) is not null);
 result:=api_private.reconcile_publisher_confirmed_venue_cases(12,true);
 assert result->>'confirmed_addresses'='1' and result->>'cases_closed'='0',result::text;
 assert not exists(select 1 from public.admin_review_repairs where reason='publisher_confirmed_event_location:v1');
 result:=api_private.reconcile_publisher_confirmed_venue_cases(12,false);
 assert result->>'confirmed_addresses'='1' and result->>'cases_closed'='1',result::text;
 assert (select to_jsonb(e)=original from public.events e where e.id=fixture_id('event41'));
 assert (select count(*)=2 from public.admin_review_repairs where reason='publisher_confirmed_event_location:v1');
 assert (select count(*)=8 from public.admin_review_cases where active and id in(select fixture_id('case'||n) from generate_series(42,49)n));
 assert api_private.reconcile_publisher_confirmed_venue_cases(12,false)->>'confirmed_addresses'='0';
 update public.event_sources set payload=jsonb_set(payload,'{raw,event_address}','"42 Fixture Avenue"') where event_id=fixture_id('event41');
 assert exists(select 1 from public.event_quality_findings(fixture_id('event41'))),'Changed publisher address did not restore the finding';
 assert not has_function_privilege('authenticated','api_private.reconcile_publisher_confirmed_venue_cases(integer,boolean)','execute');
 raise notice 'Publisher-confirmed addresses resolve only exact unheld cases, preserve event facts, and reopen on changed evidence';
end $publisher_address$;

create function api_private.fixture_venue_geo_timestamp() returns trigger language plpgsql as $$
begin
 new.geo_linked_at:=now();
 new.field_provenance:=coalesce(new.field_provenance,'{}')||jsonb_build_object('country_id',jsonb_build_object(
  'source','venue','source_ref',new.venue_id,'imported_at',now(),'method','foreign_key_derivation'));
 return new;
end$$;
create trigger fixture_venue_geo_timestamp before update of venue_id on public.events
 for each row when(old.venue_id is distinct from new.venue_id) execute function api_private.fixture_venue_geo_timestamp();
select add_venue_fixture(50);
insert into public.venues(id,name,address,city_id,country_id) values
 ('3fcf0e80-008e-4255-97cb-e24b029ec833','Hamburger Mary''s','8288 Santa Monica Boulevard',fixture_id('city'),fixture_id('country'));
update public.events set title='Ticketmaster fixture',data_source='ticketmaster',external_id='fixture-event-50',country='US',
 review_status='approved',venue_name='Hamburger Mary''s - West Hollywood',address='8288 Santa Monica Boulevard' where id=fixture_id('event50');
update public.event_sources set source_slug='ticketmaster',source_entity_id='fixture-event-50',payload='{
 "normalized":{"sourceId":"fixture-event-50","title":"Ticketmaster fixture","venue_name":"Hamburger Mary''s - West Hollywood","dates":{"start":"2027-01-01T03:00Z"}},
 "raw":{"id":"fixture-event-50","dates":{"start":{"dateTime":"2027-01-01T03:00Z"}},"_embedded":{"venues":[{
  "name":"Hamburger Mary''s - West Hollywood","address":{"line1":"8288 Santa Monica Boulevard"},"country":{"countryCode":"US"}}]}}
}' where event_id=fixture_id('event50');
update public.admin_review_cases set case_key='venue:'||(item->>'entity_id'),item=item||'{"risk":"integrity"}'::jsonb,
 members=(select jsonb_agg(m||jsonb_build_object('entity_id',item->>'entity_id')) from jsonb_array_elements(members)m)
 where id=fixture_id('case50');
insert into public.admin_review_automation_jobs values(fixture_id('case50'),'current','blocked','missing_action_candidate');
do $venue_alias$
declare result jsonb;original jsonb;
begin
 select to_jsonb(e) into original from public.events e where e.id=fixture_id('event50');
 update public.event_sources set payload=jsonb_set(payload,'{raw,dates,start,dateTime}','"2027-01-02T03:00Z"') where event_id=fixture_id('event50');
 assert api_private.reconcile_publisher_confirmed_venue_cases(12,true)->>'confirmed_links'='0';
 update public.event_sources set payload=jsonb_set(payload,'{raw,dates,start,dateTime}','"2027-01-01T03:00Z"') where event_id=fixture_id('event50');
 update public.venues set safety_gated=true where id='3fcf0e80-008e-4255-97cb-e24b029ec833';
 assert api_private.reconcile_publisher_confirmed_venue_cases(12,true)->>'confirmed_links'='0';
 update public.venues set safety_gated=false where id='3fcf0e80-008e-4255-97cb-e24b029ec833';
 update public.events set field_provenance='{"country_id":{"source":"human"}}' where id=fixture_id('event50');
 assert api_private.reconcile_publisher_confirmed_venue_cases(12,true)->>'confirmed_links'='0';
 update public.events set field_provenance='{}' where id=fixture_id('event50');
 result:=api_private.reconcile_publisher_confirmed_venue_cases(12,false);
 assert result->>'confirmed_links'='1' and result->>'cases_closed'='1',result::text;
 assert (select venue_id='3fcf0e80-008e-4255-97cb-e24b029ec833' and geo_linked_at=now()
  and field_provenance#>>'{country_id,source_ref}'=venue_id::text and
  to_jsonb(e)-array['venue_id','updated_at','field_provenance','geo_linked_at']=original-array['venue_id','updated_at','field_provenance','geo_linked_at']
  from public.events e where e.id=fixture_id('event50'));
 raise notice 'Publisher venue aliases require the original dated capture and a currently eligible canonical venue';
end $venue_alias$;
rollback;
