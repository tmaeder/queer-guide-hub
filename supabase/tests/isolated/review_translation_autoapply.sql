\set ON_ERROR_STOP on
begin;
create role anon;create role authenticated;create role service_role;
create schema api_private;create schema auth;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('fixture.uid',true),'')::uuid$$;
create function public.assert_admin_or_internal() returns void language plpgsql as $$begin
 if current_user<>'service_role' and not exists(select 1 from pg_roles where rolname=current_user and rolsuper)
 then raise insufficient_privilege;end if;end$$;
create function public.fixture_id(text) returns uuid language sql immutable as $$select md5($1)::uuid$$;
create table public.cities(id uuid primary key,name text default 'Exampletown',description text default 'English description.',
 name_i18n jsonb default '{}',description_i18n jsonb default '{"fr":"French text"}',field_provenance jsonb default '{}',
 duplicate_of_id uuid,merged_into_id uuid,human_reviewed boolean default false,updated_at timestamptz default now());
create table public.countries(like public.cities including all);
create table public.venues(like public.cities including all);
create table public.personalities(like public.cities including all);
alter table public.personalities add visibility text default 'public';
create table public.queer_villages(like public.cities including all);
create table public.hotels(like public.cities including all);
create table public.unified_tags(like public.cities including all);
create function public.tag_curated_change(o jsonb,n jsonb) returns boolean language sql immutable as $$
 select (o-x.keys) is distinct from (n-x.keys) from (
  select coalesce(array_agg(key),'{}'::text[]) keys from jsonb_each(n)
  where key like '%\_i18n' and jsonb_typeof(value)='object' and coalesce(o->key,'{}') <@ value
 ) x
$$;
create function public.fixture_reviewed_tag_guard() returns trigger language plpgsql as $$begin
 if old.human_reviewed and public.tag_curated_change(to_jsonb(old)-'updated_at',to_jsonb(new)-'updated_at')
 then raise exception 'Human reviewed tag changed';end if;
 return new;end$$;
create trigger reviewed_tag_guard before update on public.unified_tags for each row execute function public.fixture_reviewed_tag_guard();
create table public.events(like public.cities including all);
alter table public.events add title text default 'English title',add title_i18n jsonb default '{}';
create table public.news_articles(like public.events including all);
create table public.marketplace_listings(like public.events including all);
create table public.ai_suggestions(id uuid primary key,suggestion_type text default 'translation',status text default 'pending',
 entity_type text default 'cities',entity_id uuid,locale text default 'de',proposed_value jsonb,current_value jsonb,
 source text default 'anthropic',source_model text default 'claude-sonnet-4-6',source_run_id uuid default public.fixture_id('run'),confidence numeric default 0.9,
 reviewer_id uuid,approved_at timestamptz,applied_at timestamptz,rejected_at timestamptz,expires_at timestamptz,
 review_notes text default 'high-risk destination: human review before publishing',
 created_at timestamptz default now(),updated_at timestamptz default now());
create table public.admin_review_repairs(entity_type text,entity_id uuid,reason text,previous_value jsonb,next_value jsonb,created_at timestamptz default now());
create table public.admin_review_cases(id uuid primary key,family text default 'record',active boolean default true,item jsonb,members jsonb,updated_at timestamptz default now());
create table public.content_translations(table_name text,record_id uuid,field_name text,language text,value text,translated_by uuid,editorial_reviewed_by text);
create table public.admin_automations(slug text,enabled boolean);
insert into public.admin_automations values('review_local_maintenance',true);
create function api_private.retry_approved_translation_timeouts(integer,boolean) returns jsonb language sql as $$select '{}'::jsonb$$;
create function api_private.run_review_local_maintenance() returns jsonb language plpgsql as $$begin
 return api_private.retry_approved_translation_timeouts(5,false);end$$;
\ir :native_translation_merge
\ir ../../migrations/99991797346919_review_translation_autoapply.sql
grant usage on schema api_private,auth to anon,authenticated,service_role;
grant select,update on all tables in schema public to service_role;
grant insert on public.admin_review_repairs to service_role;
insert into public.cities(id) select fixture_id('record'||n) from generate_series(1,30)n;
insert into public.ai_suggestions(id,entity_id,proposed_value,current_value,created_at)
 select fixture_id('suggestion'||n),fixture_id('record'||n),'{"field":"description","value":"Deutsche Beschreibung."}',
 '{"value":"English description."}',now()+make_interval(secs=>n) from generate_series(1,30)n;
