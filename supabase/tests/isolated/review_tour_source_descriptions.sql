begin;
create role anon;create role authenticated;create role service_role;
create schema auth;create schema api_private;
create function auth.uid() returns uuid language sql as $$select nullif(current_setting('fixture.uid',true),'')::uuid$$;
create function public.assert_admin_or_internal() returns void language sql as $$select$$;
create table public.admin_automations(slug text primary key,enabled boolean);
insert into public.admin_automations values('review_automatic_resolution',true);
create table public.events(
 id uuid primary key,title text,description text,description_i18n jsonb default '{}',title_i18n jsonb default '{}',
 data_source text,external_id text,website text,ticket_url text,field_provenance jsonb,
 enrichment_status jsonb default '{"other_pipeline":{"status":"complete"}}',
 is_public boolean default true,review_status text default 'approved',status text default 'active',duplicate_of_id uuid,
 start_date timestamptz,end_date timestamptz,city_id uuid,country_id uuid,venue_id uuid,venue_name text,
 latitude numeric,longitude numeric,geo_linked_at timestamptz,images text[] default '{}',logo_url text,
 is_recurring boolean default false,series_key text,event_type text default 'tour',tags text[] default '{}',
 last_verified_at timestamptz,liveness_status text,updated_at timestamptz default now());
create table public.cities(id uuid primary key,country_id uuid);
create table public.venues(id uuid primary key,city_id uuid,latitude numeric,longitude numeric);
create table public.event_sources(event_id uuid,source_url text);
create table public.dedup_review_queue(id uuid,entity_type text,status text,keep_id uuid,drop_id uuid,confidence numeric,reason text,created_at timestamptz);
create table public.event_quality_description_clusters(fingerprint text primary key,event_count integer);
create table public.event_quality_image_clusters(image_url text primary key,event_count integer);
create function public.haversine_m(numeric,numeric,numeric,numeric) returns numeric language sql as $$select 0::numeric$$;
create function public.infer_event_type(text,text) returns jsonb language sql as $$select '{}'::jsonb$$;
-- The native detector's description rules are unchanged by later venue guards.
\i :native_tour_quality
create table public.tour_departures(
 id uuid primary key,event_id uuid unique,source_key text,source_url text,source_name text,title text,
 summary text,destinations text[],tour_type text,starts_on date,ends_on date,duration_days integer,
 checked_at timestamptz,published boolean default true,description_i18n jsonb default '{"fr":"Texte humain","_human":{"fr":true}}');
create table public.event_quality_issues(
 id uuid primary key,event_id uuid,status text default 'open',detector text default 'event-quality-scan',
 issue_code text default 'DESCRIPTION_REUSED',reviewed_by uuid,reviewed_at timestamptz,resolution text,resolved_at timestamptz,evidence jsonb);
