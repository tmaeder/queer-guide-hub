\set ON_ERROR_STOP on
begin;
create role anon;create role authenticated;create role service_role;
create schema api_private;create schema auth;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('fixture.uid',true),'')::uuid$$;
create function public.assert_admin_or_internal() returns void language plpgsql as $$begin
 if current_user<>'service_role' and not exists(select 1 from pg_roles where rolname=current_user and rolsuper)
 then raise insufficient_privilege;end if;end$$;
create function public.fixture_id(text) returns uuid language sql immutable as $$select md5($1)::uuid$$;
create table public.events(id uuid primary key,title text default 'Public event',description text default 'Public English description.',
 title_i18n jsonb default '{}',description_i18n jsonb default '{"fr":"Existing French"}',field_provenance jsonb default '{}',
 status text default 'active',seo_indexable boolean default true,review_status text default 'approved',duplicate_of_id uuid,
 closed_at timestamptz,updated_at timestamptz default now());
create table public.venues(like public.events including all);
create table public.ai_suggestions(id uuid primary key,suggestion_type text default 'translation',status text default 'approved',
 entity_type text default 'events',entity_id uuid,locale text default 'de',proposed_value jsonb,current_value jsonb,
 source text default 'anthropic',source_model text default 'claude-sonnet-4-6',source_run_id uuid default public.fixture_id('run'),confidence numeric(4,3) default 0.9,
 reviewer_id uuid,approved_at timestamptz default now(),applied_at timestamptz,rejected_at timestamptz,expires_at timestamptz,
 review_notes text default 'auto-apply failed: translation write failed: canceling statement due to statement timeout',
 created_at timestamptz default now(),updated_at timestamptz default now());
create table public.admin_review_repairs(entity_type text,entity_id uuid,reason text,previous_value jsonb,next_value jsonb,created_at timestamptz default now());
create table public.content_translations(table_name text,record_id uuid,field_name text,language text,value text,translated_by uuid,editorial_reviewed_by text);
create table public.admin_automations(slug text,enabled boolean);
insert into public.admin_automations values('review_local_maintenance',true);
create function api_private.run_review_local_maintenance() returns jsonb language plpgsql security definer set search_path='' as $$
declare mechanical jsonb:='{}';research jsonb:='{}';begin
 perform public.assert_admin_or_internal();
 if auth.uid() is not null then raise exception 'Internal actor required';end if;
 if exists(select 1 from public.admin_automations where slug='review_local_maintenance' and not enabled)
 then return jsonb_build_object('skipped','paused');end if;
 return jsonb_build_object('mechanical',mechanical,'research',research);
end$$;
\ir :native_translation_merge
\ir ../../migrations/99991797324112_review_translation_timeout_recovery.sql
\ir ../../migrations/99991797324555_review_translation_retry_lookup.sql
grant usage on schema api_private,auth to anon,authenticated,service_role;
grant select,update on public.events,public.venues,public.ai_suggestions to service_role;
grant select,insert on public.admin_review_repairs to service_role;
grant select on public.content_translations,public.admin_automations to service_role;
insert into public.events(id) select fixture_id('record'||n) from generate_series(1,21)n;
insert into public.venues(id) select fixture_id('record'||n) from unnest(array[3,17])n;
insert into public.ai_suggestions(id,entity_id,proposed_value,current_value,created_at)
 select fixture_id('suggestion'||n),fixture_id('record'||n),jsonb_build_object('field','description','value','Öffentliche deutsche Beschreibung.'),
 jsonb_build_object('value','Public English description.'),now()+make_interval(secs=>n) from generate_series(1,21)n;
update public.ai_suggestions set created_at=now()+interval '14.5 seconds' where id=fixture_id('suggestion21');
update public.ai_suggestions set entity_type='venues' where id in(fixture_id('suggestion3'),fixture_id('suggestion17'));
update public.ai_suggestions set proposed_value='{"field":"title","value":"Öffentliche Veranstaltung"}',current_value='{"value":"Public event"}' where id=fixture_id('suggestion2');
update public.ai_suggestions set status='pending',approved_at=null,review_notes='high-risk destination: human review before publishing' where id=fixture_id('suggestion4');
update public.ai_suggestions set reviewer_id=fixture_id('reviewer') where id=fixture_id('suggestion5');
update public.ai_suggestions set review_notes='Manual review required' where id=fixture_id('suggestion6');
update public.events set seo_indexable=false where id=fixture_id('record7');
update public.events set description='English changed since approval.' where id=fixture_id('record8');
update public.events set description_i18n='{"de":"Human translation"}' where id=fixture_id('record9');
update public.events set field_provenance='{"description_i18n":{"de":{"manual_hold":true}}}' where id=fixture_id('record10');
insert into public.content_translations values('events',fixture_id('record11'),'description','de','Human translation',fixture_id('reviewer'),null);
update public.ai_suggestions set entity_type='personalities' where id=fixture_id('suggestion12');
update public.ai_suggestions set expires_at=now()-interval '1 minute' where id=fixture_id('suggestion13');
update public.ai_suggestions set source='editor' where id=fixture_id('suggestion14');
update public.venues set closed_at=now() where id=fixture_id('record17');
update public.events set description_i18n='{"de":"Öffentliche deutsche Beschreibung."}' where id=fixture_id('record18');
update public.ai_suggestions set proposed_value='{"field":"description","value":"Translation with &#038; entity"}' where id=fixture_id('suggestion19');
update public.events set field_provenance='[]' where id=fixture_id('record20');
create temp table before_events as select * from public.events;
create function public.fixture_apply_failure() returns trigger language plpgsql as $$begin
 if new.id=public.fixture_id('suggestion15') and new.status='applied' then raise exception 'Injected status write failure';end if;
 return new;end$$;