update public.ai_suggestions set status='approved',approved_at=now(),review_notes='auto-apply failed: timeout' where id=fixture_id('suggestion2');
update public.ai_suggestions set confidence=0.70 where id=fixture_id('suggestion3');
update public.ai_suggestions set confidence=0.700001 where id=fixture_id('suggestion4');
update public.cities set duplicate_of_id=fixture_id('canonical') where id=fixture_id('record5');
update public.cities set description='Changed English.' where id=fixture_id('record6');
update public.cities set description_i18n='{"de":"Human text"}' where id=fixture_id('record7');
update public.cities set description_i18n='{"de":"Deutsche Beschreibung."}' where id=fixture_id('record8');
insert into public.content_translations values('cities',fixture_id('record9'),'description','de','Human text',fixture_id('reviewer'),null);
update public.ai_suggestions set review_notes='Manual hold' where id=fixture_id('suggestion10');
update public.cities set field_provenance='{"description_i18n":{"human_reviewed":true}}' where id=fixture_id('record11');
update public.cities set field_provenance='{"description_i18n":{"de":{"manual_hold":true}}}' where id=fixture_id('record12');
update public.cities set field_provenance='{"description_i18n":{"fr":{"human_reviewed":true}}}' where id=fixture_id('record13');
update public.ai_suggestions set current_value='{"value":""}' where id=fixture_id('suggestion14');
update public.ai_suggestions set locale='en' where id=fixture_id('suggestion15');
update public.ai_suggestions set proposed_value='{"field":"safety_notes","value":"German text"}' where id=fixture_id('suggestion16');
update public.ai_suggestions set source='editor' where id=fixture_id('suggestion17');
update public.ai_suggestions set reviewer_id=fixture_id('reviewer') where id=fixture_id('suggestion18');
update public.ai_suggestions set reviewer_id=fixture_id('reviewer'),status='approved',approved_at=now(),review_notes='Faithful translation approved.' where id=fixture_id('suggestion19');
insert into public.unified_tags(id,merged_into_id,human_reviewed) select fixture_id('record'||n),case when n=20 then fixture_id('canonical') end,true from generate_series(20,23)n;
update public.ai_suggestions set entity_type='unified_tags' where id in(select fixture_id('suggestion'||n) from generate_series(20,23)n);
update public.ai_suggestions set proposed_value='{"field":"name","value":"Beispielstadt"}',current_value='{"value":"Exampletown"}' where id in(fixture_id('suggestion22'),fixture_id('suggestion23'));
update public.ai_suggestions set status='approved',approved_at=now() where id=fixture_id('suggestion23');
update public.cities set description_i18n='null'::jsonb where id=fixture_id('record27');
delete from public.cities where id=fixture_id('record28');
update public.ai_suggestions set expires_at=now()-interval '1 second' where id=fixture_id('suggestion29');
insert into public.admin_review_cases(id,item,members)
 select fixture_id('case'||n),jsonb_build_object('id',fixture_id('suggestion'||n),'queue_type','ai-suggestions'),
 jsonb_build_array(jsonb_build_object('id',fixture_id('suggestion'||n),'queue_type','ai-suggestions')) from generate_series(1,30)n;
update public.admin_review_cases set members='[]' where id=fixture_id('case30');
create temp table before_cities as select * from public.cities;
create function public.fixture_bad_target_write() returns trigger language plpgsql as $$begin
 if new.id=public.fixture_id('record24') then new.description:='Unexpected source mutation';end if;
 if new.id=public.fixture_id('record26') then raise exception using errcode='57014',message='Injected cancellation';end if;
 return new;end$$;
create trigger bad_target_write before update on public.cities for each row execute function public.fixture_bad_target_write();
create function public.fixture_bad_proposal_write() returns trigger language plpgsql as $$begin
 if new.id=public.fixture_id('suggestion25') and new.status='applied' then raise exception 'Injected proposal failure';end if;
 return new;end$$;
