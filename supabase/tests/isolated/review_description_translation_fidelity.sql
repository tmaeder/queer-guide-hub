-- Run through run_review_publisher_venue_references.py for native apply/finish/reconcile definitions.
\set ON_ERROR_STOP on
begin;
create role anon;create role authenticated;create role service_role;
create schema api_private;
create table public.review_field_registry(id integer);
create table public.entity_review_queue(id uuid);
create table public.admin_review_cases(id uuid primary key,family text,item jsonb,members jsonb,fingerprint text default 'initial',active boolean default true);
create table public.admin_review_automation_jobs(case_id uuid primary key,fingerprint text default 'initial',status text default 'running',
 lease_token uuid,lease_expires_at timestamptz default now()+interval '1 hour',next_attempt_at timestamptz default now(),attempts integer default 1,
 outcome jsonb default '{}',updated_at timestamptz default now());
create table public.admin_automations(slug text,enabled boolean);
insert into public.admin_automations values('review_jev',true);
create table public.admin_review_sources(queue_key text,active boolean,view_name text);
create table public.admin_review_repairs(entity_type text,entity_id uuid,reason text,previous_value jsonb,next_value jsonb);
create table public.admin_review_decisions(queue_key text,item_id uuid,actor_id uuid,actor_kind text default 'automation',decision text,notes text);
create table public.admin_review_automation_audit(case_id uuid,input_hash text,policy_version text,model text,decision jsonb,evidence jsonb,previous_value jsonb,next_value jsonb);
create table public.cities(id uuid primary key,name text,description text,description_i18n jsonb default '{"fr":"Existing French text"}',
 field_provenance jsonb default '{"description_i18n":{"fr":{"human_reviewed":true,"source":"human"}}}',seo_indexable boolean default true,
 shell_status text default 'real',duplicate_of_id uuid,updated_at timestamptz default now());
create table public.countries(like public.cities including all);
create table public.ai_suggestions(id uuid primary key,entity_id uuid,entity_type text default 'cities',locale text default 'de',
 suggestion_type text default 'translation',status text default 'pending',reviewer_id uuid,review_notes text default 'high-risk destination: human review before publishing',
 current_value jsonb,proposed_value jsonb,approved_at timestamptz,applied_at timestamptz,rejected_at timestamptz,expires_at timestamptz,updated_at timestamptz default now());
create table public.content_translations(table_name text,record_id uuid,field_name text,language text,value text,translated_by uuid,editorial_reviewed_by text);
create view public.source_ai as select id from public.ai_suggestions where status in('pending','approved') and applied_at is null;
insert into public.admin_review_sources values('ai-suggestions',true,'source_ai');
create function api_private.assert_jev_internal() returns void language sql as $$select$$;
create function api_private.jev_record(t text,i uuid,p_lock boolean default false) returns jsonb language plpgsql as $$
declare result jsonb;begin
 if t not in('cities','countries','ai_suggestions') then return null;end if;
 execute format('select to_jsonb(r) from public.%I r where id=$1'||case when p_lock then ' for update' else '' end,t) into result using i;
 return result;end$$;
create function public._review_risk_blocked(text,text,uuid) returns boolean language sql immutable as $$select $2='protected'$$;
create function api_private.jev_public_record(jsonb) returns jsonb language sql immutable as $$select $1$$;
create function api_private.jev_context(p_case uuid,p_lock boolean default false) returns jsonb language plpgsql as $fn$
declare c public.admin_review_cases;q text;s jsonb;e jsonb;rawrel jsonb:='{}';rel jsonb;full_input jsonb;candidates jsonb;
begin
 select * into strict c from public.admin_review_cases where id=p_case and active;
 q:=c.item->>'queue_type';
 s:=api_private.jev_record('ai_suggestions',(c.item->>'id')::uuid,p_lock);
 e:=api_private.jev_record(s->>'entity_type',(s->>'entity_id')::uuid,p_lock);
 select coalesce(jsonb_object_agg(key,case when key in('publisher_sources','category_source') then value else api_private.jev_public_record(value) end),'{}') into rel from jsonb_each(rawrel);
 full_input:=jsonb_build_object('source',s,'record',e,'related',rawrel,'fingerprint',c.fingerprint);
 candidates:=jsonb_build_array(jsonb_build_object('id','reject','action','reject','payload','{}'::jsonb,'explanation','Reject invalid proposal'));
 if q='fixture-approval' then candidates:=candidates||jsonb_build_array(jsonb_build_object('id','approve','action','approve','payload','{}'::jsonb));end if;
 if q like 'quality-%' and s is not null and public._review_risk_blocked(s->>'entity_type',s->>'field',(s->>'entity_id')::uuid) then
 select jsonb_agg(x) into candidates from jsonb_array_elements(candidates)x where x->>'action'<>'approve';end if;
 return jsonb_build_object('item',c.item,'record',e,'proposal',s,'related',rel,'candidates',candidates,'urls','[]'::jsonb,'input_hash',md5(full_input::text));
