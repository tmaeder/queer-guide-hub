-- event_auto_archive: find ended events by an index, then drop the SET prefix.
--
-- api_private.run_event_date_lifecycle() de-indexes events that ended more
-- than 180 days ago, 300 per batch. Its selection ordered by id, so the
-- planner walked events_pkey over ~100k rows to find them (8.7 s standalone
-- for 0 rows on 2026-12-23), every batch, every day. Only 8-79 events cross
-- the 180-day line per day. The recorded 237 s p50 is mostly the 06:30 cron
-- stall (every job started then is logged at ~236 s), but the scan is real.
--
-- A partial expression index on coalesce(end_date, start_date) over indexable,
-- non-merged events plus dropping the ORDER BY (batching needs no order; each
-- batch removes its rows from the predicate) makes it an index range scan
-- (hypopg; with the ORDER BY kept the planner still chose events_pkey because
-- it estimates 13k matches).
--
-- The cron command becomes the single statement
-- `SELECT public.run_event_auto_archive();`.

do $idx$
declare i int;
begin
  for i in 1..60 loop
    begin
      perform set_config('lock_timeout', '5s', true);
      create index if not exists events_indexable_ended_idx
        on public.events ((coalesce(end_date, start_date)))
        where duplicate_of_id is null and seo_indexable is true;
      perform set_config('lock_timeout', '0', true);
      return;
    exception when lock_not_available then
      perform pg_sleep(2);
    end;
  end loop;
  raise exception 'events_indexable_ended_idx: lock not acquired after 60 attempts';
end
$idx$;

do $patch$
declare
  v_src text;
  a1 constant text := E'      order by id limit 300\n';
  b1 constant text := E'      limit 300  -- no order: batching needs none, and it kept the planner on events_pkey\n';
  n int;
begin
  -- functiondef-assert-ok: v_src stays raw because it is re-executed; the check below strips comments itself
  select pg_get_functiondef('api_private.run_event_date_lifecycle()'::regprocedure) into v_src;
  if position('order by id limit 300' in regexp_replace(v_src, '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise notice 'run_event_date_lifecycle already patched; skipping';
    return;
  end if;
  n := (length(v_src) - length(replace(v_src, a1, ''))) / length(a1);
  if n <> 1 then raise exception 'run_event_date_lifecycle: anchor matched % times', n; end if;
  execute replace(v_src, a1, b1);
end
$patch$;

update public.admin_automations
   set action = jsonb_set(action, '{command}', to_jsonb('SELECT public.run_event_auto_archive();'::text)),
       updated_at = now()
 where coalesce(action->>'jobname', slug) = 'event_auto_archive'
   and action ? 'command'
   and action->>'command' ~* '^\s*set\s+statement_timeout';

do $apply$
declare v_jobid bigint;
begin
  select jobid into v_jobid from cron.job where jobname = 'event_auto_archive';
  if v_jobid is not null then
    perform cron.alter_job(v_jobid, command => 'SELECT public.run_event_auto_archive();');
  end if;
end
$apply$;

do $verify$
begin
  if not exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'events_indexable_ended_idx') then
    raise exception 'events_indexable_ended_idx missing';
  end if;
  if position('order by id limit 300'
              in regexp_replace((select prosrc from pg_proc where oid = 'api_private.run_event_date_lifecycle()'::regprocedure),
                                '--[^' || chr(10) || ']*', '', 'g')) > 0 then
    raise exception 'run_event_date_lifecycle was not patched';
  end if;
  if exists (select 1 from cron.job where jobname = 'event_auto_archive' and command ~* '^\s*set\s') then
    raise exception 'event_auto_archive is still SET-prefixed';
  end if;
end
$verify$;