create trigger bad_proposal_write before update on public.ai_suggestions for each row execute function public.fixture_bad_proposal_write();
do $checks$
declare r jsonb;n integer;
begin
 r:=api_private.process_automatic_translations(50,true);
 assert jsonb_array_length(r->'results')=28;
 assert not exists(select 1 from public.ai_suggestions where status='applied'),'Preview wrote proposals';
 assert public.auto_apply_ai_translation(fixture_id('suggestion1'))->>'status'='applied','Direct translation failed';
 r:=api_private.process_automatic_translations(50,false);
 assert exists(select 1 from jsonb_array_elements(r->'results')x where x->>'sqlstate'='57014'),'Cancellation was not handled';
 -- Continue after the cancellation; its failed row observes retry backoff.
 perform api_private.process_automatic_translations(50,false);
 foreach n in array array[1,2,4,8,13,19,21,23,27,30] loop
  assert (select status='applied' from public.ai_suggestions where id=fixture_id('suggestion'||n)),format('Not applied: %s; results: %s',n,r);
 end loop;
 foreach n in array array[5,6,7,9,20,28,29] loop
  assert (select status='superseded' from public.ai_suggestions where id=fixture_id('suggestion'||n)),format('Not superseded: %s',n);
 end loop;
 foreach n in array array[3,10,11,12,14,15,16,17,18,22,24,25,26] loop
  assert (select status='pending' from public.ai_suggestions where id=fixture_id('suggestion'||n)),format('Protected proposal changed: %s',n);
 end loop;
 assert not exists(select 1 from public.cities e join before_cities b using(id)
  where to_jsonb(e)-array['description_i18n','updated_at'] is distinct from to_jsonb(b)-array['description_i18n','updated_at']),'English/source facts changed';
 assert (select description_i18n->>'fr'='French text' and description_i18n->>'de'='Deutsche Beschreibung.' from public.cities where id=fixture_id('record1'));
 assert (select description_i18n->>'de'='Human text' from public.cities where id=fixture_id('record7'));
 foreach n in array array[24,25,26] loop
  assert (select description_i18n->>'de' is null from public.cities where id=fixture_id('record'||n)),'Failed write escaped rollback';
 end loop;
 assert (select human_reviewed and description_i18n->>'de'='Deutsche Beschreibung.' from public.unified_tags where id=fixture_id('record21'));
 assert (select count(*)=16 from public.admin_review_repairs where reason='translation_autoapply_case:v1'),'Wrong cases retired';
 assert (select active from public.admin_review_cases where id=fixture_id('case30')),'Malformed membership retired';
 assert api_private.process_automatic_translations(50,false)->'results'='[]'::jsonb,'Immediate retry ignored backoff';
 assert api_private.run_review_local_maintenance() ? 'results','Maintenance still uses obsolete recovery';
 drop trigger bad_target_write on public.cities;
 drop trigger bad_proposal_write on public.ai_suggestions;
 update public.admin_review_repairs set created_at=now()-interval '16 minutes' where reason='translation_autoapply_attempt:v1';
 perform api_private.process_automatic_translations(50,false);
 foreach n in array array[24,25,26] loop
  assert (select status='applied' from public.ai_suggestions where id=fixture_id('suggestion'||n)),'Transient failure stayed stuck';
 end loop;
 update public.admin_automations set enabled=false;
 assert api_private.process_automatic_translations(5,false)->>'skipped'='paused';
 update public.admin_automations set enabled=true;
 assert not has_function_privilege('authenticated','public.auto_apply_ai_translation(uuid)','execute');
 assert not has_function_privilege('anon','api_private.process_automatic_translations(integer,boolean)','execute');
 assert not(select prosecdef from pg_proc where oid='public.auto_apply_ai_translation(uuid)'::regprocedure),'Apply gained definer authority';
 begin perform api_private.process_automatic_translations(51,false);raise exception 'Invalid batch accepted';exception when raise_exception then assert sqlerrm='Invalid translation batch';end;
