create schema api_private;
create schema extensions;
create extension pgcrypto with schema extensions;
create role anon; create role authenticated; create role service_role;
create function normalize_name(text) returns text language sql immutable as
 $$select lower(regexp_replace(coalesce($1,''),'[^[:alnum:]]','','g'))$$;
create function org_normalize_domain(text) returns text language sql immutable as
 $$select lower(regexp_replace(coalesce($1,''),'^https?://(www\.)?','','i'))$$;
create function generate_slug(text) returns text language sql immutable as
 $$select lower(regexp_replace($1,'[^[:alnum:]]+','-','g'))$$;
create table venues(id uuid primary key,name text,category text,city text,country text,
 city_id uuid,country_id uuid,address text,description text,website text,email text,phone text,
 logo_url text,images text[],tags text[],target_groups text[],safety_gated boolean default false,
 organization_id uuid,duplicate_of_id uuid,closed_at timestamptz,created_at timestamptz default now(),
 review_status text default 'approved',seo_indexable boolean default true,needs_attention boolean default false,
 enrichment_status jsonb default '{}');
create table organizations(id uuid primary key,name text,slug text,roles text[],status text default 'active',
 website text,website_domain text,city_id uuid,country_id uuid,description text,email text,phone text,
 logo_url text,images text[],tags text[],target_groups text[],safety_gated boolean default false,
 primary_venue_id uuid,duplicate_of_id uuid,field_provenance jsonb default '{}',updated_at timestamptz default now());
create table venue_sources(id uuid primary key,venue_id uuid,source_slug text,source_entity_id text,source_url text,payload jsonb);
create table event_sources(event_id uuid,source_slug text,source_entity_id text);
create table events(id uuid primary key,title text,venue_id uuid,venue_name text,city text,country text,
 start_date timestamptz,end_date timestamptz,organizer_id uuid,enrichment_status jsonb default '{}');
create table ingestion_staging(id uuid primary key,source_name text,source_entity_id text,target_table text,entity_type text,
 raw_data jsonb,normalized_data jsonb,payload_hash text,target_record_id uuid,dedup_match_id uuid,dedup_match_table text,
 disposition text,review_status text,ai_validation_status text,enriched_data jsonb,updated_at timestamptz default now(),error_message text);
create unique index staging_source_payload on ingestion_staging(source_name,source_entity_id,payload_hash);
create table fixture(n int,v uuid,o uuid,old_venue jsonb,old_org jsonb);
insert into fixture select n,md5('v'||n)::uuid,md5('o'||n)::uuid,null,null from generate_series(1,14)n;
insert into venues(id,name,category,city,country,city_id,country_id,address,description,organization_id)
 select v,case n when 3 then 'Rainbow Community Centre' when 4 then 'Foundation Room' when 5 then 'Buttons'
 when 6 then 'Real Club' when 14 then 'Party Producer' else 'Rainbow Association '||n end,
 case when n in(4,5,6,14)then 'club' else 'community_center' end,'Berlin','DE',md5('Berlin')::uuid,md5('DE')::uuid,
 case when n in(3,4,6,8)then '12 Main Street' else 'Berlin' end,
 case when n=5 then 'Beloved queer techno party series at about blank.'
 when n=6 then 'Busy gay club with a recurring monthly party.' when n=14 then 'Berlin-based LGBTQ+ events production company running parties at rotating venues.' end,
 case when n in(1,5,10)then o end from fixture;
update venues set safety_gated=true,email='private@example.org' where id=(select v from fixture where n=2);
update venues set enrichment_status='{"nonvenue_candidate":{"status":"rejected"}}' where id=(select v from fixture where n=12);
update venues set review_status='archived',enrichment_status='{"nonvenue_candidate":{"status":"confirmed"}}' where id=(select v from fixture where n=13);
insert into organizations(id,name,roles,primary_venue_id,city_id,country_id,field_provenance)
 select o,'Identity '||n,array['venue','support'],v,md5('Berlin')::uuid,
 case when n=11 then md5('FR')::uuid else md5('DE')::uuid end,
 case when n in(9,11)then jsonb_build_object('gayout',jsonb_build_object('source_id','/europe/germany/berlin/organizations/org-'||n)) else '{}'::jsonb end
 from fixture where n in(1,5,9,10,11);
