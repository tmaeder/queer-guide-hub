\set ON_ERROR_STOP on
begin;
create extension if not exists unaccent with schema extensions;
create function public.dedup_despace(p text) returns text language sql immutable parallel safe as $$
 select pg_catalog.regexp_replace(pg_catalog.lower(extensions.unaccent(coalesce(p,''))),'[^a-z0-9]','','g')$$;
create function public.extract_website_domain(url text) returns text language sql immutable as $$
 select lower(regexp_replace(regexp_replace(btrim(url),'^https?://(www\.)?',''),'[/?#].*$',''))$$;
alter table public.events add column is_public boolean default true,add column review_status text default 'approved',
 add column status text default 'active',add column website text,add column address text;
alter table public.event_quality_issues add column resolved_at timestamptz;
create table public.review_queue(id uuid primary key,entity_type text,entity_id uuid,review_type text,status text default 'pending',
 resolved_by uuid,resolved_at timestamptz,details jsonb default '{}');
create table public.venues(id uuid primary key,name text,address text,website text,city_id uuid,country_id uuid,
 duplicate_of_id uuid,closed_at timestamptz,review_status text default 'approved',seo_indexable boolean default true,closure_status text default 'open',safety_gated boolean default false);
insert into public.admin_review_sources values('general-review','source_venue_reviews','review_queue',true);
create view source_venue_reviews as select * from public.review_queue where status='pending';
create temp table venue_fixtures(label text);
insert into venue_fixtures select unnest(array['host','alias','none','private','human-field','revision','queue-hold','issue-hold','stale']);
insert into public.events(id,title,venue_name,city_id,country_id,website,start_date)
 select md5('venue-event:'||label)::uuid,label,'Short Room',md5('city')::uuid,md5('country')::uuid,
 'https://WWW.room.example/programme','2027-01-01' from venue_fixtures;
insert into public.review_queue(id,entity_type,entity_id,review_type,details)
 select md5('venue-row:'||label)::uuid,'event',md5('venue-event:'||label)::uuid,'venue_link_candidate','{"source":"venue_quality_v2"}' from venue_fixtures;
insert into public.event_quality_issues(id,event_id,issue_code)
 select md5('venue-issue:'||label)::uuid,md5('venue-event:'||label)::uuid,'NAMED_VENUE_UNLINKED' from venue_fixtures;
insert into public.admin_review_cases(id,fingerprint,active,item,members,family)
 select md5('venue-case:'||label)::uuid,label,true,jsonb_build_object('queue_type','general-review','id',md5('venue-row:'||label)::uuid,
  'entity_table','events','entity_id',md5('venue-event:'||label)::uuid,'title',label),
 jsonb_build_array(jsonb_build_object('queue_type','general-review','id',md5('venue-row:'||label)::uuid)),'venue' from venue_fixtures;
insert into public.venues(id,name,website,city_id,country_id,address) values
 (md5('canonical-room')::uuid,'Long Canonical Room','https://room.example/',md5('city')::uuid,md5('country')::uuid,'12 Example Street');
insert into public.venues(id,name,city_id,country_id,duplicate_of_id) values
 (md5('merged-alias')::uuid,'Approved Alias',md5('city')::uuid,md5('country')::uuid,md5('canonical-room')::uuid);
update public.events set website=null,venue_name='Approved Alias' where title='alias';
update public.events set website='https://elsewhere.example/' where title='none';
update public.events set is_public=false where title='private';
update public.events set field_provenance='{"venue_id":{"human_reviewed":true}}' where title='human-field';
insert into public.content_revisions values('events',md5('venue-event:revision')::uuid,'human',array['venue_id']);
update public.review_queue set details='{"manual_hold":false}' where entity_id=md5('venue-event:queue-hold')::uuid;
update public.event_quality_issues set reviewed_by=md5('editor')::uuid where event_id=md5('venue-event:issue-hold')::uuid;
do $$begin assert api_private.jev_context(md5('venue-case:host')::uuid)->'candidates'='[]'::jsonb,'Missing-candidate defect not reproduced';end$$;
create temp table fixture_venue_apply_before_discovery as select
 pg_get_functiondef('api_private.jev_apply(public.admin_review_cases,jsonb,jsonb,text)'::regprocedure) definition;