create table public.event_quality_current(event_id uuid primary key,open_issue_codes text[],issue_codes text[]);
create table public.admin_review_cases(id uuid primary key,case_key text unique,family text default 'record',item jsonb,members jsonb,active boolean default true);
create table public.content_revisions(source_table text,source_id uuid,actor_kind text,changed_fields text[]);
create table public.content_translations(table_name text,record_id uuid,field_name text,locale text,text_value text,status text);
create table public.admin_review_repairs(entity_type text,entity_id uuid,reason text,previous_value jsonb,next_value jsonb,created_at timestamptz default now());
create table api_private.event_quality_cluster_rescan(event_id uuid primary key,queued_at timestamptz default now());
create function api_private.run_review_automatic_resolution(p_batch integer,p_dry_run boolean) returns jsonb language plpgsql as $fn$
declare v_limit integer:=p_batch;
begin
 -- jsonb_build_object('dry_run',p_dry_run,'stale_liveness_findings' is a comment, not a second hook.
 return jsonb_build_object('dry_run',p_dry_run,'stale_liveness_findings',0);
end $fn$;
create function public.fixture_id(text) returns uuid language sql immutable as $$select md5($1)::uuid$$;
create function public.fixture_tour(n integer) returns void language plpgsql as $fn$
declare eid uuid:=fixture_id('event'||n);iid uuid:=fixture_id('issue'||n);tid uuid:=fixture_id('tour'||n);
 url text:='https://operator.example/tours/'||n;summary text:='LGBTQ+ travel offering listed by Fixture Listings. See source for programme and booking.';
 checked timestamptz:='2026-12-15T11:00Z';item jsonb;
begin
 insert into events(id,title,description,data_source,external_id,website,ticket_url,field_provenance,start_date,end_date,updated_at)
 values(eid,'Canonical name '||n,summary,'trips-tours','tour:'||n,url,url,
  jsonb_build_object('tour_import',jsonb_build_object('source_url',url,'checked_at',checked,'date_precision','day')),
  date '2027-05-01'+n,date '2027-05-07'+n,'2026-12-15T00:00Z');
 insert into tour_departures(id,event_id,source_key,source_url,source_name,title,summary,destinations,tour_type,starts_on,ends_on,duration_days,checked_at)
 values(tid,eid,'tour:'||n,url,'Fixture Listings','Programme '||n,summary,array['Italy','France'],'group_trip',date '2027-05-01'+n,date '2027-05-07'+n,7,checked);
 insert into event_quality_issues(id,event_id,evidence) values(iid,eid,jsonb_build_object('fingerprint',event_quality_description_fingerprint(summary),'cluster_size',110,'original','preserve'));
 insert into event_quality_current values(eid,array['DESCRIPTION_REUSED','IMAGE_MISSING'],array['DESCRIPTION_REUSED','IMAGE_MISSING']);
 item:=jsonb_build_object('id',iid,'queue_type','event-quality','entity_id',eid,'entity_table','events',
  'meta',jsonb_build_object('issue_code','DESCRIPTION_REUSED'),'risk_flags',jsonb_build_object('risk','integrity','severity','medium'));
 insert into admin_review_cases values(fixture_id('case'||n),'event-quality:'||iid,'record',item,jsonb_build_array(item),true);
end $fn$;
select fixture_tour(n) from generate_series(1,116) n;
update admin_review_cases set active=false where id=fixture_id('case116');
-- Package dates intentionally differ from the canonical cruise sailing.
update tour_departures set tour_type='cruise' where id=fixture_id('tour2');
update events set event_type='cruise',start_date=start_date+interval '2 days',end_date=end_date-interval '1 day' where id=fixture_id('event2');
update events set data_source='other' where id=fixture_id('event61');
update events set duplicate_of_id=fixture_id('event1') where id=fixture_id('event62');
update events set is_public=false where id=fixture_id('event63');
update events set status='cancelled' where id=fixture_id('event64');
update events set review_status='pending' where id=fixture_id('event65');
update tour_departures set published=false where id=fixture_id('tour66');
update tour_departures set source_key='different' where id=fixture_id('tour67');
update tour_departures set source_url='https://different.example/tour' where id=fixture_id('tour68');
update tour_departures set summary='Original authored summary' where id=fixture_id('tour69');
update events set description='Original authored summary' where id=fixture_id('event69');
update events set description='A different current description' where id=fixture_id('event70');
update events set field_provenance='{}' where id=fixture_id('event71');
update events set field_provenance=jsonb_set(field_provenance,'{tour_import,checked_at}','"invalid"') where id=fixture_id('event72');
update tour_departures set checked_at=checked_at+interval '1 day' where id=fixture_id('tour73');
update events set field_provenance=jsonb_set(field_provenance,'{tour_import,date_precision}','"unknown"') where id=fixture_id('event74');
update events set field_provenance=field_provenance||'{"description":{"source":"human"}}' where id=fixture_id('event75');
update events set description_i18n='{"fr":"Texte humain"}' where id=fixture_id('event76');
update tour_departures set duration_days=8 where id=fixture_id('tour77');
update tour_departures set duration_days=0 where id=fixture_id('tour78');
update tour_departures set starts_on=null where id=fixture_id('tour79');
update tour_departures set ends_on=starts_on-1 where id=fixture_id('tour80');
update tour_departures set destinations='{}' where id=fixture_id('tour81');
update tour_departures set destinations=array['Italy',null] where id=fixture_id('tour82');
update tour_departures set title=' ' where id=fixture_id('tour83');
update tour_departures set source_name=' ' where id=fixture_id('tour84');
update tour_departures set tour_type='travel_guide' where id=fixture_id('tour85');
update event_quality_issues set reviewed_by=fixture_id('human') where id=fixture_id('issue86');
update event_quality_issues set reviewed_at=now() where id=fixture_id('issue87');
update event_quality_issues set resolution='Prior decision' where id=fixture_id('issue88');
update event_quality_issues set detector='other' where id=fixture_id('issue89');
update event_quality_issues set status='accepted' where id=fixture_id('issue90');
update event_quality_issues set evidence=jsonb_set(evidence,'{fingerprint}','"stale"') where id=fixture_id('issue91');
update admin_review_cases set family='venue' where id=fixture_id('case92');
update admin_review_cases set members=members||members where id=fixture_id('case93');
update admin_review_cases set members='{}' where id=fixture_id('case94');
update admin_review_cases set members=jsonb_set(members,'{0,id}',to_jsonb(fixture_id('other')::text)) where id=fixture_id('case95');
update admin_review_cases set active=false where id=fixture_id('case96');
update admin_review_cases set item=jsonb_set(item,'{meta,manual_hold}','true') where id=fixture_id('case97');
update admin_review_cases set item=jsonb_set(item,'{meta,manual_hold}','false') where id=fixture_id('case98');
update admin_review_cases set members=jsonb_set(members,'{0,risk_flags,hard_blocker}','false') where id=fixture_id('case99');
update events set field_provenance=field_provenance||'{"manual_hold":true}' where id=fixture_id('event100');
update event_quality_issues set evidence=evidence||'{"manual_review_required":true}' where id=fixture_id('issue101');
update admin_review_cases set item=jsonb_set(item,'{meta,human_reviewed}','true') where id=fixture_id('case102');
insert into content_revisions values('events',fixture_id('event103'),'human',array['images']);
update admin_review_cases set item=jsonb_set(item,'{entity_id}',to_jsonb(fixture_id('other')::text)) where id=fixture_id('case104');
update admin_review_cases set item=jsonb_set(item,'{meta,issue_code}','"OTHER"') where id=fixture_id('case105');
update admin_review_cases set item=jsonb_set(item,'{entity_table}','"venues"') where id=fixture_id('case106');
update tour_departures set checked_at=null where id=fixture_id('tour107');
update tour_departures set starts_on='-infinity',ends_on='infinity' where id=fixture_id('tour108');
update tour_departures set ends_on=starts_on+365,duration_days=366 where id=fixture_id('tour109');
update tour_departures set event_id=fixture_id('other') where id=fixture_id('tour110');
update tour_departures set title='<strong>Programme</strong>' where id=fixture_id('tour111');
update events set enrichment_status=enrichment_status||'{"review":{"manual_hold":false}}' where id=fixture_id('event112');
update events set enrichment_status='[]' where id=fixture_id('event113');
update events set enrichment_status=null where id=fixture_id('event114');
insert into content_translations values('events',fixture_id('event115'),'description','fr','Texte humain dans le registre','approved');
-- A real duplicate cluster keeps one repaired record's warning open.
insert into events(id,title,description,data_source,external_id,start_date,end_date)
 select fixture_id('decoy'||n),'Another record',
 'Programme 60 is a group trip listed by Fixture Listings. Destinations: Italy, France. Listed package dates: 2027-06-30 to 2027-07-06 (7 days).',
 'fixture','decoy'||n,'2027-06-30','2027-07-06' from generate_series(1,10)n;
insert into event_quality_description_clusters
 select event_quality_description_fingerprint(description),count(*) from events
 where duplicate_of_id is null group by 1 having count(*)>=10;
create table before_events as select id,to_jsonb(e) value from events e;
create table before_tours as select id,to_jsonb(t) value from tour_departures t;
create table before_issues as select id,to_jsonb(i) value from event_quality_issues i;
create table before_cases as select id,to_jsonb(c) value from admin_review_cases c;
create table before_translations as select to_jsonb(t) value from content_translations t;
-- Native description updates recompute tags and only the tagging_v1 metadata.
create function public.fixture_native_tagging() returns trigger language plpgsql as $fn$
begin
 if new.description is not distinct from old.description then return new;end if;
 new.tags:=array['source-derived'];
 new.enrichment_status:=new.enrichment_status||jsonb_build_object('tagging_v1',jsonb_build_object('version',1,'processed_at',now()));
 return new;
end $fn$;
create trigger aa_fixture_native_tagging before update on events for each row execute function fixture_native_tagging();
create function public.fixture_event_write_guard() returns trigger language plpgsql as $fn$
begin
 if to_jsonb(new)-'description'-'field_provenance'-'updated_at'-'tags'-'enrichment_status'
   <>to_jsonb(old)-'description'-'field_provenance'-'updated_at'-'tags'-'enrichment_status'
  or new.enrichment_status-'tagging_v1'<>old.enrichment_status-'tagging_v1'
  or (new.field_provenance is distinct from old.field_provenance and new.field_provenance-'tour_description_repair'<>old.field_provenance)
 then raise exception 'Unrelated event facts changed';end if;
 if current_setting('app.actor',true) not in('system:tour-source-description:v1','system:tour-source-description-freshness:v1')
 then raise exception 'Machine actor missing';end if;
 if new.description is distinct from old.description then
  insert into public.content_revisions values('events',new.id,'machine',array['description']);
 end if;
 return new;
end $fn$;
create trigger fixture_event_guard before update on events for each row execute function fixture_event_write_guard();
create function public.fixture_forbid_tour_write() returns trigger language plpgsql as $$begin raise exception 'Tour source or translation changed';end$$;
create trigger fixture_tour_guard before update or delete on tour_departures for each row execute function fixture_forbid_tour_write();
\ir ../../migrations/99991797387645_review_tour_source_descriptions.sql

savepoint before_preview;
set transaction read only;
do $test$declare result jsonb;begin
 result:=api_private.reconcile_tour_source_descriptions(500,true);
 if result->>'examined'<>'50' or result->>'descriptions_updated'<>'0' or jsonb_array_length(result->'samples')<>3
 then raise exception 'Read-only preview/cap failed: %',result;end if;
 if exists(select 1 from admin_review_repairs) then raise exception 'Preview wrote audit';end if;
end $test$;
rollback to before_preview;
set transaction read write;
do $test$declare result jsonb;begin
 update admin_automations set enabled=false;
 result:=api_private.reconcile_tour_source_descriptions(50,false);
 if result->>'skipped'<>'paused' then raise exception 'Pause ignored';end if;
 update admin_automations set enabled=true;
 perform set_config('fixture.uid',fixture_id('human')::text,true);
 begin
  perform api_private.reconcile_tour_source_descriptions(1,false);
  raise exception 'Human actor accepted';
 exception when raise_exception then if sqlerrm<>'Internal actor required' then raise;end if;end;
 perform set_config('fixture.uid','',true);
 if has_function_privilege('anon','api_private.reconcile_tour_source_descriptions(integer,boolean)','execute')
  or has_function_privilege('authenticated','api_private.reconcile_tour_source_descriptions(integer,boolean)','execute')
  or not has_function_privilege('service_role','api_private.reconcile_tour_source_descriptions(integer,boolean)','execute')
 then raise exception 'Wrong repair ACL';end if;
end $test$;
create function public.fixture_alter_event() returns trigger language plpgsql as $$begin new.title_i18n='{"fr":"Unexpected change"}';return new;end$$;
create trigger zz_fixture_alter_event before update on events for each row execute function fixture_alter_event();
do $test$begin
 begin
  perform api_private.reconcile_tour_source_descriptions(10,false);
  raise exception 'Unexpected event trigger change accepted';
 exception when raise_exception then if sqlerrm<>'Tour repair changed unrelated event fields' then raise;end if;end;
 if exists(select 1 from before_events b join events e using(id) where b.value<>to_jsonb(e))
  or exists(select 1 from admin_review_repairs) then raise exception 'Event postcondition failed to roll back';end if;
end $test$;
drop trigger zz_fixture_alter_event on events;
create function public.fixture_alter_metadata() returns trigger language plpgsql as $$begin new.enrichment_status=new.enrichment_status||'{"other_pipeline":{"status":"changed"}}';return new;end$$;
create trigger zz_fixture_alter_metadata before update on events for each row execute function fixture_alter_metadata();
do $test$begin
 begin
  perform api_private.reconcile_tour_source_descriptions(10,false);
  raise exception 'Unexpected metadata change accepted';
 exception when raise_exception then if sqlerrm<>'Tour repair changed unrelated event fields' then raise;end if;end;
 if exists(select 1 from before_events b join events e using(id) where b.value<>to_jsonb(e))
  or exists(select 1 from admin_review_repairs) then raise exception 'Metadata postcondition failed to roll back';end if;
end $test$;
drop trigger zz_fixture_alter_metadata on events;
create function public.fixture_alter_issue() returns trigger language plpgsql as $$begin new.reviewed_at=now();return new;end$$;
create trigger fixture_alter_issue before update on event_quality_issues for each row execute function fixture_alter_issue();
do $test$begin
 begin
  perform api_private.reconcile_tour_source_descriptions(50,false);
  raise exception 'Unexpected human review attribution accepted';
 exception when raise_exception then if sqlerrm<>'Tour repair changed unrelated finding fields' then raise;end if;end;
 if exists(select 1 from before_events b join events e using(id) where b.value<>to_jsonb(e))
  or exists(select 1 from before_issues b join event_quality_issues i using(id) where b.value<>to_jsonb(i))
  or exists(select 1 from admin_review_repairs) then raise exception 'Finding postcondition failed to roll back';end if;
end $test$;
drop trigger fixture_alter_issue on event_quality_issues;
create function public.fixture_fail_audit() returns trigger language plpgsql as $$begin raise exception 'Fixture audit failure';end$$;
create trigger fixture_audit_failure before insert on admin_review_repairs for each row execute function fixture_fail_audit();
do $test$begin
 perform set_config('app.actor','system:prior',true);
 begin
  perform api_private.reconcile_tour_source_descriptions(10,false);
  raise exception 'Audit failure did not abort';
 exception when raise_exception then if sqlerrm<>'Fixture audit failure' then raise;end if;end;
 if exists(select 1 from before_events b join events e using(id) where b.value<>to_jsonb(e))
  or exists(select 1 from admin_review_repairs) or current_setting('app.actor')<>'system:prior'
 then raise exception 'Repair was not atomic';end if;
end $test$;
drop trigger fixture_audit_failure on admin_review_repairs;
do $test$declare result jsonb;begin
 result:=api_private.run_review_automatic_resolution(50,false);
 if result#>>'{tour_source_descriptions,descriptions_updated}'<>'20'
  or result->>'stale_liveness_findings'<>'0' then raise exception 'Recurring hook failed: %',result;end if;
 result:=api_private.reconcile_tour_source_descriptions(500,false);
 if result->>'descriptions_updated'<>'40' then raise exception 'Remaining repairs failed: %',result;end if;
 if current_setting('app.actor')<>'system:prior' then raise exception 'Actor leaked';end if;
 if (select count(*) from admin_review_repairs where reason='tour_source_description:v1')<>60
  or (select count(*) from admin_review_repairs where reason='tour_source_description_finding:v1')<>59
 then raise exception 'Repair audits missing';end if;
 if exists(select 1 from before_events b join events e using(id) where e.id not in(select fixture_id('event'||n) from generate_series(1,60)n) and b.value<>to_jsonb(e))
  or exists(select 1 from before_tours b join tour_departures t using(id) where b.value<>to_jsonb(t))
  or exists(select 1 from before_cases b join admin_review_cases c using(id) where b.value<>to_jsonb(c))
  or exists((select to_jsonb(t) from content_translations t) except (select value from before_translations))
  or exists((select value from before_translations) except (select to_jsonb(t) from content_translations t))
 then raise exception 'Protected record, source, translation or case changed';end if;
 if exists(select 1 from events e join before_events b using(id)
  where e.id in(select fixture_id('event'||n) from generate_series(1,60)n)
   and (e.tags<>array['source-derived'] or e.enrichment_status#>>'{tagging_v1,version}'<>'1'
    or e.enrichment_status-'tagging_v1'<>b.value->'enrichment_status'))
 then raise exception 'Native tagging or unrelated metadata preservation failed';end if;
 if exists(select 1 from before_issues b join event_quality_issues i using(id)
  where i.event_id not in(select fixture_id('event'||n) from generate_series(1,59)n) and b.value<>to_jsonb(i))
 then raise exception 'Held/native-refused issue changed';end if;
 if exists(select 1 from event_quality_current where not('IMAGE_MISSING'=any(open_issue_codes)) or not('IMAGE_MISSING'=any(issue_codes)))
 then raise exception 'Independent finding removed';end if;
 if (select status from event_quality_issues where id=fixture_id('issue60'))<>'open'
  or not exists(select 1 from event_quality_findings(fixture_id('event60')) where issue_code='DESCRIPTION_REUSED')
 then raise exception 'Native refusal waived';end if;
 if (select description from events where id=fixture_id('event2')) not like '%cruise package%2027-05-03 to 2027-05-09 (7 days)%'
 then raise exception 'Package facts confused with sailing dates';end if;
 result:=api_private.reconcile_tour_source_descriptions(50,false);
 if result->>'examined'<>'0' then raise exception 'Repair replayed: %',result;end if;
 raise notice 'Tour descriptions: 60 source-backed repairs, 55 refusal boundaries, 59 native resolutions, retained duplicate warning, native tagging, immutable sources/translations/schedules, bounded read-only preview, trigger/audit rollback, pause, actor/ACLs and recurring replay passed';
end $test$;
-- The original writer left old timestamps, so a concurrent scan could retain stale findings.
insert into content_revisions values('events',fixture_id('event1'),'human',array['images']);
\ir ../../migrations/99991797393319_review_tour_description_freshness.sql
do $test$declare result jsonb;begin
 assert (select count(*)=59 from admin_review_repairs where reason='tour_source_description_freshness:v1');
 assert (select count(*)=59 from api_private.event_quality_cluster_rescan);
 assert (select updated_at='2026-12-15T00:00Z'::timestamptz from events where id=fixture_id('event1')),
  'Human-touched record freshness changed';
 assert not exists(select 1 from admin_review_repairs where reason='tour_source_description_freshness:v1'
  and (previous_value-'updated_at'<>next_value-'updated_at' or (next_value->>'updated_at')::timestamptz<>created_at)),
  'Backfill changed facts or fabricated repair time';
 assert current_setting('app.actor')='system:prior','Freshness backfill actor leaked';
 update admin_review_cases set active=true where id=fixture_id('case116');
 result:=api_private.reconcile_tour_source_descriptions(1,false);
 assert result->>'descriptions_updated'='1',result::text;
 assert (select updated_at=now() from events where id=fixture_id('event116')),'Future repair did not advance freshness';
 assert not exists(select 1 from before_tours b join tour_departures t using(id) where b.value<>to_jsonb(t)),
  'Freshness repair changed source or translations';
 raise notice 'Tour freshness: actual prior repair times, timestamp-only audits, human-history preservation, queued native reassessment, actor restoration and future updated_at writes passed';
end $test$;
-- Tour-writer-only assertions above do not apply to normal series maintenance.
drop trigger fixture_event_guard on events;
drop trigger aa_fixture_native_tagging on events;
\ir ../../migrations/99991797408418_review_series_quality_rescan.sql
do $test$
declare eid uuid:=fixture_id('decoy1'); before_event jsonb;
begin
 select to_jsonb(e) into before_event from events e where id=eid;
 assert exists(select 1 from event_quality_findings(eid) where issue_code='DESCRIPTION_REUSED'),
  'Fixture must start with a real native reuse finding';
 update events set series_key=series_key,is_recurring=is_recurring where id=eid;
 update events set title=title where id=eid;
 assert not exists(select 1 from api_private.event_quality_cluster_rescan where event_id=eid),
  'Unchanged classification or unrelated update queued work';
 update events set series_key='publisher:fixture-series' where id=eid;
 assert (select count(*)=1 from api_private.event_quality_cluster_rescan where event_id=eid);
 assert not exists(select 1 from event_quality_findings(eid) where issue_code='DESCRIPTION_REUSED'),
  'Native detector must reassess existing series metadata';
 update api_private.event_quality_cluster_rescan set queued_at='2000-01-01Z' where event_id=eid;
 update events set series_key='publisher:another-series',is_recurring=true where id=eid;
 assert (select queued_at='2000-01-01Z'::timestamptz from api_private.event_quality_cluster_rescan where event_id=eid),
  'Repeated classification changes postponed existing queue entry';
 delete from api_private.event_quality_cluster_rescan where event_id=eid;
 update events set series_key=null where id=eid;
 assert exists(select 1 from api_private.event_quality_cluster_rescan where event_id=eid),
  'Removing series classification must also queue reassessment';
 assert not exists(select 1 from event_quality_findings(eid) where issue_code='DESCRIPTION_REUSED'),
  'Recurring events still use native exemption';
 delete from api_private.event_quality_cluster_rescan where event_id=eid;
 update events set is_recurring=false where id=eid;
 assert exists(select 1 from api_private.event_quality_cluster_rescan where event_id=eid);
 assert exists(select 1 from event_quality_findings(eid) where issue_code='DESCRIPTION_REUSED'),
  'Removing recurrence must restore genuine native warning';
 delete from api_private.event_quality_cluster_rescan where event_id=eid;
 update events set is_recurring=null where id=eid;
 assert exists(select 1 from api_private.event_quality_cluster_rescan where event_id=eid),
  'Nullable recurrence transition not invalidated';
 update events set is_recurring=false where id=eid;
 delete from api_private.event_quality_cluster_rescan where event_id=eid;
 begin
  update events set series_key='rollback-series' where id=eid;
  raise exception using errcode='P0002',message='fixture rollback';
 exception when no_data_found then null;
 end;
 assert not exists(select 1 from api_private.event_quality_cluster_rescan where event_id=eid),
  'Rolled-back classification left queue work';
 assert before_event=(select to_jsonb(e) from events e where id=eid),
  'Reassessment changed event content, dates, provenance or timestamps';
 assert current_setting('app.actor')='system:prior','Queue trigger changed actor';
 assert not has_function_privilege('anon','api_private.enqueue_event_series_quality_rescan()','execute');
 assert not has_function_privilege('authenticated','api_private.enqueue_event_series_quality_rescan()','execute');
 raise notice 'Series quality: native findings before/after classification, both directions, nulls, idempotent queue age, unrelated/no-op updates, transactional rollback, immutable content and ACLs passed';
end $test$;
rollback;