end $fn$;
\ir :native_review_functions
\ir ../../migrations/99991797263400_review_description_translation_fidelity.sql
create schema cron;
create table cron.job(jobname text primary key,schedule text,command text);
insert into cron.job values('review_queue_autoapprove','2-59/5 * * * *','SELECT public.run_review_queue_autoapprove(2000,0.80);');
create function cron.schedule(text,text,text) returns bigint language plpgsql as $$begin
 insert into cron.job values($1,$2,$3) on conflict(jobname) do update set schedule=excluded.schedule,command=excluded.command;return 1;end$$;
create table public.fixture_threshold_rows(confidence numeric,batchable boolean,entity_type text default 'tag',field text default 'name',entity_id uuid);
insert into public.fixture_threshold_rows(confidence,batchable) values(0.7,true),(0.700001,true),(0.8,true),(0.95,true),(0.99,false);
insert into public.fixture_threshold_rows(confidence,batchable,entity_type,field) values(0.99,false,'city','safety_notes');
create function public.run_review_queue_autoapprove(p_batch integer default 2000,p_min_confidence numeric default 0.9)
 returns jsonb language plpgsql as $$declare r record;v_confirm boolean;applied integer:=0;begin
 for r in select q.* from public.fixture_threshold_rows q cross join lateral(select q.batchable)g
  where q.confidence >= p_min_confidence AND (g.batchable OR (q.entity_type, q.field) = ('city', 'safety_notes')) loop
  v_confirm := public._review_risk_blocked(r.entity_type, r.field, r.entity_id);
  applied:=applied+1;
 end loop;return jsonb_build_object('applied',applied);end$$;
create function public.run_dedup_review_autoapprove(p_min_confidence numeric default 0.8,p_limit integer default 200)
 returns jsonb language sql as $$select jsonb_build_object('applied',count(*)) from public.fixture_threshold_rows q where q.confidence >= p_min_confidence and q.batchable$$;
create function api_private.triage_bulk_approve_high_conf(p_min_confidence numeric default 0.8,p_content_types text[] default null,p_user_id uuid default null,p_dry_run boolean default false)
 returns jsonb language sql as $$select jsonb_build_object('approved',count(*)) from public.fixture_threshold_rows q where q.confidence >= p_min_confidence and q.batchable$$;
create function public.triage_bulk_approve_high_conf(p_min_confidence numeric default 0.8,p_content_types text[] default null,p_user_id uuid default null,p_dry_run boolean default false)
 returns jsonb language sql as $$select api_private.triage_bulk_approve_high_conf($1,$2,$3,$4)$$;
revoke all on function public.run_review_queue_autoapprove(integer,numeric) from public,anon,authenticated;
\ir ../../migrations/99991797326129_review_approval_threshold_seventy.sql
do $$begin
 assert public.run_review_queue_autoapprove()->>'applied'='3','Field approval default/boundary or hold changed';
 assert public.run_review_queue_autoapprove(2000,0.8)->>'applied'='1','Explicit field threshold was not exclusive';
 insert into public.fixture_threshold_rows(confidence,batchable,field) values(0.99,true,'protected');
 assert public.run_review_queue_autoapprove()->>'applied'='3','Risk-gated field was machine-confirmed';
 delete from public.fixture_threshold_rows where field='protected';
 assert public.run_dedup_review_autoapprove()->>'applied'='3','Dedup threshold drifted';
 assert api_private.triage_bulk_approve_high_conf()->>'approved'='3','Bulk threshold drifted';
 assert public.triage_bulk_approve_high_conf()->>'approved'='3','Public bulk default drifted';
 assert not has_function_privilege('authenticated','public.run_review_queue_autoapprove(integer,numeric)','execute'),'Policy expanded worker access';
 assert (select schedule='2-59/5 * * * *' and command like '%0.70%' from cron.job where jobname='review_queue_autoapprove'),'Cron threshold/cadence drifted';
