begin;
-- Exercise the live predicate on a temporary copy only.
create temp table retention_fixture(id int,status text,review_type text,details jsonb,created_at timestamptz,
 resolved_at timestamptz,entity_type text,entity_id uuid) on commit drop;
insert into retention_fixture(id,status,review_type,details,created_at,resolved_at) values
 (1,'resolved','city_link_conflict','{"evidence":"a"}',now()-interval '100 days',now()),
 (2,'resolved','city_link_conflict','{"evidence":"b","auto_closed":"evidence_changed"}',now(),now()),
 (3,'resolved','city_link_corrected','{}',now(),now()),
 (4,'resolved','other','{}',now(),now()),
 (5,'pending','city_link_conflict','{}',now(),null),
 (6,'resolved','city_link_conflict','{"evidence":"c"}',now()-interval '100 days',now()-interval '95 days'),
 (7,'rejected','city_link_conflict','{"evidence":"d"}',now(),now());
do $test$
declare src text:=pg_get_functiondef('public.run_review_queue_retention(integer)'::regprocedure);
begin
 src:=replace(src,'public.run_review_queue_retention','pg_temp.test_retention');
 src:=replace(src,'SECURITY DEFINER','SECURITY INVOKER');
 src:=replace(src,'review_queue','pg_temp.retention_fixture');
 if src not like '%FUNCTION pg_temp.test_retention(%' or src not like '%DELETE FROM pg_temp.retention_fixture%' then
  raise exception 'Unexpected test target';end if;
 execute src;
 perform pg_temp.test_retention(1);
 if (select array_agg(id order by id) from pg_temp.retention_fixture) is distinct from array[1,3,5,7] then
  raise exception 'Unexpected retention';end if;
end $test$;
rollback;
