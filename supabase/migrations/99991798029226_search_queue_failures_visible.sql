-- Search reindex queue: make lost and poison reindexes visible.
--
-- 1. search_documents_sync() wraps its queue insert in
--    `exception when others then null`, so a failed enqueue left no trace:
--    the entity was never reindexed and nothing said so. The entity
--    transaction must still never fail on search, so the handler now counts
--    the failure on search_reindex_drain_stats (enqueue_failed,
--    last_enqueue_failure_at) and raises a WARNING into the Postgres log.
--
-- 2. search_reindex_drain() re-inserted a row that failed to index with a
--    fresh created_at and no attempt count, so a row that always fails was
--    retried forever and never reached the 7-day cleanup. Lifetime
--    total_failed is 268 against 11.6 M claimed, so this is latent, not live.
--    Now each failure re-queues with attempts + 1, the original created_at,
--    and retry_after = now() + 2^attempts minutes; the 5th failure moves the
--    entity to search_reindex_dead (a logged table; the queue is UNLOGGED)
--    with the error. check-pipeline-health.mjs fails on any dead row.
--
-- To retry a dead entity: insert it into search_reindex_queue and delete its
-- dead row.
--
-- Rollback: restore both functions from 99991797009649 /
-- 99991796678818; the new columns and table are inert without them.

alter table public.search_reindex_drain_stats
  add column if not exists enqueue_failed bigint not null default 0,
  add column if not exists last_enqueue_failure_at timestamptz;

alter table public.search_reindex_queue
  add column if not exists attempts integer not null default 0,
  add column if not exists retry_after timestamptz;

create table if not exists public.search_reindex_dead (
  entity_type text not null,
  entity_id   uuid not null,
  attempts    integer not null,
  last_error  text,
  failed_at   timestamptz not null default now(),
  primary key (entity_type, entity_id)
);

alter table public.search_reindex_dead enable row level security;
revoke all on table public.search_reindex_dead from public, anon, authenticated;
grant select, insert, update, delete on table public.search_reindex_dead to service_role;

comment on table public.search_reindex_dead is
  'Entities whose search reindex failed 5 times. Written by search_reindex_drain(); checked by check-pipeline-health.mjs.';

do $patch$
declare
  v_src text;
  a1 constant text := E'  exception when others then null;\n  end;\n  return coalesce(new, old);';
  b1 constant text := E'  exception when others then\n'
    || E'    -- Search must never break the entity write; record the loss instead.\n'
    || E'    begin\n'
    || E'      update public.search_reindex_drain_stats\n'
    || E'         set enqueue_failed = enqueue_failed + 1, last_enqueue_failure_at = now()\n'
    || E'       where singleton;\n'
    || E'    exception when others then null;\n'
    || E'    end;\n'
    || E'    raise warning \'search_documents_sync: reindex enqueue failed for % %: %\',\n'
    || E'      tg_argv[0], coalesce(new.id, old.id), sqlerrm;\n'
    || E'  end;\n'
    || E'  return coalesce(new, old);';
  n int;
begin
  -- functiondef-assert-ok: anchor counts and the patched-marker check must run on the same raw source that replace() rewrites and executes; stripping comments could make them disagree.
  select pg_get_functiondef('public.search_documents_sync()'::regprocedure) into v_src;
  if position('enqueue_failed = enqueue_failed + 1' in v_src) = 0 then
    n := (length(v_src) - length(replace(v_src, a1, ''))) / length(a1);
    if n <> 1 then raise exception 'search_documents_sync: anchor matched % times', n; end if;
    execute replace(v_src, a1, b1);
  end if;
end
$patch$;

do $patch$
declare
  v_src text;
  a1 constant text := E'      from public.search_reindex_queue\n      order by id\n';
  b1 constant text := E'      from public.search_reindex_queue\n'
    || E'      where retry_after is null or retry_after <= now()\n'
    || E'      order by id\n';
  a2 constant text := E'      returning q.entity_type, q.entity_id\n    )\n'
    || E'    select entity_type, entity_id into r\n    from claimed\n    limit 1;';
  b2 constant text := E'      returning q.entity_type, q.entity_id, q.attempts, q.created_at\n    )\n'
    || E'    select entity_type, entity_id, max(attempts) as attempts, min(created_at) as created_at into r\n'
    || E'    from claimed\n    group by entity_type, entity_id;';
  a3 constant text := E'      insert into public.search_reindex_queue (entity_type, entity_id)\n'
    || E'      values (r.entity_type, r.entity_id);';
  b3 constant text := E'      if coalesce(r.attempts, 0) + 1 >= 5 then\n'
    || E'        insert into public.search_reindex_dead (entity_type, entity_id, attempts, last_error)\n'
    || E'        values (r.entity_type, r.entity_id, coalesce(r.attempts, 0) + 1, left(sqlerrm, 500))\n'
    || E'        on conflict (entity_type, entity_id) do update\n'
    || E'          set attempts = excluded.attempts, last_error = excluded.last_error, failed_at = now();\n'
    || E'      else\n'
    || E'        insert into public.search_reindex_queue (entity_type, entity_id, attempts, created_at, retry_after)\n'
    || E'        values (r.entity_type, r.entity_id, coalesce(r.attempts, 0) + 1, coalesce(r.created_at, now()),\n'
    || E'                now() + interval \'1 minute\' * power(2, coalesce(r.attempts, 0) + 1));\n'
    || E'      end if;';
  n int;
begin
  -- functiondef-assert-ok: anchor counts and the patched-marker check must run on the same raw source that replace() rewrites and executes; stripping comments could make them disagree.
  select pg_get_functiondef('public.search_reindex_drain(integer)'::regprocedure) into v_src;
  if position('search_reindex_dead' in v_src) = 0 then
    n := (length(v_src) - length(replace(v_src, a1, ''))) / length(a1);
    if n <> 1 then raise exception 'search_reindex_drain: anchor a1 matched % times', n; end if;
    n := (length(v_src) - length(replace(v_src, a2, ''))) / length(a2);
    if n <> 1 then raise exception 'search_reindex_drain: anchor a2 matched % times', n; end if;
    n := (length(v_src) - length(replace(v_src, a3, ''))) / length(a3);
    if n <> 1 then raise exception 'search_reindex_drain: anchor a3 matched % times', n; end if;
    execute replace(replace(replace(v_src, a1, b1), a2, b2), a3, b3);
  end if;
end
$patch$;

do $verify$
begin
  if position('enqueue_failed = enqueue_failed + 1' in (select prosrc from pg_proc
       where oid = 'public.search_documents_sync()'::regprocedure)) = 0 then
    raise exception 'search_documents_sync was not patched';
  end if;
  if position('insert into public.search_reindex_dead' in (select prosrc from pg_proc
       where oid = 'public.search_reindex_drain(integer)'::regprocedure)) = 0 then
    raise exception 'search_reindex_drain was not patched';
  end if;
  if has_table_privilege('anon', 'public.search_reindex_dead', 'select')
     or has_table_privilege('authenticated', 'public.search_reindex_dead', 'select') then
    raise exception 'search_reindex_dead is readable by anon/authenticated';
  end if;
end
$verify$;