end$$;
create function public.fixture_id(text) returns uuid language sql immutable as $$select md5($1)::uuid$$;
insert into public.cities(id,name,description) select fixture_id('city'||n),'Exampletown',
 'Exampletown is a city beside a lake in Switzerland, north of the railway station.' from generate_series(1,2)n;
insert into public.ai_suggestions(id,entity_id,current_value,proposed_value)
 select fixture_id('suggestion'||n),c.id,jsonb_build_object('value',c.description),
 jsonb_build_object('field','description','value','Exampletown ist eine Stadt an einem See in der Schweiz, nördlich des Bahnhofs.')
 from generate_series(1,2)n join public.cities c on c.id=fixture_id('city'||n);
insert into public.admin_review_cases(id,family,item,members)
 select fixture_id('case'||n),'record',jsonb_build_object('id',s.id,'queue_type','ai-suggestions','entity_id',s.entity_id,'risk','integrity'),
 jsonb_build_array(jsonb_build_object('id',s.id,'queue_type','ai-suggestions')) from generate_series(1,2)n
 join public.ai_suggestions s on s.id=fixture_id('suggestion'||n);
insert into public.admin_review_automation_jobs(case_id,lease_token) select fixture_id('case'||n),fixture_id('lease'||n) from generate_series(1,2)n;
create function public.fixture_answer(choice text,options text[] default array['faithful','changed','unclear']) returns jsonb language sql immutable as $$
 select jsonb_build_object('type','choice','choice',choice,'confidence',1,'probabilities',
  (select jsonb_object_agg(option,case when option=choice then 1 else 0 end) from unnest(options)option))$$;
create function public.fixture_evaluation() returns jsonb language sql immutable as $$select jsonb_build_object('evaluation',jsonb_build_object('model','fixture-jev',
 'answers',jsonb_build_object('translation_fidelity',public.fixture_answer('faithful'),
 'translation_language',public.fixture_answer('requested',array['requested','different','unclear']),
 'translation_scope',public.fixture_answer('descriptive',array['descriptive','protected','unclear']))))$$;
insert into public.admin_review_cases(id,family,item,members) values(fixture_id('case3'),'record',
 jsonb_build_object('id',fixture_id('suggestion1'),'queue_type','fixture-approval','entity_id',fixture_id('city1'),'risk','integrity'),'[]');
