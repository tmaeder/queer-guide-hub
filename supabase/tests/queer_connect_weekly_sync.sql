-- Rollback integration checks for the Queer Connect source pipeline.
begin;
-- Isolate fixtures from live source work; the transaction always rolls back.
delete from public.queer_connect_source_records;
delete from public.queer_connect_sync_cursors;
do $test$
declare run1 uuid;run2 uuid;run3 uuid;owner1 uuid:=gen_random_uuid();owner2 uuid:=gen_random_uuid();c jsonb;a jsonb;sid text;pid uuid;original jsonb;event_id uuid;canonical uuid;begin
 if has_function_privilege('anon','public.queer_connect_apply(uuid,integer)','EXECUTE')or has_table_privilege('anon','public.queer_connect_source_records','SELECT')then raise exception'anonymous source access is not restricted';end if;
 insert into public.pipeline_runs(pipeline_id,pipeline_name,status)select id,name,'queued'from public.pipeline_definitions where name='queer-connect-weekly'returning id into run1;
 insert into public.pipeline_runs(pipeline_id,pipeline_name,status)select id,name,'queued'from public.pipeline_definitions where name='queer-connect-weekly'returning id into run2;
 insert into public.pipeline_runs(pipeline_id,pipeline_name,status)select id,name,'queued'from public.pipeline_definitions where name='queer-connect-weekly'returning id into run3;
 c:=public.queer_connect_claim('listings',run1,owner1);
 perform public.queer_connect_stage_page('listings',run1,owner1,1,2,2,'[{"raw":{"id":900000001,"name":"Fixture one","views_count":2},"normalized":{"sourceId":"listing:900000001","entityType":"organization","name":"Fixture one","metadata":{"validation_errors":[]}}}]');
 begin perform public.queer_connect_claim('listings',run2,owner2);raise exception'lease should reject overlapping collector';exception when others then if SQLERRM='lease should reject overlapping collector'then raise;end if;end;
 update public.queer_connect_sync_cursors set status='failed',lease_until=null where kind='listings';
 c:=public.queer_connect_claim('listings',run2,owner2);
 if(c->>'next_page')::int<>2 then raise exception'failed collector did not resume';end if;
 perform public.queer_connect_stage_page('listings',run2,owner2,2,2,2,'[{"raw":{"id":900000002,"name":"Fixture two"},"normalized":{"sourceId":"listing:900000002","entityType":"personality","name":"Fixture two","metadata":{"validation_errors":[],"classification_required":true}}}]');
 a:=public.queer_connect_apply(run2,100);
 if(a->>'review')::int<>2 or exists(select 1 from public.organizations where name='Fixture one')then raise exception'new profiles did not remain in review';end if;
 if exists(select 1 from public.ingestion_staging where source_entity_id in('listing:900000001','listing:900000002')and(ai_validation_status<>'needs_review'or review_status<>'pending_review'))then raise exception'review gate missing';end if;
 c:=public.queer_connect_claim('listings',run2,owner2);if(c->>'done')::boolean is not true then raise exception'completed node was not idempotent';end if;
 c:=public.queer_connect_claim('listings',run3,owner2);
 perform public.queer_connect_stage_page('listings',run3,owner2,1,2,2,'[{"raw":{"id":900000001,"name":"Fixture one","views_count":99},"normalized":{"sourceId":"listing:900000001","entityType":"organization","name":"Fixture one","metadata":{"validation_errors":[]}}}]');
 perform public.queer_connect_stage_page('listings',run3,owner2,2,2,2,'[{"raw":{"id":900000002,"name":"Fixture two"},"normalized":{"sourceId":"listing:900000002","entityType":"personality","name":"Fixture two","metadata":{"validation_errors":[],"classification_required":true}}}]');
 a:=public.queer_connect_apply(run3,100);if(a->>'items')::int<>0 then raise exception'volatile views created duplicate work';end if;
 insert into public.personalities(name,profession,visibility,website_url,field_provenance,enrichment_status)values('QC reviewed fixture','Artist','draft',null,'{"draft_profile_review":{"fixture":true}}','{"draft_profile_review":{"fixture":true}}')returning id into pid;
 select to_jsonb(p)into original from public.personalities p where id=pid;
 sid:='listing:900000003';
 insert into public.queer_connect_source_records(source_id,kind,targets)values(sid,'listings',jsonb_build_array(jsonb_build_object('table','personalities','id',pid)));
 update public.queer_connect_source_records set normalized_data=jsonb_build_object('sourceId',sid,'entityType','personality','name','Malicious source rename','contacts',jsonb_build_object('website','https://wrong.example.org/'),'metadata',jsonb_build_object('validation_errors','[]'::jsonb)),pending=true where source_id=sid;
 perform public.queer_connect_apply(run3,100);
 if(select to_jsonb(p)from public.personalities p where id=pid)is distinct from original then raise exception'reviewed profile was modified';end if;
 if not exists(select 1 from public.queer_connect_source_records where source_id=sid and disposition='synced')then raise exception'known identity was not source matched';end if;
 insert into public.events(title,start_date,end_date,timezone,event_type,review_status)values('QC event fixture','2030-01-01 18:00Z','2030-01-01 19:00Z','UTC','other','pending')returning id into event_id;
 insert into public.queer_connect_source_records(source_id,kind,targets,previous_normalized_data,normalized_data,pending)values('event:900000004','events',jsonb_build_array(jsonb_build_object('table','events','id',event_id)),'{"name":"QC event fixture","start_date":"2030-01-01T18:00:00Z","end_date":"2030-01-01T19:00:00Z"}','{"name":"QC event fixture","start_date":"2030-01-02T18:00:00Z","end_date":"2030-01-02T19:00:00Z","timezone":"UTC","metadata":{"validation_errors":[]}}',true);
 perform public.queer_connect_apply(run3,100);
 if(select start_date from public.events where id=event_id)<>'2030-01-02 18:00Z'::timestamptz then raise exception'valid source date change was not applied';end if;
 update public.events set start_date='2030-01-02 18:30Z'where id=event_id;
 update public.queer_connect_source_records set previous_normalized_data=normalized_data,normalized_data=jsonb_set(normalized_data,'{start_date}','"2030-01-03T18:00:00Z"'),pending=true where source_id='event:900000004';
 perform public.queer_connect_apply(run3,100);
 if(select start_date from public.events where id=event_id)<>'2030-01-02 18:30Z'::timestamptz then raise exception'editorial date correction was overwritten';end if;
 insert into public.organizations(name,slug,status)values('QC approved organization fixture','qc-approved-'||gen_random_uuid(),'draft')returning id into canonical;
 update public.ingestion_staging set target_record_id=canonical,review_status='approved',ai_validation_status='approved',disposition='inserted'where id=(select staging_id from public.queer_connect_source_records where source_id='listing:900000001');
 a:=public.queer_connect_apply(run3,100);
 if not exists(select 1 from public.queer_connect_source_records where source_id='listing:900000001'and targets@>jsonb_build_array(jsonb_build_object('table','organizations','id',canonical))and disposition='synced')then raise exception'approved identity was not adopted';end if;
 a:=public.queer_connect_apply(run3,100);if(a->>'items')::int<>0 then raise exception'approved review kept reprocessing';end if;
 insert into public.queer_connect_source_records(source_id,kind,targets,normalized_data,pending)values('listing:900000005','listings',jsonb_build_array(jsonb_build_object('table','organizations','id',canonical)),'{"entityType":"organization","name":"QC approved organization fixture","contacts":{"email":"hello@example.org"},"metadata":{"validation_errors":[]}}',true);
 perform public.queer_connect_apply(run3,100);
 if(select email from public.organizations where id=canonical)is distinct from 'hello@example.org'then raise exception'valid missing contact email was not filled';end if;
 raise notice'QC rollback tests passed: permissions, checkpoints, leases, resume, review, content hashes, repeat run, reviewed-profile preservation.';
end $test$;

rollback;