insert into organizations(id,name,roles,city_id,country_id,field_provenance)
 select md5('other-owner')::uuid,'Conflicting identity',array['community'],md5('Berlin')::uuid,md5('DE')::uuid,
 jsonb_build_object('gayout',jsonb_build_object('source_id','/europe/germany/berlin/organizations/org-10'));
insert into venue_sources
 select md5('s'||f.n)::uuid,v,case when n in(5,6,14)then 'lavenderatlas' else 'gayout' end,
 case when n in(5,6,14)then md5('s'||f.n)::text else '/europe/germany/berlin/'||case when n=4 then 'bars/bar-' else 'organizations/org-' end||n end,
 case when n in(5,6,14)then 'https://www.lavenderatlas.com/berlin/record-'||n else 'https://www.gayout.com/europe/germany/berlin/'||case when n=4 then 'bars/bar-' else 'organizations/org-' end||n end,
 jsonb_build_object('raw',case when n in(5,6,14)then jsonb_build_object('description',v.description,'categories',jsonb_build_array('clubs-parties'))else '{}'::jsonb end,
 'normalized',jsonb_build_object('entityType','venue'))
 from fixture f join venues v on v.id=f.v where n<>13;
insert into venue_sources values(md5('independent')::uuid,(select v from fixture where n=7),'google','google-place','https://maps.example/real-centre','{}');
insert into ingestion_staging(id,source_name,source_entity_id,target_table,entity_type,raw_data,normalized_data,payload_hash,target_record_id,
 disposition,review_status,ai_validation_status)
 select md5('stage'||f.n)::uuid,s.source_slug,s.source_entity_id,'venues','venue',s.payload->'raw',
 jsonb_build_object('entityType','venue','sourceId',s.source_entity_id,'name',v.name,'description',v.description,'category',v.category,
 'location',jsonb_build_object('address',v.address),'metadata',jsonb_build_object('url',s.source_url)),md5('oldhash'||n),v.id,'inserted','auto','approved'
 from fixture f join venues v on v.id=f.v join venue_sources s on s.venue_id=v.id where s.source_slug<>'google';
insert into ingestion_staging(id,source_name,source_entity_id,target_table,target_record_id,normalized_data,disposition)
 select md5('proper-stage')::uuid,'gayout','/europe/germany/berlin/organizations/org-9','organizations',o,'{"entityType":"organization"}','updated'from fixture where n=9;
insert into events select md5('e'||n)::uuid,'Occurrence '||n,v,'Published locality label','Berlin','DE',
 '2027-02-01T20:00:00Z','2027-02-02T03:00:00Z',o,'{}'from fixture where n in(1,5,13);
create table event_before as select id,to_jsonb(e) before_row from events e;
update fixture f set old_venue=to_jsonb(v.*),old_org=to_jsonb(o.*)from venues v left join organizations o on o.id=v.organization_id where v.id=f.v;
-- APPLY MIGRATIONS HERE --
do $test$
declare f record;venue_record venues;org_record organizations;st ingestion_staging;
begin
 for f in select * from fixture loop
  select * into venue_record from venues where id=f.v;
  if f.n in(1,2,5,9,14) then
   if venue_record.review_status<>'archived' or venue_record.seo_indexable then raise exception 'False venue still published: %',f.n; end if;
   if venue_record.enrichment_status#>'{directory_entity_repair,before}' is distinct from f.old_venue then raise exception 'Venue snapshot missing: %',f.n;end if;
  elsif f.n<>13 and venue_record.review_status<>'approved' then raise exception 'Real or ambiguous venue altered: %',f.n;end if;
  if f.n in(1,2,9,14)then
   select * into strict org_record from organizations where id=venue_record.organization_id;
   if not org_record.roles@>array[case when f.n=14 then 'organizer' else 'community' end]or org_record.roles@>array['venue']or org_record.primary_venue_id is not null then raise exception 'False location still on identity: %',f.n;end if;
   if f.n in(1,9)and org_record.id<>f.o then raise exception 'Existing identity replaced';end if;
   if f.n=2 and (not org_record.safety_gated or org_record.email<>'private@example.org')then raise exception 'Safety/contact lost';end if;
  end if;
 end loop;
 if not exists(select 1 from organizations where id=(select pick.o from fixture pick where pick.n=5)and roles@>array['organizer']and not roles@>array['venue']and primary_venue_id is null)then raise exception 'Party identity still claims physical venue';end if;
 if not exists(select 1 from venues where id=(select v from fixture where n=8)and needs_attention and enrichment_status?'entity_type_review')then raise exception 'Ambiguous office lacks review evidence';end if;
 if exists(select 1 from events e join event_before b using(id)where e.venue_id is not null or
  (to_jsonb(e)-'venue_id'-'enrichment_status')is distinct from(b.before_row-'venue_id'-'enrichment_status'))then raise exception 'Occurrence/locality changed';end if;
 select * into strict st from ingestion_staging where id=md5('stage5')::uuid;
 if st.target_table<>'events' or st.entity_type<>'event' or st.review_status<>'pending_review' or st.target_record_id is not null then raise exception 'Undated series not staged safely';end if;
 if st.normalized_data#>>'{dates,start}'is not null or st.enriched_data#>>'{directory_entity_repair,before,target_table}'<>'venues' then raise exception 'Occurrence invented or staging snapshot missing';end if;
 select * into strict st from ingestion_staging where id=md5('stage1')::uuid;
 if st.target_table<>'organizations' or st.target_record_id<>(select o from fixture where n=1)then raise exception 'Canonical routing lost';end if;