insert into public.admin_review_automation_jobs(case_id,lease_token) values(fixture_id('case3'),fixture_id('lease3'));
do $threshold_boundaries$
declare score numeric;answers jsonb;name text;choice text;ctx jsonb;result jsonb;evidence jsonb;
begin
 evidence:=jsonb_build_array(jsonb_build_object('url','https://queer.guide/admin','retrieved_at',now(),'text','Synthetic current source evidence'));
 foreach score in array array[0.7,0.700001] loop
  answers:=public.fixture_evaluation()#>'{evaluation,answers}';
  foreach name in array array['translation_fidelity','translation_language','translation_scope'] loop
   choice:=answers#>>array[name,'choice'];
   answers:=jsonb_set(answers,array[name,'probabilities'],(select jsonb_object_agg(key,case when key=choice then score else (1-score)/2 end)
    from jsonb_object_keys(answers#>array[name,'probabilities']) key));
  end loop;
  assert api_private.jev_description_translation_candidate(answers,0.7) is not distinct from case when score>0.7 then 'approve_translation' else null end;
  ctx:=api_private.jev_context(fixture_id('case1'),false);
  if score=0.7 then
   begin
    perform public.finish_jev_review_job(fixture_id('case1'),fixture_id('lease1'),ctx->>'input_hash',
     jsonb_build_object('evaluation',jsonb_build_object('model','fixture-jev','answers',answers)),evidence,true);
    raise exception 'Exact 70 percent translation passed';
   exception when raise_exception then assert sqlerrm='Translation fidelity is unverified';end;
  else
   result:=public.finish_jev_review_job(fixture_id('case1'),fixture_id('lease1'),ctx->>'input_hash',
    jsonb_build_object('evaluation',jsonb_build_object('model','fixture-jev','answers',answers)),evidence,true);
   assert result->>'status'='preview',format('Above 70 percent translation refused: %s',result);
  end if;
  update public.admin_review_automation_jobs set status='running',lease_token=fixture_id('lease1') where case_id=fixture_id('case1');
  answers:=jsonb_build_object('decision',public.fixture_answer('approve',array['approve','abstain']),
   'support',public.fixture_answer('supported',array['supported','missing','conflicting']),
   'support_approve',public.fixture_answer('supported',array['supported','missing','conflicting']),
   'risk',public.fixture_answer('routine',array['routine','human','sensitive']));
  foreach name in array array['decision','support','risk','support_approve'] loop
   choice:=answers#>>array[name,'choice'];
   answers:=jsonb_set(answers,array[name,'confidence'],'0.4'::jsonb);
   answers:=jsonb_set(answers,array[name,'probabilities'],(select jsonb_object_agg(key,case when key=choice then score
    else (1-score)/((select count(*) from jsonb_object_keys(answers#>array[name,'probabilities']))-1) end)
    from jsonb_object_keys(answers#>array[name,'probabilities']) key));
  end loop;
  ctx:=api_private.jev_context(fixture_id('case3'),false);
  if score=0.7 then
   begin
    perform public.finish_jev_review_job(fixture_id('case3'),fixture_id('lease3'),ctx->>'input_hash',
     jsonb_build_object('evaluation',jsonb_build_object('model','fixture-jev','answers',answers)),evidence,true);
    raise exception 'Exact 70 percent generic approval passed';
   exception when raise_exception then assert sqlerrm='Unverified model confidence';end;
  else
   result:=public.finish_jev_review_job(fixture_id('case3'),fixture_id('lease3'),ctx->>'input_hash',
    jsonb_build_object('evaluation',jsonb_build_object('model','fixture-jev','answers',answers)),evidence,true);
   assert result->>'status'='preview',format('Above 70 percent generic approval refused: %s',result);
  end if;
  update public.admin_review_automation_jobs set status='running',lease_token=fixture_id('lease3') where case_id=fixture_id('case3');
 end loop;
 assert (select count(*)=0 from public.admin_review_repairs),'Threshold preview mutated content';
end $threshold_boundaries$;
do $mapping$
declare fidelity text;language text;scope text;answers jsonb;expected text;
begin
 foreach fidelity in array array['faithful','changed','unclear'] loop
 foreach language in array array['requested','different','unclear'] loop
 foreach scope in array array['descriptive','protected','unclear'] loop
  answers:=jsonb_build_object('translation_fidelity',public.fixture_answer(fidelity),
   'translation_language',public.fixture_answer(language,array['requested','different','unclear']),
   'translation_scope',public.fixture_answer(scope,array['descriptive','protected','unclear']));
  expected:=case when scope<>'descriptive' then null when fidelity='changed' or language='different' then 'reject'
   when fidelity='faithful' and language='requested' then 'approve_translation' else null end;
  assert api_private.jev_description_translation_candidate(answers,0.97) is not distinct from expected,format('Translation mapping mismatch %s/%s/%s',fidelity,language,scope);
 end loop;end loop;end loop;
 answers:=public.fixture_evaluation()#>'{evaluation,answers}';
 assert api_private.jev_description_translation_candidate(jsonb_set(answers,'{translation_fidelity,confidence}','0.5'),0.97)='approve_translation';
 assert api_private.jev_description_translation_candidate(answers,0.5) is null;
 assert not has_function_privilege('authenticated','api_private.jev_description_translation_candidate(jsonb,numeric)','execute');
end $mapping$;
do $guards$
declare s jsonb;e jsonb;bad jsonb;changes jsonb;
begin
 select to_jsonb(a) into s from public.ai_suggestions a where id=fixture_id('suggestion1');
 select to_jsonb(c) into e from public.cities c where id=fixture_id('city1');
 assert api_private.jev_description_translation_source(s,e) is not null, 'Public descriptive translation refused';
 foreach changes in array array[
  '{"review_notes":"Manual hold"}'::jsonb,jsonb_build_object('reviewer_id',fixture_id('human')),'{"status":"approved"}',
  '{"entity_type":"personalities"}','{"locale":"en"}','{"locale":"invalid-locale"}','{"current_value":{"value":"Stale source"}}',
  '{"proposed_value":{"field":"safety_notes","value":"New claim"}}','{"proposed_value":{"field":"description","value":4}}',
  jsonb_build_object('expires_at',now()-interval '1 day'),jsonb_build_object('applied_at',now()),jsonb_build_object('rejected_at',now()),
  jsonb_build_object('proposed_value',jsonb_build_object('field','description','value',repeat('x',18001)))
 ] loop assert api_private.jev_description_translation_source(s||changes,e) is null, 'Source guard bypassed';end loop;
 foreach changes in array array[
  '{"seo_indexable":false}'::jsonb,'{"shell_status":"placeholder"}',jsonb_build_object('duplicate_of_id',fixture_id('merged')),
  '{"description":"Edited English"}','{"description_i18n":{"de":"Existing manual translation"}}','{"description_i18n":[]}',
  '{"field_provenance":{"description_i18n":{"human_reviewed":true}}}',
  '{"field_provenance":{"description_i18n":{"de":{"manual_hold":true}}}}',
  '{"field_provenance":{"description_i18n":{"de":{"source":"human"}}}}'
 ] loop assert api_private.jev_description_translation_source(s,e||changes) is null, 'Destination guard bypassed';end loop;
 insert into public.content_translations values('cities',fixture_id('city1'),'description','de','Editorial translation',fixture_id('editor'),'Editor');
 assert api_private.jev_description_translation_source(s,e) is null, 'Editorial translation overwritten';
 bad:=api_private.jev_context(fixture_id('case1'),false);
 assert bad->>'blocker'='protected_review' and bad->'record'='null'::jsonb and bad->'candidates'='[]'::jsonb, 'Editorial hold reached generic rejection';
 delete from public.content_translations;
 update public.ai_suggestions set review_notes='Manual hold' where id=fixture_id('suggestion1');
 bad:=api_private.jev_context(fixture_id('case1'),false);
 assert bad->>'blocker'='protected_review' and bad->'candidates'='[]'::jsonb, 'Manual hold reached generic rejection';
 update public.ai_suggestions set review_notes='high-risk destination: human review before publishing' where id=fixture_id('suggestion1');
 assert not has_function_privilege('anon','api_private.jev_description_translation_source(jsonb,jsonb)','execute');
 assert not has_function_privilege('authenticated','api_private.jev_description_translation_source(jsonb,jsonb)','execute');
 assert not has_function_privilege('authenticated','api_private.jev_description_translation_protected(jsonb,jsonb)','execute');
end $guards$;
do $flow$
declare ctx jsonb;result jsonb;evaluation jsonb:=public.fixture_evaluation();evidence jsonb;before_record jsonb;mutation jsonb;
begin
 ctx:=api_private.jev_context(fixture_id('case1'),false);
 assert jsonb_array_length(ctx->'candidates')=2 and jsonb_typeof(ctx#>'{related,translation_source}')='object', 'Qualified approval or source missing';
 evidence:=jsonb_build_array(jsonb_build_object('url','https://queer.guide/admin','retrieved_at',now(),'kind','translation_source','text',(ctx#>'{related,translation_source}')::text));
 select to_jsonb(c) into before_record from public.cities c where id=fixture_id('city1');
 result:=public.finish_jev_review_job(fixture_id('case1'),fixture_id('lease1'),ctx->>'input_hash',evaluation,evidence,true);
 assert result->>'status'='preview' and (select status='pending' from public.ai_suggestions where id=fixture_id('suggestion1'));
 assert before_record=(select to_jsonb(c) from public.cities c where id=fixture_id('city1')), 'Preview wrote translation';
 update public.admin_review_automation_jobs set status='running',lease_token=fixture_id('lease1'),lease_expires_at=now()+interval '1 hour' where case_id=fixture_id('case1');
 for mutation in select value from jsonb_array_elements(jsonb_build_array(
  evaluation#-'{evaluation,answers,translation_fidelity}',
  jsonb_set(evaluation,'{evaluation,answers,translation_fidelity}',public.fixture_answer('unclear')),
  jsonb_set(evaluation,'{evaluation,answers,translation_fidelity,confidence}','2'),
  jsonb_set(evaluation,'{evaluation,answers,translation_fidelity,probabilities,faithful}','0.5')
 )) loop
  begin perform public.finish_jev_review_job(fixture_id('case1'),fixture_id('lease1'),ctx->>'input_hash',mutation,evidence,false);
   raise exception 'Missing fidelity refusal';
  exception when others then if sqlerrm<>'Translation fidelity is unverified' then raise;end if;end;
 end loop;
 update public.cities set description='Edited English while review was running.' where id=fixture_id('city1');
 result:=public.finish_jev_review_job(fixture_id('case1'),fixture_id('lease1'),ctx->>'input_hash',evaluation,evidence,false);
 assert result->>'status'='stale', 'Stale source applied';
 update public.cities set description=before_record->>'description',description_i18n=description_i18n||'{"de":"Manual edit during review"}' where id=fixture_id('city1');
 update public.admin_review_automation_jobs set status='running',lease_token=fixture_id('lease1') where case_id=fixture_id('case1');
 result:=public.finish_jev_review_job(fixture_id('case1'),fixture_id('lease1'),ctx->>'input_hash',evaluation,evidence,false);
 assert result->>'status'='stale' and (select description_i18n->>'de'='Manual edit during review' from public.cities where id=fixture_id('city1')), 'Concurrent manual translation overwritten';
 update public.cities set description_i18n=description_i18n-'de' where id=fixture_id('city1');
 update public.admin_review_automation_jobs set status='running',lease_token=fixture_id('lease1') where case_id=fixture_id('case1');
 update public.admin_automations set enabled=false;
 result:=public.finish_jev_review_job(fixture_id('case1'),fixture_id('lease1'),ctx->>'input_hash',evaluation,evidence,false);
 assert result->>'status'='paused';
 update public.admin_automations set enabled=true;
 update public.admin_review_automation_jobs set status='running',lease_token=fixture_id('lease1') where case_id=fixture_id('case1');
 ctx:=api_private.jev_context(fixture_id('case1'),false);
 result:=public.finish_jev_review_job(fixture_id('case1'),fixture_id('lease1'),ctx->>'input_hash',evaluation,evidence,false);
 assert result->>'status'='applied', 'Atomic translation failed';
 assert (select status='applied' and reviewer_id is null and applied_at is not null from public.ai_suggestions where id=fixture_id('suggestion1'));
 assert (select description=before_record->>'description' and description_i18n->>'fr'='Existing French text'
  and description_i18n->>'de'=(select proposed_value->>'value' from public.ai_suggestions where id=fixture_id('suggestion1'))
  and field_provenance#>>'{description_i18n,fr,human_reviewed}'='true' and field_provenance#>>'{description_i18n,de,human_reviewed}'='false'
  from public.cities where id=fixture_id('city1')), 'Facts, other locales or human provenance changed';
 assert (select count(*) from public.admin_review_repairs)=1 and (select count(*) from public.admin_review_automation_audit)=1;
 assert (select decision->>'decision_threshold'='0.7' and decision->>'decision_comparison'='>' from public.admin_review_automation_audit),'Applied approval omitted native threshold audit';
 assert not(select active from public.admin_review_cases where id=fixture_id('case1')), 'Applied source case stayed active';
 assert public.finish_jev_review_job(fixture_id('case1'),fixture_id('lease1'),ctx->>'input_hash',evaluation,evidence,false)->>'status'='stale';
end $flow$;
create function public.fixture_apply_failure() returns trigger language plpgsql as $$begin
 if new.id=public.fixture_id('suggestion2') and new.status='applied' then raise exception 'Fixture apply failure';end if;return new;end$$;
create trigger fixture_apply_failure before update on public.ai_suggestions for each row execute function public.fixture_apply_failure();
do $rollback$
declare ctx jsonb;result jsonb;before_record jsonb;
begin
 select to_jsonb(c) into before_record from public.cities c where id=fixture_id('city2');
 ctx:=api_private.jev_context(fixture_id('case2'),false);
 result:=public.finish_jev_review_job(fixture_id('case2'),fixture_id('lease2'),ctx->>'input_hash',public.fixture_evaluation(),
  jsonb_build_array(jsonb_build_object('url','https://queer.guide/admin','retrieved_at',now(),'text','Synthetic fidelity evidence')),false);
 assert result->>'status'='blocked' and result->>'reason' like '%Fixture apply failure%',format('Expected injected rollback, got %s',result);
 assert before_record=(select to_jsonb(c) from public.cities c where id=fixture_id('city2')), 'Failed apply leaked locale/provenance changes';
 assert (select status='pending' from public.ai_suggestions where id=fixture_id('suggestion2'));
 assert (select count(*) from public.admin_review_repairs)=1 and (select count(*) from public.admin_review_automation_audit)=1, 'Failed apply leaked audit';
 assert (select active from public.admin_review_cases where id=fixture_id('case2'));
 raise notice 'Description translations: 22 source/destination refusals, 27 primitive decision combinations and independent fidelity gate, preview, stale source/manual edits, pauses, native atomic apply/merge/reconcile, immutable English/other locales, idempotence, rollback and ACLs passed';
end $rollback$;
insert into public.ai_suggestions(id,entity_id,locale,current_value,proposed_value)
 select fixture_id('threshold-suggestion'||n),fixture_id('city2'),'es',jsonb_build_object('value',c.description),
 jsonb_build_object('field','description','value','Exampletown es una ciudad junto a un lago en Suiza, al norte de la estación de tren.')
 from generate_series(4,9)n join public.cities c on c.id=fixture_id('city2');
update public.ai_suggestions set review_notes='Manual translation hold' where id=fixture_id('threshold-suggestion6');
insert into public.admin_review_cases(id,family,item,members,fingerprint)
 select fixture_id('threshold-case'||n),'record',jsonb_build_object('id',fixture_id('threshold-suggestion'||n),
 'queue_type','ai-suggestions','entity_id',fixture_id('city2'),'risk',case when n=9 then 'safety' else 'integrity' end),'[]',
 case when n=5 then 'changed' else 'initial' end from generate_series(4,9)n;
insert into public.admin_review_automation_jobs(case_id,status,outcome)
 select fixture_id('threshold-case'||n),'blocked',public.fixture_evaluation()||jsonb_build_object('reason','protected_review')
 from generate_series(4,9)n;
update public.admin_review_automation_jobs set outcome=jsonb_set(outcome,'{evaluation,answers,translation_scope,probabilities}',
 '{"descriptive":0.8,"protected":0.1,"unclear":0.1}') where case_id=fixture_id('threshold-case4');
update public.admin_review_automation_jobs set outcome=jsonb_set(outcome,'{evaluation,answers,translation_scope}',
 public.fixture_answer('protected',array['descriptive','protected','unclear'])) where case_id=fixture_id('threshold-case7');
update public.admin_review_automation_jobs set outcome=jsonb_set(outcome,'{evaluation,answers,translation_fidelity,probabilities}',
 '{"faithful":0.7,"changed":0.15,"unclear":0.15}') where case_id=fixture_id('threshold-case8');
\ir :threshold_retry_policy
\ir :threshold_retry_policy
do $$begin
 assert (select status='retry' and attempts=0 and outcome->>'policy_upgrade'='approval_above_70:v1' from public.admin_review_automation_jobs where case_id=fixture_id('threshold-case4')),'Qualified policy retry was not queued';
 assert (select bool_and(status='blocked') from public.admin_review_automation_jobs where case_id in(
  fixture_id('threshold-case5'),fixture_id('threshold-case6'),fixture_id('threshold-case7'),fixture_id('threshold-case8'),fixture_id('threshold-case9'))),'Stale, manual, protected, boundary or safety case requeued';
 assert (select count(*)=1 from public.admin_review_repairs where reason='approval_threshold_retry:v1'),'Policy retry audit/idempotence failed';
 raise notice 'Above-70 policy: legacy worker/cron defaults and exclusions, native generic/translation boundary previews, unchanged rejection/safety gates, qualified retry, stale/manual/protected/safety preservation and idempotent retry audit passed';
end$$;
rollback;