\ir ../../migrations/20261215172246_review_venue_evidence_candidates.sql
do $checks$
declare label text;ctx jsonb;before_event jsonb;after_event jsonb;c public.admin_review_cases;k jsonb;
begin
 foreach label in array array['host','alias'] loop
  ctx:=api_private.jev_context(md5('venue-case:'||label)::uuid);
  assert jsonb_array_length(ctx->'candidates')=1,'Expected source-backed venue candidate: '||label;
  assert ctx#>>'{candidates,0,payload,venue_id}'=md5('canonical-room')::uuid::text;
 end loop;
 foreach label in array array['private','human-field','revision','queue-hold','issue-hold'] loop
  assert api_private.jev_context(md5('venue-case:'||label)::uuid)->>'blocker'='protected_review','Hold lost: '||label;
 end loop;
 assert api_private.jev_context(md5('venue-case:none')::uuid)->'candidates'='[]'::jsonb;
 ctx:=api_private.jev_context(md5('venue-case:stale')::uuid);
 update public.venues set city_id=md5('other-city')::uuid where id=md5('canonical-room')::uuid;
 assert api_private.jev_context(md5('venue-case:stale')::uuid)->>'input_hash'<>ctx->>'input_hash','Candidate geography not fingerprinted';
 assert api_private.jev_context(md5('venue-case:host')::uuid)->'candidates'='[]'::jsonb,'Cross-city match';
 update public.venues set city_id=md5('city')::uuid,closed_at=now() where id=md5('canonical-room')::uuid;
 assert not exists(select 1 from api_private.jev_venue_candidate_ids(md5('venue-event:host')::uuid)),'Closed venue offered';
 update public.venues set closed_at=null,seo_indexable=false where id=md5('canonical-room')::uuid;
 assert not exists(select 1 from api_private.jev_venue_candidate_ids(md5('venue-event:host')::uuid)),'Unlisted venue offered';
 update public.venues set seo_indexable=true where id=md5('canonical-room')::uuid;
 update public.venues set safety_gated=true where id=md5('canonical-room')::uuid;
 assert not exists(select 1 from api_private.jev_venue_candidate_ids(md5('venue-event:host')::uuid)),'Safety-gated venue offered';
 update public.venues set safety_gated=false,country_id=md5('other-country')::uuid where id=md5('canonical-room')::uuid;
 assert not exists(select 1 from api_private.jev_venue_candidate_ids(md5('venue-event:host')::uuid)),'Cross-country match';
 update public.venues set country_id=md5('country')::uuid where id=md5('canonical-room')::uuid;
 ctx:=api_private.jev_context(md5('venue-case:host')::uuid);k:=ctx->'candidates'->0;
 select * into c from public.admin_review_cases where id=md5('venue-case:host')::uuid;
 update public.review_queue set details='{"manual_hold":true}' where entity_id=md5('venue-event:host')::uuid;
 begin perform api_private.jev_apply(c,k,ctx,'Fixture');raise exception 'Stale hold applied';
 exception when raise_exception then assert sqlerrm='protected_venue_link';end;
 update public.review_queue set details='{}' where entity_id=md5('venue-event:host')::uuid;
 select to_jsonb(e) into before_event from public.events e where id=md5('venue-event:host')::uuid;
 perform api_private.jev_apply(c,k,ctx,'Fixture: publisher evidence verified exact venue');
 select to_jsonb(e) into after_event from public.events e where id=md5('venue-event:host')::uuid;
 assert before_event-array['venue_id','field_provenance']=after_event-array['venue_id','field_provenance'],'Unrelated event facts changed';
 assert after_event->>'venue_id'=md5('canonical-room')::uuid::text;
 assert (select status='resolved' and resolved_by is null from public.review_queue where entity_id=md5('venue-event:host')::uuid);
 assert not has_function_privilege('authenticated','api_private.jev_venue_candidate_ids(uuid)','execute');
 assert not has_function_privilege('anon','api_private.jev_venue_automation_allowed(uuid)','execute');
 raise notice 'Venue discovery: exact publisher hosts, merged aliases, protected fields/holds, stale candidates/holds, geography, closed/unlisted venues, native apply, unchanged event facts and ACLs passed';