end $test$;

-- Resets of only disposition or validation cannot bypass routing protection.
insert into ingestion_staging(id,target_table,source_name,normalized_data,disposition,ai_validation_status,review_status)
 values(md5('mismatch')::uuid,'venues','manual','{"entityType":"organization","name":"Identity"}','pending','approved','approved');
update ingestion_staging set disposition='pending',ai_validation_status='approved',review_status='approved'where id=md5('mismatch')::uuid;
do $test$
begin
 if not exists(select 1 from ingestion_staging where id=md5('mismatch')::uuid and disposition='rejected' and review_status='pending_review')then raise exception 'Type guard bypassed';end if;
 if api_private.directory_nonvenue_kind('lavenderatlas','{"categories":["pride"],"description":"Brooklyn Community Pride Center provides support and services."}','{}')is not null then raise exception 'Real Pride centre classified as event';end if;
 if api_private.directory_nonvenue_kind('gayout','{"url":"https://evil.example/organizations/identity"}','{}')is not null then raise exception 'Untrusted source path accepted';end if;
 if api_private.directory_nonvenue_kind('manual','{}','{"name":"Pride Foundation Party","category":"bar"}')is not null then raise exception 'Name-only classification';end if;
end $test$;
update events set venue_id=(select v from fixture where n=1);
do $test$begin if exists(select 1 from events where venue_id is not null)then raise exception 'Nonvenue reattached';end if;end $test$;
-- Location derivation sees the sanitized link, and late writers cannot bypass
-- protection by attaching a venue during an update to an unrelated field.
create function fixture_event_derivation()returns trigger language plpgsql as $$begin
 if new.venue_id is not null then new.city:='Wrong derived city';end if;
 if new.title='Attach from title' then new.venue_id:=(select v from fixture where n=1);end if;
 return new;end$$;
create trigger trg_fixture_event_derivation before update on events for each row execute function fixture_event_derivation();
update events set city='Paris',venue_id=(select v from fixture where n=1);
do $test$begin if exists(select 1 from events where city<>'Paris'or venue_id is not null)then raise exception 'Nonvenue corrupted event locality';end if;end $test$;
update events set title='Attach from title';
do $test$begin if exists(select 1 from events where venue_id is not null)then raise exception 'Unrelated update bypassed link guard';end if;end $test$;
drop trigger trg_fixture_event_derivation on events;
-- Explicit restoration remains possible, and restored real venues can host events.
update venues set enrichment_status=jsonb_set(enrichment_status,'{nonvenue_candidate,status}','"rejected"'),review_status='approved'where id=(select v from fixture where n=1);
update events set venue_id=(select v from fixture where n=1);
do $test$begin if exists(select 1 from events where venue_id is null)then raise exception 'Restored venue cannot host events';end if;end $test$;

-- Reviewed fixed offices, real facilities, source conflicts and stale decisions.
insert into fixture select n,md5('v'||n)::uuid,md5('o'||n)::uuid,null,null from generate_series(15,25)n;
insert into venues(id,name,category,city,country,city_id,country_id,address,description,organization_id,enrichment_status)
select v,'Reviewed identity '||n,case when n=17 then 'club' else 'community_center' end,'Berlin','DE',
 md5('Berlin')::uuid,md5('DE')::uuid,'12 Main Street',
 case when n=16 then 'Physical testing clinic with walk-in services.' when n=17 then 'Recurring party held at Real Host.' else 'Organization office.' end,
 case when n in(15,20)then o end,'{"entity_type_review":{"status":"review","reason":"requires_physical_location_evidence"}}'
