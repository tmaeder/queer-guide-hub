-- Index the lookup every staging review/disposition change runs.
--
-- sync_staging_gate_review_outcome fires on each ingestion_staging update that
-- changes review_status or disposition and calls
-- reconcile_staging_gate_reviews(<id>,500,false). Its eligible set filters
-- review_queue on status IN ('pending','open','pending_review','review'),
-- which the only entity index (status = 'pending') cannot serve, so every
-- staging approve/reject seq-scanned review_queue: measured on prod
-- 2026-12-13, 4,551 buffers / 352 ms per call, 2 buffers / 0.07 ms with this
-- index. One staging reject went from 481 ms to 71-172 ms.
--
-- It is on the path of pipeline-review-gate's row updates and of every
-- commit, both of which ran past PostgREST's 8s timeout under load
-- (news_ingestion_queue "review: stage reported failures", event/venue
-- "commit: canceling statement due to statement timeout"; postgres logs show
-- this statement in the cancelled commit at 2026-12-13 04:10).
--
-- review_queue is ~19k rows; built under a 2s lock_timeout with retries.

do $mig$
declare v_attempt int := 0;
begin
  loop
    v_attempt := v_attempt + 1;
    begin
      set local lock_timeout = '2s';
      create index if not exists review_queue_open_staging_entity_idx
        on public.review_queue (entity_id)
        where entity_type = 'ingestion_staging'
          and resolved_by is null
          and status in ('pending', 'open', 'pending_review', 'review');
      exit;
    exception when lock_not_available then
      if v_attempt >= 20 then raise; end if;
      perform pg_sleep(2);
    end;
  end loop;
end
$mig$;

do $verify$
begin
  if not exists (select 1 from pg_indexes where schemaname = 'public'
                 and indexname = 'review_queue_open_staging_entity_idx') then
    raise exception 'review_queue_open_staging_entity_idx was not created';
  end if;
end
$verify$;
