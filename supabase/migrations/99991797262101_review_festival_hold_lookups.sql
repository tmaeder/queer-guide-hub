-- Separate historical human decisions from pending holds so the pending
-- staging-entity index can serve each protection check directly.
set local lock_timeout='5s';
do $patch$
declare d text;
 a text:=$a$and not exists(select 1 from public.review_queue q where q.entity_type='ingestion_staging' and q.entity_id=s.id
    and (q.resolved_by is not null or q.status='pending' and (coalesce(q.details,'{}') ?|
     array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed'] or q.details->>'hard_blocker'='true')))$a$;
begin
 d:=pg_get_functiondef('api_private.reconcile_festival_occurrence_duplicates(integer,boolean)'::regprocedure);
 if (length(d)-length(replace(d,a,'')))/length(a)<>1 then raise exception 'Festival hold guard changed';end if;
 execute replace(d,a,$a$and not exists(select 1 from public.review_queue q where q.entity_type='ingestion_staging' and q.entity_id=s.id and q.resolved_by is not null)
   and not exists(select 1 from public.review_queue q where q.entity_type='ingestion_staging' and q.entity_id=s.id
    and q.resolved_by is null and q.status='pending' and (coalesce(q.details,'{}') ?|
     array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed'] or q.details->>'hard_blocker'='true'))$a$);
end $patch$;