from fixture where n>=15;
insert into organizations(id,name,roles,primary_venue_id,city_id,country_id)
select o,'Reviewed owner '||n,array['venue','support'],case when n=23 then (select v from fixture where n=15)else v end,
 md5('Berlin')::uuid,case when n=20 then md5('FR')::uuid else md5('DE')::uuid end
from fixture where n in(15,20,23);
insert into venue_sources
select md5('reviewed-source'||n)::uuid,v,'gayout','/europe/germany/berlin/organizations/reviewed-'||n,
 'https://www.gayout.com/europe/germany/berlin/organizations/reviewed-'||n,'{"raw":{},"normalized":{"entityType":"venue"}}'
from fixture where n>=15;
insert into venue_sources values(md5('reviewed-party-other-source')::uuid,(select v from fixture where n=17),
 'independent','party-at-real-host','https://host.example/parties','{"raw":{"description":"Monthly party at Real Host"}}');
insert into organizations(id,name,roles,country_id,field_provenance)
select md5('reviewed-conflict'||n)::uuid,'Conflicting owner '||n,array['community'],md5('DE')::uuid,
 jsonb_build_object('gayout',jsonb_build_object('source_id','/europe/germany/berlin/organizations/reviewed-21')) from generate_series(1,2)n;
insert into ingestion_staging(id,source_name,source_entity_id,target_table,entity_type,raw_data,normalized_data,payload_hash,target_record_id,
 disposition,review_status,ai_validation_status)
select md5('reviewed-stage'||f.n)::uuid,'gayout',s.source_entity_id,'venues','venue','{}',
 jsonb_build_object('entityType','venue','name',v.name,'sourceId',s.source_entity_id),md5('reviewed-hash'||f.n),v.id,'inserted','auto','approved'
from fixture f join venues v on v.id=f.v join venue_sources s on s.venue_id=f.v and s.source_slug='gayout' where f.n>=15;
insert into events select md5('reviewed-event')::uuid,'Reviewed occurrence',v,'Real published locality','Berlin','DE',
 '2027-04-01T20:00:00Z','2027-04-02T03:00:00Z',null,'{}'from fixture where n=17;
insert into event_before select id,to_jsonb(e) from events e where id=md5('reviewed-event')::uuid;
insert into event_sources select md5('reviewed-event')::uuid,'gayout',source_entity_id from venue_sources where venue_id=(select v from fixture where n=17)and source_slug='gayout';
create function fixture_reviewed_implicit_links()returns trigger language plpgsql as $$begin
 if tg_table_name='events' then
  if new.title='Reviewed occurrence' then new.venue_id:=(select v from fixture where n=17);end if;
 elsif new.name='implicit-primary' then new.primary_venue_id:=(select v from fixture where n=15);end if;
 return new;end$$;
create trigger trg_fixture_reviewed_implicit_event before update on events for each row execute function fixture_reviewed_implicit_links();
create trigger trg_fixture_reviewed_implicit_primary before update on organizations for each row execute function fixture_reviewed_implicit_links();
create function fixture_primary_derivation()returns trigger language plpgsql as $$begin
 if new.primary_venue_id is not null then new.city_id:=md5('wrong city')::uuid;end if;return new;end$$;
create trigger aa_fixture_primary_derivation before update on organizations for each row execute function fixture_primary_derivation();
update venue_sources set source_entity_id='/europe/germany/berlin/organizations/shared-reviewed-source',
 source_url='https://www.gayout.com/europe/germany/berlin/organizations/shared-reviewed-source'
where venue_id in(select v from fixture where n in(24,25));
create table reviewed_fixture_manifest as
select jsonb_build_object('id',v.id,'name',v.name,'decision',case when f.n in(16,22)then 'physical_venue' else 'nonvenue' end,
 'kind',case when f.n=17 then 'event_series' when f.n in(16,22)then 'venue' else 'organization' end,'reason','Reviewed source proof',
 'evidence_url',s.source_url,'source_url',s.source_url,
 'fingerprint',md5(jsonb_build_object('name',v.name,'category',v.category,'address',v.address,'description',v.description,'website',v.website,
 'organization_id',v.organization_id,'city_id',v.city_id,'country_id',v.country_id,
 'sources',(select jsonb_agg(jsonb_build_object('source',x.source_slug,'source_id',x.source_entity_id,'url',x.source_url,'payload',x.payload)order by x.id)
 from venue_sources x where x.venue_id=v.id))::text)) manifest