create trigger fixture_apply_failure before update on public.ai_suggestions for each row execute function public.fixture_apply_failure();
create function public.fixture_query_cancel() returns trigger language plpgsql as $$begin
 if new.id=public.fixture_id('record21') then return null;end if;
 if new.id=public.fixture_id('record16') then raise exception using errcode='57014',message='Injected query cancellation';end if;
 return new;end$$;
create trigger fixture_query_cancel before update on public.events for each row execute function public.fixture_query_cancel();
do $checks$
declare result jsonb;attempt integer;
begin
 result:=api_private.retry_approved_translation_timeouts(25,true);
 assert result->>'checked'='6' and result->>'applied'='0' and (select count(*)=0 from public.admin_review_repairs),format('Preview/eligibility failure: %s',result);
 assert (select bool_and(status<>'applied') from public.ai_suggestions),'Preview applied a translation';
 result:=api_private.retry_approved_translation_timeouts(25,false);
 assert result->>'applied'='3' and result->>'failed'='3',format('Recovery results: %s',result);
 assert (select count(*)=3 from public.ai_suggestions where status='applied'),'Wrong proposals applied';
 assert (select description_i18n->>'de'='Öffentliche deutsche Beschreibung.' and description_i18n->>'fr'='Existing French' from public.events where id=fixture_id('record1'));
 assert (select title_i18n->>'de'='Öffentliche Veranstaltung' and description_i18n->>'de' is null from public.events where id=fixture_id('record2'));
 assert (select description_i18n->>'de'='Öffentliche deutsche Beschreibung.' from public.venues where id=fixture_id('record3'));
 assert not exists(select 1 from public.events e join before_events b using(id)
  where to_jsonb(e)-array['description_i18n','title_i18n','updated_at'] is distinct from to_jsonb(b)-array['description_i18n','title_i18n','updated_at']), 'English facts changed';
 assert (select description_i18n->>'de' is null from public.events where id=fixture_id('record15')),'Failed status write leaked target translation';
 assert (select description_i18n->>'de' is null from public.events where id=fixture_id('record16')),'Cancellation leaked target translation';
 assert (select count(*)=6 from public.admin_review_repairs),'Missing recovery/failure audit';
 assert (select next_value->>'status'='failed' from public.admin_review_repairs where entity_id=fixture_id('suggestion21')),'Silent no-op reported saved';
 assert (select bool_and(status='approved') from public.ai_suggestions where id in(fixture_id('suggestion15'),fixture_id('suggestion16'))),'Failed attempts changed approval';
 assert api_private.retry_approved_translation_timeouts(25,false)->>'checked'='0','Immediate retry ignored backoff';
 for attempt in 2..3 loop
  update public.admin_review_repairs set created_at=now()-interval '16 minutes';
  result:=api_private.retry_approved_translation_timeouts(25,false);
  assert result->>'failed'='3',format('Retry %s failed: %s',attempt,result);
 end loop;
 update public.admin_review_repairs set created_at=now()-interval '16 minutes';
 assert api_private.retry_approved_translation_timeouts(25,false)->>'checked'='0','Retry ceiling ignored';
 assert (select count(*)=3 from public.admin_review_repairs where entity_id=fixture_id('suggestion15'));
 assert api_private.run_review_local_maintenance() ? 'translations','Maintenance omitted recovery';
 update public.admin_automations set enabled=false;
 assert api_private.retry_approved_translation_timeouts(5,false)->>'skipped'='paused';
 assert api_private.run_review_local_maintenance()->>'skipped'='paused';
 update public.admin_automations set enabled=true;
 begin perform api_private.retry_approved_translation_timeouts(26,false);raise exception 'Invalid batch accepted';exception when raise_exception then assert sqlerrm='Invalid retry batch';end;
 assert not has_function_privilege('anon','api_private.retry_approved_translation_timeouts(integer,boolean)','execute');
 assert not has_function_privilege('authenticated','api_private.retry_approved_translation_timeouts(integer,boolean)','execute');
 assert not has_function_privilege('authenticated','api_private.translation_timeout_retry_eligible(jsonb,jsonb)','execute');
 assert not(select prosecdef from pg_proc where oid='api_private.retry_approved_translation_timeouts(integer,boolean)'::regprocedure),'Recovery gained definer privileges';
end $checks$;
set local role authenticated;
do $$begin
 begin perform api_private.retry_approved_translation_timeouts(5,false);raise exception 'Authenticated retry allowed';exception when insufficient_privilege then null;end;
end$$;
reset role;
set local role service_role;
do $$begin assert api_private.retry_approved_translation_timeouts(5,true)->>'checked'='0','Internal service role failed';end$$;
reset role;
select set_config('fixture.uid',fixture_id('reviewer')::text,true);
do $$begin
 begin perform api_private.retry_approved_translation_timeouts(5,false);raise exception 'User actor allowed';exception when raise_exception then assert sqlerrm='Internal actor required';end;
 raise notice 'Translation timeout recovery: public approved records, source/locale/hold guards, dry run, title/description writes, retained locales, transactional rollback, cancellation, backoff, attempt ceiling, maintenance pause and ACLs passed';
end$$;
rollback;
