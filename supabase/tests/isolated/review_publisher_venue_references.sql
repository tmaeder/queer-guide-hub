\set ON_ERROR_STOP on
begin;
create role anon; create role authenticated; create role service_role;
create schema api_private; create schema auth;
create function auth.uid() returns uuid language sql as $$select null::uuid$$;
create function public.assert_admin_or_internal() returns void language sql as $$select$$;
create function public.city_canonical_key(text) returns text language sql immutable as $$select lower(btrim($1))$$;
create function public.haversine_m(numeric,numeric,numeric,numeric) returns numeric language sql immutable as $$select sqrt(power($1-$3,2)+power($2-$4,2))*100000$$;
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
create function api_private.run_review_automatic_resolution(p_batch integer,p_dry_run boolean) returns jsonb language plpgsql as $$
declare v_limit integer:=p_batch;begin return jsonb_build_object('dry_run',p_dry_run,'base',true);end$$;
\ir ../../migrations/99991797262000_review_publisher_venue_references.sql
\ir ../../migrations/99991797262001_review_venue_reference_bounds.sql
\ir ../../migrations/99991797262002_review_venue_reference_lookup.sql
\ir ../../migrations/99991797262003_review_venue_identity_lookups.sql
\ir ../../migrations/99991797262004_review_venue_city_labels.sql
\ir ../../migrations/99991797262005_review_venue_pending_locks.sql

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
end$$;
select add_venue_fixture(n) from generate_series(1,20)n;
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

do $test$
declare result jsonb; before_state jsonb;
begin
 select jsonb_agg(to_jsonb(e) order by e.id) into before_state from public.events e;
 result:=api_private.reconcile_outxout_event_venues(100,true);
 assert result->>'candidates'='1', 'Identity or refusal guard failed: '||result;
 assert result->>'linked_events'='0';
 assert before_state=(select jsonb_agg(to_jsonb(e) order by e.id) from public.events e), 'Dry run mutated events';
 assert (select count(*) from public.admin_review_repairs)=0;
 assert api_private.reconcile_outxout_event_venues(100,null)->>'dry_run'='true';
 assert api_private.reconcile_outxout_event_venues(0,false)->>'candidates'='0';
 update public.admin_automations set enabled=false where slug='event_venue_link';
 assert api_private.reconcile_outxout_event_venues(100,false)->>'skipped'='paused';
 update public.admin_automations set enabled=true;
 result:=api_private.run_review_automatic_resolution(100,false);
 assert result#>>'{outxout_venue_references,linked_events}'='1', 'Recurring runner not wired';
 assert (select venue_id=fixture_id('venue1') from public.events where id=fixture_id('event1'));
 assert (select field_provenance#>>'{venue_id,human_reviewed}'='false' from public.events where id=fixture_id('event1'));
 assert (select count(*) from public.admin_review_repairs)=3, 'Missing event/finding audit';
 assert (select status='resolved' and resolved_by is null from public.review_queue where entity_id=fixture_id('event1'));
 assert (select status='resolved' and reviewed_at is null and reviewed_by is null from public.event_quality_issues where event_id=fixture_id('event1'));
 assert (select open_issue_codes=array['OTHER_DEFECT'] and issue_codes=array['OTHER_DEFECT'] from public.event_quality_current where event_id=fixture_id('event1'));
 assert (select count(*) from public.events where venue_id is null)=19, 'Refused event was changed';
 assert api_private.reconcile_outxout_event_venues(100,false)->>'linked_events'='0', 'Repair not idempotent';
 assert not has_function_privilege('anon','api_private.reconcile_outxout_event_venues(integer,boolean)','execute');
 assert not has_function_privilege('authenticated','api_private.reconcile_outxout_event_venues(integer,boolean)','execute');
 raise notice 'Publisher venue references: dry run, recurring repair, idempotence, 19 refusal cases and ACLs passed';
end $test$;
rollback;