from fixture f join venues v on v.id=f.v join venue_sources s on s.venue_id=v.id and s.source_slug='gayout' where f.n between 15 and 22 or f.n>=24;
-- All relevant identity/source changes invalidate the captured decision.
update venues set address='Changed premises'where id=(select v from fixture where n=18);
update venues set enrichment_status=enrichment_status||'{"nonvenue_candidate":{"status":"rejected"}}'where id=(select v from fixture where n=19);
create table reviewed_before as select id,to_jsonb(v) before_row from venues v where id in(select f.v from fixture f where n>=15);
-- APPLY REVIEWED MIGRATION HERE --
do $reviewed$
declare fixture_number integer;r venues;o organizations;
begin
 for fixture_number in 15..25 loop
  select * into r from venues where id=(select f.v from fixture f where f.n=fixture_number);
  if fixture_number in(15,17)then
   assert r.review_status='archived'and not r.seo_indexable,'Reviewed nonvenue still published';
   assert r.enrichment_status#>>'{entity_type_review,status}'='resolved','Retired case still ambiguous';
   assert r.enrichment_status#>'{directory_entity_repair,before}'=(select before_row from reviewed_before where id=r.id),'Before snapshot lost';
  elsif fixture_number in(16,22)then
   assert r.review_status='approved','Physical client facility archived';
   assert r.enrichment_status#>>'{entity_type_review,decision}'='physical_venue','Physical case not resolved';
  else
   assert r.review_status='approved'and r.enrichment_status#>>'{entity_type_review,status}'='review','Stale/rejected/conflicting identity changed';
  end if;
 end loop;
 select * into o from organizations where id=(select f.o from fixture f where f.n=15);
 assert o.id=(select f.o from fixture f where f.n=15)and o.roles@>array['community','support']and not o.roles@>array['venue'],'Identity/roles lost';
 assert o.primary_venue_id is null,'Owner primary location survived';
 assert (select primary_venue_id is null from organizations where id=(select f.o from fixture f where f.n=23)),'Non-owner primary location survived';
 assert (select field_provenance#>>'{reviewed_nonvenue_primary,before,primary_venue_id}'=(select v::text from fixture where n=15)from organizations where id=(select f.o from fixture f where f.n=23)),'Foreign primary snapshot lost';
 assert (select target_table='events'and target_record_id=md5('reviewed-event')::uuid from ingestion_staging where id=md5('reviewed-stage17')::uuid),'Existing dated occurrence identity lost';
 assert (select venue_id is null and (to_jsonb(e)-'venue_id'-'enrichment_status')=(b.before_row-'venue_id'-'enrichment_status') from events e join event_before b using(id)where e.id=md5('reviewed-event')::uuid),'Event locality/date or late link guard failed';
end $reviewed$;
-- A sparse import cannot recreate a retired source under a fresh UUID.
insert into ingestion_staging(id,source_name,source_entity_id,target_table,raw_data,normalized_data,disposition,review_status,ai_validation_status)
values(md5('reviewed-reimport')::uuid,'independent','party-at-real-host','venues','{}','{"entityType":"venue"}','pending','approved','approved');
do $source_guard$begin
 assert (select disposition='rejected'and review_status='pending_review'from ingestion_staging where id=md5('reviewed-reimport')::uuid),'Sparse source recreated nonvenue';
 assert not has_function_privilege('authenticated','api_private.guard_nonvenue_entity_staging()','execute'),'Staging guard publicly executable';
 assert not has_function_privilege('authenticated','api_private.guard_organization_nonvenue_primary()','execute'),'Primary guard publicly executable';
end $source_guard$;
update ingestion_staging set source_entity_id='fresh-physical-source',disposition='pending',review_status='approved',ai_validation_status='approved'where id=md5('reviewed-reimport')::uuid;
do $physical_source$begin assert (select disposition='pending'from ingestion_staging where id=md5('reviewed-reimport')::uuid),'Unrelated physical source blocked';end $physical_source$;
update ingestion_staging set source_entity_id='party-at-real-host'where id=md5('reviewed-reimport')::uuid;
do $source_id$begin assert (select disposition='rejected'from ingestion_staging where id=md5('reviewed-reimport')::uuid),'Source-ID-only mutation bypassed guard';end $source_id$;
update organizations set primary_venue_id=(select v from fixture where n=15)where id=(select o from fixture where n=23);
update organizations set name='implicit-primary'where id=(select o from fixture where n=23);
do $guard$begin
 assert (select primary_venue_id is null and city_id=md5('Berlin')::uuid from organizations where id=(select o from fixture where n=23)),'Primary guard missed explicit/implicit writer or allowed geography drift';
end $guard$;
-- Explicit restoration continues to permit real physical primary locations.
update venues set enrichment_status=jsonb_set(enrichment_status,'{nonvenue_candidate,status}','"rejected"'),review_status='approved'where id=(select v from fixture where n=15);
update organizations set name='restored-primary',primary_venue_id=(select v from fixture where n=15)where id=(select o from fixture where n=23);
do $restore$begin assert (select primary_venue_id=(select v from fixture where n=15)from organizations where id=(select o from fixture where n=23)),'Explicit restoration blocked';end $restore$;

-- SETUP REMAINING REVIEW HERE --
-- Follow-up review: explicit canonical identities, aliases and a geographic label.
insert into fixture select n,md5('remaining-v'||n)::uuid,md5('remaining-o'||n)::uuid,null,null
from generate_series(26,43)n;
insert into venues(id,name,category,address,city_id,country_id,organization_id,enrichment_status,needs_attention)
select v,'Remaining case '||n,'community_center','12 Shared Street',md5(case when n=38 then 'Other city' else 'Berlin' end)::uuid,
 md5(case when n=37 then 'FR' else 'DE' end)::uuid,
 case when n=36 then o when n=39 then (select identity.o from fixture identity where identity.n=29) end,
 '{"entity_type_review":{"status":"review"},"other_question":{"status":"review"}}',true
from fixture where n>=26;
update venues set enrichment_status=enrichment_status-'entity_type_review'where id in(select v from fixture where n in(40,41,43));
update venues set enrichment_status=jsonb_set(enrichment_status,'{entity_type_review,status}','"resolved"')where id=(select v from fixture where n=42);
update venues set enrichment_status=enrichment_status||'{"nonvenue_candidate":{"status":"rejected"}}'where id=(select v from fixture where n=43);
insert into organizations(id,name,roles,country_id,city_id)
select o,'Reviewed national identity '||n,array['support'],case when n=30 then md5('FR')::uuid else md5('DE')::uuid end,
 case when n=36 then md5('Berlin')::uuid end from fixture where n in(29,30,31,36);
insert into venue_sources
select md5('remaining-source'||n)::uuid,v,'manual','remaining-'||n,'https://operator.example/remaining-'||n,
 '{"raw":{},"normalized":{"entityType":"venue"}}' from fixture where n>=26;
insert into ingestion_staging(id,source_name,source_entity_id,target_table,entity_type,raw_data,normalized_data,payload_hash,target_record_id,
 disposition,review_status,ai_validation_status)
select md5('remaining-stage'||n)::uuid,'manual','remaining-'||n,'venues','venue','{}','{"entityType":"venue"}',
 md5('remaining-hash'||n),v,'inserted','auto','approved' from fixture where n>=26;
insert into ingestion_staging(id,source_name,source_entity_id,target_table,normalized_data,disposition,review_status,ai_validation_status)
values(md5('remaining-geo-pending')::uuid,'manual','remaining-32','venues','{"entityType":"venue"}','approved','approved','approved');
insert into events select md5('remaining-event')::uuid,'Geographic occurrence',v,'Actual destination','Berlin','DE',
 '2027-05-01T20:00:00Z','2027-05-02T03:00:00Z',null,'{}' from fixture where n=32;
create table remaining_event_before as select id,to_jsonb(e) before_row from events e where id=md5('remaining-event')::uuid;
create table remaining_fixture_manifest as
select jsonb_build_object('id',v.id,'name',v.name,'decision',case when f.n in(27,33)then 'physical_venue' else 'nonvenue' end,
 'kind',case when f.n=32 then 'geographic_area' when f.n in(27,33)then 'venue' else 'organization' end,
 'reason','Operator source proof','evidence_url',s.source_url,'source_url',s.source_url,
 'organization_alias_of',case when f.n in(28,37,38,39)then (select anchor.v from fixture anchor where anchor.n=26)
  when f.n=34 then (select anchor.v from fixture anchor where anchor.n=35) end,
 'allow_unflagged',f.n in(40,42,43),
 'canonical_organization_id',case when f.n in(36,40)then (select identity.o from fixture identity where identity.n=29)
  when f.n in(29,30,31)then f.o end,
 'organization_fingerprint',(select md5(jsonb_build_object('name',o.name,'city_id',o.city_id,'country_id',o.country_id,
  'website',o.website,'duplicate_of_id',o.duplicate_of_id)::text) from organizations o
  where o.id=case when f.n in(36,40)then (select identity.o from fixture identity where identity.n=29) else f.o end),
 'fingerprint',md5(jsonb_build_object('name',v.name,'category',v.category,'address',v.address,'description',v.description,'website',v.website,
 'organization_id',v.organization_id,'city_id',v.city_id,'country_id',v.country_id,
 'sources',(select jsonb_agg(jsonb_build_object('source',x.source_slug,'source_id',x.source_entity_id,'url',x.source_url,'payload',x.payload)order by x.id)
 from venue_sources x where x.venue_id=v.id))::text)) manifest
from fixture f join venues v on v.id=f.v join venue_sources s on s.venue_id=v.id where f.n>=26;
update organizations set name='Changed since canonical review'where id=(select o from fixture where n=31);
update venues set address='Changed since anchor review'where id=(select v from fixture where n=35);
create table remaining_before as select id,to_jsonb(v) before_row from venues v where id in(select v from fixture where n>=26);
-- APPLY REMAINING MIGRATION HERE --
do $remaining$
declare fixture_number integer;r venues;
begin
 for fixture_number in 26..43 loop
  select * into r from venues where id=(select v from fixture where n=fixture_number);
  if fixture_number in(26,28,29,32,40)then
   assert r.review_status='archived'and not r.seo_indexable,'Remaining false venue published';
   assert r.enrichment_status#>>'{entity_type_review,resolution}'='remaining_directory_listing_repair','Follow-up decision missing';
   assert r.enrichment_status#>'{directory_entity_repair,before}'=(select before_row from remaining_before where id=r.id),'Follow-up snapshot missing';
  elsif fixture_number in(27,33)then
   assert r.review_status='approved'and r.needs_attention,'Physical facility publication or unrelated attention changed';
   assert r.enrichment_status#>>'{other_question,status}'='review','Unrelated review lost';
   assert (to_jsonb(r)-'enrichment_status')=(select before_row-'enrichment_status'from remaining_before where id=r.id),'Physical facility fields changed';
  else
   assert to_jsonb(r)=(select before_row from remaining_before where id=r.id),'Stale/conflicting identity or alias changed';
  end if;
 end loop;
 assert (select count(distinct organization_id)=1 and count(*)=2 from venues where id in(select v from fixture where n in(26,28))),'Alias identity duplicated';
 assert (select count(*)=1 from organizations where field_provenance#>>'{identity,venue_id}' in(select v::text from fixture where n in(26,28))),'Alias inserted multiple organizations';
 assert (select organization_id=(select o from fixture where n=29)from venues where id=(select v from fixture where n=29)),'Reviewed national identity not reused';
 assert (select target_table='organizations'and target_record_id=(select o from fixture where n=29)from ingestion_staging where id=md5('remaining-stage29')::uuid),'National source routing lost';
 assert (select organization_id is null from venues where id=(select v from fixture where n=32)),'Geographic organization invented';
 assert (select target_table='venues'and entity_type='venue'and disposition='inserted'from ingestion_staging where id=md5('remaining-stage32')::uuid),'Historical geographic receipt rewritten into event';
 assert (select disposition='rejected'and ai_validation_status='needs_review'from ingestion_staging where id=md5('remaining-geo-pending')::uuid),'Geographic label can reimport as venue';
 assert (select venue_id is null and (to_jsonb(e)-'venue_id'-'enrichment_status')=(b.before_row-'venue_id'-'enrichment_status') from events e join remaining_event_before b using(id)),'Geographic event locality/date changed';
end $remaining$;