end $checks$;
do $registry$
declare pair record;record_id uuid;proposal_id uuid;source_record jsonb;result jsonb;
begin
 for pair in select * from (values
  ('unified_tags','name'),('unified_tags','description'),('venues','name'),('venues','description'),
  ('personalities','name'),('personalities','description'),('queer_villages','name'),('queer_villages','description'),
  ('hotels','name'),('hotels','description'),('cities','name'),('cities','description'),
  ('countries','name'),('countries','description'),('events','title'),('events','description'),
  ('news_articles','title'),('marketplace_listings','title'),('marketplace_listings','description')) allowed(target,field)
 loop
  record_id:=fixture_id(pair.target||pair.field);proposal_id:=fixture_id('proposal'||pair.target||pair.field);
  execute format('insert into public.%I(id) values($1) returning to_jsonb(%I)',pair.target,pair.target) into source_record using record_id;
  insert into public.ai_suggestions(id,entity_type,entity_id,status,approved_at,current_value,proposed_value)
  values(proposal_id,pair.target,record_id,'approved',now(),jsonb_build_object('value',source_record->>pair.field),
   jsonb_build_object('field',pair.field,'value','Deutscher Text'));
  result:=public.auto_apply_ai_translation(proposal_id);
  assert result->>'status'='applied',format('Registry pair %s.%s failed: %s',pair.target,pair.field,result);
 end loop;
end $registry$;
do $private_profiles$
declare visibility text;record_id uuid;proposal_id uuid;
begin
 foreach visibility in array array['private','draft'] loop
  record_id:=fixture_id(visibility);proposal_id:=fixture_id('translation'||visibility);
  insert into public.personalities(id,visibility) values(record_id,visibility);
  insert into public.ai_suggestions(id,entity_type,entity_id,status,approved_at,current_value,proposed_value)
  values(proposal_id,'personalities',record_id,'approved',now(),'{"value":"Exampletown"}','{"field":"name","value":"Beispielstadt"}');
  assert public.auto_apply_ai_translation(proposal_id)->>'reason'='private_identity','Private profile was automated';
  assert (select status='approved' from public.ai_suggestions where id=proposal_id);
  assert (select name_i18n='{}'::jsonb from public.personalities where id=record_id);
 end loop;
 assert not exists(select 1 from jsonb_array_elements(api_private.process_automatic_translations(50,true)->'results') r
  where r->>'id' in(fixture_id('translationprivate')::text,fixture_id('translationdraft')::text)), 'Private profiles entered retry queue';
end $private_profiles$;

-- An obsolete locale must not run a retired tag through unrelated write gates.
alter table public.unified_tags add status text default 'active',
 add restoration_review_required boolean default false,add enrichment_status jsonb default '{}';
insert into public.unified_tags(id,status)
 select fixture_id('retired-tag-'||n),'deprecated' from generate_series(1,9)n;
insert into public.ai_suggestions(id,entity_type,entity_id,status,current_value,proposed_value,review_notes)
 select fixture_id('retired-translation-'||n),'unified_tags',fixture_id('retired-tag-'||n),
 case when n=1 then 'pending' else 'approved' end,'{"value":"Exampletown"}',
 '{"field":"name","value":"Beispielstadt"}','' from generate_series(1,9)n;
insert into public.admin_review_cases(id,item,members)
 select fixture_id('retired-case-'||n),jsonb_build_object('id',fixture_id('retired-translation-'||n),'queue_type','tag-enrichment'),
 jsonb_build_array(jsonb_build_object('id',fixture_id('retired-translation-'||n),'queue_type','tag-enrichment'))
 from generate_series(1,9)n;
update public.admin_review_cases set members=members||jsonb_build_array(jsonb_build_object('id',fixture_id('other'),'queue_type','tags'))
 where id=fixture_id('retired-case-2');
update public.unified_tags set restoration_review_required=true where id=fixture_id('retired-tag-3');
update public.unified_tags set human_reviewed=true where id=fixture_id('retired-tag-4');
update public.unified_tags set enrichment_status='{"manual_hold":false}' where id=fixture_id('retired-tag-5');
update public.unified_tags set field_provenance='{"name_i18n":{"de":{"source":"Human"}}}'
 where id=fixture_id('retired-tag-6');
