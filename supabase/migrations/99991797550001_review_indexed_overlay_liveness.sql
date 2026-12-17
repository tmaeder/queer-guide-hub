-- Check source liveness by ID for incremental grouped review reads.
begin;
set local lock_timeout = '5s';

do $patch$
declare
 projector text:=regexp_replace(
  pg_get_functiondef('api_private.read_review_grouped_snapshot_rows(text[],uuid[],uuid[])'::regprocedure),
  '--[^'||chr(10)||']*','','g');
 staging constant text:=$source$EXISTS (
    SELECT 1 FROM public.triage_src_staging s WHERE s.id=c.source_id
   )$source$;
 dedup constant text:=$source$EXISTS (
    SELECT 1 FROM public.dedup_review_queue d WHERE d.id=c.source_id AND d.status='open'
   )$source$;
 liveness_check constant text:='CASE WHEN p_cases IS NULL THEN %s ELSE %s OFFSET 0) END';
begin
 if strpos(projector, staging)=0 or strpos(projector, dedup)=0
    or strpos(projector, 'force_custom_plan')=0 then
  raise exception 'Grouped review source liveness checks changed';
 end if;

 -- A full rebuild can hash both source sets. A delta already has candidate
 -- IDs, so keep its checks correlated to those rows and use the source indexes.
 projector:=replace(projector, staging, format(liveness_check, staging, left(staging,-1)));
 execute replace(projector, dedup, format(liveness_check, dedup, left(dedup,-1)));
end
$patch$;

commit;
