-- resolve_marketplace_staging_stalls() commits re-fetched rows itself. Each commit
-- also puts the row into the ingestion queue, where nothing is left to do for it.
-- The queue is first come, first served by the date a row first entered it, takes
-- 2 to 4 rows a minute, and these rows entered it weeks ago: on 2026-12-27 they
-- stood in front of 3,381 rows that still needed validation, and nothing new was
-- validated. The half-hourly reconciler clears such rows, but about 100 at a time.
--
-- The job now closes the queue entry of what it finished, with the reconciler's
-- own test (ingestion_domain_row_ready), and the present ones are closed once.
do $patch$
declare
  v_def text := pg_get_functiondef('api_private.resolve_marketplace_staging_stalls(integer,boolean)'::regprocedure);
  c_anchor constant text := $a$  perform set_config('app.ingestion_defer_dispatch', '', true);$a$;
  c_new constant text := $b$  update api_private.ingestion_domain_queue q set processed_generation = q.generation
    from public.ingestion_staging s
   where s.id = q.staging_id and q.staging_id in (select id from _mss) and q.generation > q.processed_generation
     and q.stage_cursor = 0 and q.lease_expires_at is null and q.last_error is null
     and not coalesce(api_private.ingestion_domain_row_ready(s), false);

$b$;
begin
  if position(c_new in v_def) > 0 then return; end if; -- functiondef-assert-ok: idempotence test on code no comment contains
  if (length(v_def) - length(replace(v_def, c_anchor, ''))) / length(c_anchor) <> 1 then
    raise exception 'resolve_marketplace_staging_stalls: anchor not found exactly once';
  end if;
  execute replace(v_def, c_anchor, c_new || c_anchor);
end $patch$;

with idle as materialized (
  select q.staging_id from api_private.ingestion_domain_queue q join public.ingestion_staging s on s.id = q.staging_id
  where q.domain = 'marketplace' and q.generation > q.processed_generation and q.stage_cursor = 0
    and q.lease_expires_at is null and q.last_error is null
    and not coalesce(api_private.ingestion_domain_row_ready(s), false)
  for update of q skip locked)
update api_private.ingestion_domain_queue q set processed_generation = q.generation
from idle where q.staging_id = idle.staging_id;

-- 99991798366723 counts a verdict as older than the text when it is dated before
-- 2026-12-27. The reader that brings the text went live at 09:36 UTC that day, and
-- 20 rows were judged without text between 09:10 and 09:21.
do $patch$
declare
  v_def text := pg_get_functiondef('api_private.marketplace_stall_group(ingestion_staging)'::regprocedure);
  c_old constant text := $a$s.classification_result->>'classified_at' < '2026-12-27')$a$;
  c_new constant text := $b$s.classification_result->>'classified_at' < '2026-12-27T09:36')$b$;
begin
  if position(c_new in v_def) > 0 then return; end if; -- functiondef-assert-ok: idempotence test on code no comment contains
  if (length(v_def) - length(replace(v_def, c_old, ''))) / length(c_old) <> 1 then
    raise exception 'marketplace_stall_group: anchor not found exactly once';
  end if;
  execute replace(v_def, c_old, c_new);
end $patch$;
