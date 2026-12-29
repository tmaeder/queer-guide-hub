-- Exercise the real triggers on copies of populated rows. Cache writes roll back.
begin;
set local lock_timeout='1s';
create temp table venues on commit drop as
  select * from public.venues where duplicate_of_id is null and closed_at is null
    and review_status='approved' order by id limit 20;
create temp table events on commit drop as
  select * from public.events where duplicate_of_id is null and status is distinct from 'archived'
    and review_status is distinct from 'archived' order by id limit 20;

do $test$
declare
  kind text;
  fixture regclass;
  sample record;
  baseline api_private.content_identity_cache;
  actual api_private.content_identity_cache;
  before_tid tid;
  after_tid tid;
  expected text;
  decision text;
  detail text;
begin
  foreach kind in array array['venue','event'] loop
    fixture:=('pg_temp.'||kind||'s')::regclass;
    execute format('create trigger validate_identity before update of id on %s
      for each row execute function api_private.guard_content_insert()',fixture);
    execute format('create trigger sync_identity after update of review_status on %s
      for each row execute function api_private.sync_content_identity()',fixture);

    for sample in execute format('select id,to_jsonb(t) as doc from %s t',fixture) loop
      begin
        expected:=api_private.resolve_content_identity(kind,sample.doc)::text;
      exception when unique_violation then
        expected:=sqlerrm;
      end;
      begin
        execute format('update %s set id=id where id=$1',fixture) using sample.id;
        decision:=null;
      exception when unique_violation then
        get stacked diagnostics detail=pg_exception_detail;
        decision:=case when sqlerrm='Matching content already exists'
          then split_part(detail,'=',2) else sqlerrm end;
      end;
      if decision is distinct from expected then raise exception 'Identity decision changed: %',sample.id; end if;

      perform api_private.cache_content_identity(kind,sample.doc);
      select * into strict baseline from api_private.content_identity_cache
        where entity_type=kind and entity_id=sample.id;
      update api_private.content_identity_cache set name_key='stale-test-key'
        where entity_type=kind and entity_id=sample.id;
      execute format('update %s set review_status=review_status where id=$1',fixture) using sample.id;
      select * into strict actual from api_private.content_identity_cache
        where entity_type=kind and entity_id=sample.id;
      if actual is distinct from baseline then raise exception 'Cache mismatch: %',sample.id; end if;

      select ctid into strict before_tid from api_private.content_identity_cache
        where entity_type=kind and entity_id=sample.id;
      execute format('update %s set review_status=review_status where id=$1',fixture) using sample.id;
      select ctid into strict after_tid from api_private.content_identity_cache
        where entity_type=kind and entity_id=sample.id;
      if after_tid<>before_tid then raise exception 'Unchanged entry rewritten: %',sample.id; end if;

      execute format('update %s set review_status=''archived'' where id=$1',fixture) using sample.id;
      if exists(select from api_private.content_identity_cache where entity_type=kind and entity_id=sample.id)
        then raise exception 'Archived entry retained: %',sample.id; end if;
      perform api_private.cache_content_identity(kind,sample.doc);
    end loop;
    if not found then raise exception 'Missing % fixtures',kind; end if;
  end loop;
end
$test$;
rollback;