end $checks$;
create function api_private.run_review_autonomy(p_batch integer,p_dry_run boolean) returns jsonb language plpgsql as $$
declare v_limit integer:=p_batch;begin return jsonb_build_object('optional_brand_links','{}'::jsonb);end$$;
insert into public.admin_automations(slug,enabled) values('review_autonomy',true);
update public.admin_review_cases set active=false where id=md5('venue-case:host')::uuid;
insert into public.admin_review_automation_jobs(case_id,fingerprint,status,outcome)
 select md5('venue-case:'||label)::uuid,label,'blocked','{"reason":"missing_action_candidate"}' from venue_fixtures;
\ir ../../migrations/20261215173051_review_venue_candidate_rechecks.sql
do $rechecks$
declare result jsonb;
begin
 result:=api_private.recheck_review_venue_candidates(10,true);
 assert result->>'checked'='8' and result->>'candidates_available'='2';
 assert not exists(select 1 from public.admin_review_automation_jobs where outcome?'venue_candidates'),'Preview changed backoff';
 update public.admin_automations set enabled=false where slug='review_autonomy';
 assert api_private.recheck_review_venue_candidates(10,false)->>'skipped'='paused';
 update public.admin_automations set enabled=true where slug='review_autonomy';
 result:=api_private.recheck_review_venue_candidates(10,false);
 assert result->>'checked'='8' and result->>'candidates_available'='2';
 assert (select count(*) from public.admin_review_repairs where reason='venue_evidence_retry:v1')=2;
 assert (select status='blocked' and outcome->>'reason'='missing_action_candidate' from public.admin_review_automation_jobs where case_id=md5('venue-case:none')::uuid),'Negative check hidden';
 assert api_private.recheck_review_venue_candidates(10,false)->>'checked'='0','Negative backoff ignored';
 insert into public.venues(id,name,website,city_id,country_id) values(md5('later-venue')::uuid,'Later catalogue venue','https://elsewhere.example/',md5('city')::uuid,md5('country')::uuid);
 update public.admin_review_automation_jobs set outcome=jsonb_set(outcome,'{venue_candidates,checked_at}',to_jsonb(now()-interval '2 days')) where case_id=md5('venue-case:none')::uuid;
 result:=api_private.run_review_autonomy(5,false);
 assert result#>>'{venue_candidate_recovery,checked}'='1' and result#>>'{venue_candidate_recovery,candidates_available}'='1','Recurring recovery missed new catalogue evidence';
 assert (select status='queued' from public.admin_review_automation_jobs where case_id=md5('venue-case:none')::uuid);
 assert not has_function_privilege('authenticated','api_private.recheck_review_venue_candidates(integer,boolean)','execute');
 begin perform api_private.recheck_review_venue_candidates(11,false);raise exception 'Invalid batch accepted';
 exception when raise_exception then assert sqlerrm='Invalid venue recheck batch';end;
 raise notice 'Venue rechecks: bounded preview, pauses, held cases, visible negatives, daily backoff, audited retries, recurring catalogue-change recovery and ACLs passed';
end $rechecks$;

-- Exact-name matching previously bypassed the discovery helper's visibility
-- guards. Existing context also omitted those flags from its candidate hash.
update public.events set venue_name=(select name from public.venues where id=md5('canonical-room')::uuid)
 where id=md5('venue-event:stale')::uuid;
update public.venues set safety_gated=true where id=md5('canonical-room')::uuid;
do $$begin
 assert jsonb_array_length(api_private.jev_context(md5('venue-case:stale')::uuid)->'candidates')=1,'Exact-name visibility defect not reproduced';
end$$;
update public.venues set safety_gated=false where id=md5('canonical-room')::uuid;
create temp table fixture_venue_context_before_visibility as select
 pg_get_functiondef('api_private.jev_context(uuid,boolean)'::regprocedure) definition;
\ir ../../migrations/99991797359529_review_venue_visibility_guards.sql
do $current_writer$
declare c public.admin_review_cases;ctx jsonb;
begin
 select * into strict c from public.admin_review_cases where id=md5('venue-case:stale')::uuid;
 ctx:=api_private.jev_context(c.id);
 update public.venues set safety_gated=true where id=md5('canonical-room')::uuid;
 begin perform api_private.jev_apply(c,ctx->'candidates'->0,ctx,'Fixture current writer');raise exception 'Unsafe current writer';
 exception when raise_exception then assert sqlerrm='canonical_venue_unavailable',sqlerrm;end;
 update public.venues set safety_gated=false where id=md5('canonical-room')::uuid;
 -- Replay against the genuine native writer saved before discovery existed.
 execute (select definition from fixture_venue_apply_before_discovery);
 execute (select definition from fixture_venue_context_before_visibility);