update public.unified_tags set restoration_review_required=null where id=fixture_id('retired-tag-7');
update public.ai_suggestions set review_notes='Manual hold' where id=fixture_id('retired-translation-8');
update public.ai_suggestions set confidence=0.70 where id=fixture_id('retired-translation-9');
create temp table retired_tags_before as select * from public.unified_tags;
create function public.fixture_retired_tag_write() returns trigger language plpgsql as $$begin
 if old.status='deprecated' then raise exception 'Retired dictionary write attempted';end if;
 return new;end$$;
create trigger retired_write_guard before update on public.unified_tags for each row execute function public.fixture_retired_tag_write();
do $$begin
 begin
  perform public.auto_apply_ai_translation(fixture_id('retired-translation-2'));
  raise exception 'Pre-fix retired translation unexpectedly handled';
 exception when raise_exception then assert sqlerrm='Retired dictionary write attempted';end;
 assert (select status='approved' and applied_at is null from public.ai_suggestions where id=fixture_id('retired-translation-2'));
end$$;
\ir ../../migrations/99991797395908_review_retired_tag_translations.sql
do $retired_translations$
declare n integer;result jsonb;audit_count integer;
begin
 foreach n in array array[1,2,4] loop
  result:=public.auto_apply_ai_translation(fixture_id('retired-translation-'||n));
  assert result->>'status'='superseded',format('Obsolete translation not retired: %s',result);
  assert (select applied_at is null and reviewer_id is null from public.ai_suggestions where id=fixture_id('retired-translation-'||n));
 end loop;
 foreach n in array array[3,5,6,7,8,9] loop
  result:=public.auto_apply_ai_translation(fixture_id('retired-translation-'||n));
  assert result->>'status'='skipped',format('Protected retired translation changed: %s: %s',n,result);
  assert (select status='approved' and applied_at is null from public.ai_suggestions where id=fixture_id('retired-translation-'||n));
  assert (select active from public.admin_review_cases where id=fixture_id('retired-case-'||n));
 end loop;
 assert not (select active from public.admin_review_cases where id=fixture_id('retired-case-1'));
 assert not (select active from public.admin_review_cases where id=fixture_id('retired-case-4'));
 assert (select human_reviewed and name_i18n='{}'::jsonb from public.unified_tags where id=fixture_id('retired-tag-4')),
  'Reviewed dictionary changed while retiring its obsolete translation';
 assert (select active from public.admin_review_cases where id=fixture_id('retired-case-2')),'Mixed case closed';
 assert not exists(select 1 from public.unified_tags t full join retired_tags_before b using(id) where to_jsonb(t) is distinct from to_jsonb(b)),
  'Retired translation changed dictionary or other locales';
 select count(*) into audit_count from public.admin_review_repairs where reason='translation_autoapply:v1';
 assert public.auto_apply_ai_translation(fixture_id('retired-translation-1'))->>'status'='superseded';
 assert audit_count=(select count(*) from public.admin_review_repairs where reason='translation_autoapply:v1'),'Replay added audit';
 assert not has_function_privilege('authenticated','public.auto_apply_ai_translation(uuid)','execute');
 update public.admin_automations set enabled=false;
 assert public.auto_apply_ai_translation(fixture_id('retired-translation-3'))->>'reason'='paused';
 update public.admin_automations set enabled=true;
 raise notice 'Retired translations: pre-fix writer failure, audited supersession, immutable reviewed dictionary/locales, restoration/unknown/manual holds, strict >70, mixed cases, replay, pause and ACLs passed';
end $retired_translations$;
set local role service_role;
do $$begin assert public.auto_apply_ai_translation(fixture_id('suggestion1'))->>'status'='applied','Service role failed';end$$;
reset role;
select set_config('fixture.uid',fixture_id('reviewer')::text,true);
do $$begin
 begin perform public.auto_apply_ai_translation(fixture_id('suggestion1'));raise exception 'User actor allowed';exception when raise_exception then assert sqlerrm='Internal actor required';end;
 raise notice 'Automatic translations: strict >70, source comparison, stale/merged retirement, human locales/holds, rollback/cancellation, retry, exact cases, maintenance and ACLs passed';
end$$;
rollback;
