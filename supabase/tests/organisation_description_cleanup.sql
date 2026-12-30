begin;
set local role service_role;
do $$
declare t text; f text; e record; expected jsonb; patch jsonb; claimed record; n integer; old_lease uuid;
begin
  foreach t in array array['venues','organizations'] loop
    execute format('select id from public.%I where description is not null and duplicate_of_id is null order by id limit 1',t) into e;
    if e.id is null then raise exception 'Seed % before testing',t; end if;
    f:='description';
    execute format('update public.%I set description=$1 where id=$2',t) using '<p>Advice for adults 18+. €90. No step-free entrance.</p>',e.id;
    update api_private.organisation_description_jobs set priority=1000,available_at=now()-interval '1 day'
      where entity_table=t and entity_id=e.id and source_field=f;
    select * into claimed from public.claim_organisation_description_jobs('pending',1);
    assert claimed.id=e.id and claimed.entity_table=t,'Expected job must be claimed';
    expected:=claimed.expected; old_lease:=claimed.lease;
    patch:=jsonb_build_array(jsonb_build_object('entity_table',t,'id',e.id,'source_field',f,'lease',old_lease,'expected',expected,
      'description','Advice for adults 18+. €90. No step-free entrance.','state','done','issues','[]'::jsonb,'language','en'));
    n:=public.apply_organisation_description_cleanup(patch,'test:organisation-description');
    assert n=1,'Expected source must be repairable';
    assert exists(select 1 from api_private.organisation_description_backups b where b.entity_table=t and b.entity_id=e.id and b.original=expected),'Backup must precede edits';
    assert public.apply_organisation_description_cleanup(patch,'test')=0,'Replayed lease cannot write';
    execute format('update public.%I set description=$1 where id=$2',t) using 'Reimported source text.',e.id;
    assert exists(select 1 from api_private.organisation_description_jobs j where j.entity_table=t and j.entity_id=e.id and state='pending' and lease is null),'All writers must requeue and revoke old leases';
    assert public.apply_organisation_description_cleanup(patch,'test')=0,'Concurrent edits must survive';
    update api_private.organisation_description_jobs set state='working',stage='editorial',lease=gen_random_uuid(),attempts=3
      where entity_table=t and entity_id=e.id and source_field=f returning lease into old_lease;
    perform public.retry_organisation_description_job(t,e.id,f,old_lease,'budget_exhausted');
    assert exists(select 1 from api_private.organisation_description_jobs j where j.entity_table=t and j.entity_id=e.id and state='editorial' and attempts=2 and available_at>now()),'Budget deferral must not exhaust retries';
    update api_private.organisation_description_jobs set state='working',stage='editorial',lease=gen_random_uuid(),attempts=3
      where entity_table=t and entity_id=e.id and source_field=f returning lease into old_lease;
    perform public.retry_organisation_description_job(t,e.id,f,gen_random_uuid(),'provider_failed');
    assert exists(select 1 from api_private.organisation_description_jobs j where j.entity_table=t and j.entity_id=e.id and state='working'),'Old worker cannot retry a new lease';
    perform public.retry_organisation_description_job(t,e.id,f,old_lease,'provider_failed');
    assert exists(select 1 from public.review_queue where entity_id=e.id and review_type='description_cleanup_review' and status='pending'),'Held edits must enter the review inbox';
    execute format('update public.%I set description=$1 where id=$2',t) using null,e.id;
    assert not exists(select 1 from api_private.organisation_description_jobs j where j.entity_table=t and j.entity_id=e.id),'Empty sources must leave the queue';
  end loop;
  foreach f in array array['editorial_long','editorial_hook'] loop
    select id into e from public.organizations where duplicate_of_id is null and status<>'archived' order by id limit 1;
    execute format('update public.organizations set %I=$1 where id=$2',f) using '<p>Community advice.</p>',e.id;
    update api_private.organisation_description_jobs set priority=2000,available_at=now()-interval '1 day'
      where entity_table='organizations' and entity_id=e.id and source_field=f;
    select * into claimed from public.claim_organisation_description_jobs('pending',1);
    assert claimed.id=e.id and claimed.source_field=f,'Editorial fields must be queued separately';
    patch:=jsonb_build_array(jsonb_build_object('entity_table','organizations','id',e.id,'source_field',f,'lease',claimed.lease,'expected',claimed.expected,
      'description','Community advice.','state','done','issues','[]'::jsonb));
    assert public.apply_organisation_description_cleanup(patch,'test:editorial-fields')=1,'Editorial fields must be repairable';
    assert (api_private.organisation_description_source('organizations',e.id,f)->>'description')='Community advice.','Only the target editorial field changes';
  end loop;
  perform public.remember_organisation_description_edit('Example','description','Source text.','test:v1','Verified text.');
  assert public.organisation_description_cached_edit('Example','description','Source text.','test:v1')='Verified text.','Exact verified edits can be reused';
  assert public.organisation_description_cached_edit('Other','description','Source text.','test:v1') is null,'Different names cannot reuse copy';
  assert public.organisation_description_cached_edit('Example','editorial_long','Source text.','test:v1') is null,'Different fields cannot reuse copy';
  assert public.organisation_description_cached_edit('Example','description','Source text changed.','test:v1') is null,'Changed source must be reverified';
  assert public.organisation_description_cached_edit('Example','description','Source text.','test:v2') is null,'Policy versions must be isolated';
  assert not has_function_privilege('anon','public.apply_organisation_description_cleanup(jsonb,text)','execute'),'Anon cannot repair content';
  assert not has_function_privilege('authenticated','public.claim_organisation_description_jobs(text,integer)','execute'),'Users cannot claim jobs';
  assert not has_table_privilege('anon','api_private.organisation_description_backups','select'),'Backups remain private';
end $$;
rollback;