end $current_writer$;
\ir ../../migrations/99991797359529_review_venue_visibility_guards.sql
do $visibility$
declare label text;ctx jsonb;changed jsonb;c public.admin_review_cases;k jsonb;before_event jsonb;before_details jsonb;
begin
 foreach label in array array['private','human-field','revision','queue-hold','issue-hold'] loop
  select * into strict c from public.admin_review_cases where id=md5('venue-case:'||label)::uuid;
  begin
   perform api_private.jev_apply(c,jsonb_build_object('action','approve','payload',
    jsonb_build_object('venue_id',md5('canonical-room')::uuid)),'{}','Fixture protected venue');
   raise exception 'Protected venue applied';
  exception when raise_exception then assert sqlerrm='protected_venue_link',label||': '||sqlerrm;end;
 end loop;
 ctx:=api_private.jev_context(md5('venue-case:stale')::uuid);k:=ctx->'candidates'->0;
 assert k#>>'{payload,venue_id}'=md5('canonical-room')::uuid::text;
 select * into strict c from public.admin_review_cases where id=md5('venue-case:stale')::uuid;
 select to_jsonb(e) into before_event from public.events e where id=md5('venue-event:stale')::uuid;
 select details into before_details from public.review_queue where id=md5('venue-row:stale')::uuid;
 update public.review_queue set details=details||'{"manual_hold":false}' where id=md5('venue-row:stale')::uuid;
 begin perform api_private.jev_apply(c,k,ctx,'Fixture held older writer');raise exception 'Older writer bypassed hold';
 exception when raise_exception then assert sqlerrm='protected_venue_link',sqlerrm;end;
 update public.review_queue set details=before_details where id=md5('venue-row:stale')::uuid;
 foreach label in array array['unlisted','gated','unapproved','closure','closed','merged'] loop
  update public.venues set seo_indexable=label<>'unlisted',safety_gated=label='gated',
   review_status=case label when 'unapproved' then 'pending_review' else 'approved' end,
   closure_status=case label when 'closure' then 'closed' else 'open' end,
   closed_at=case label when 'closed' then now() end,
   duplicate_of_id=case label when 'merged' then md5('other-room')::uuid end
   where id=md5('canonical-room')::uuid;
  changed:=api_private.jev_context(c.id);
  assert changed->'candidates'='[]'::jsonb,'Exact-name guard missing: '||label;
  assert changed->>'input_hash'<>ctx->>'input_hash','Visibility change not fingerprinted: '||label;
  begin perform api_private.jev_apply(c,k,ctx,'Fixture stale venue');raise exception 'Stale venue applied';
  exception when raise_exception then assert sqlerrm='canonical_venue_unavailable',label||': '||sqlerrm;end;
  assert before_event=(select to_jsonb(e) from public.events e where id=md5('venue-event:stale')::uuid);
 end loop;
 update public.venues set seo_indexable=true,safety_gated=false,review_status='approved',closure_status='open',closed_at=null,duplicate_of_id=null
  where id=md5('canonical-room')::uuid;
 assert api_private.jev_context(c.id)->>'input_hash'=ctx->>'input_hash';
 -- Exercise the native positive path, then roll back this fixture-only link.
 begin
  perform api_private.jev_apply(c,k,ctx,'Fixture approved venue');
  assert (select venue_id=md5('canonical-room')::uuid from public.events where id=md5('venue-event:stale')::uuid);
  raise exception 'fixture_positive_rollback';
 exception when raise_exception then assert sqlerrm='fixture_positive_rollback',sqlerrm;end;
 assert before_event=(select to_jsonb(e) from public.events e where id=md5('venue-event:stale')::uuid);
 raise notice 'Venue visibility: current and older native writers, exact-name bypass reproduced, six candidate/hash/stale-apply refusals, older-writer manual hold, native approved apply, unchanged event data and rollback passed';
end $visibility$;
rollback;
