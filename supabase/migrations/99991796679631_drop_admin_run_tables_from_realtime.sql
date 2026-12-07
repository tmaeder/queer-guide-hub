-- Drop workflow_runs and pipeline_runs from the supabase_realtime publication.
--
-- Realtime's change poll (`SELECT wal->>... as type, ...`, role supabase_admin)
-- was ~15,500 s/day of DB time (pg_stat_statements 2026-11-22 -> 12-07:
-- 1,696,064 calls, mean 137 ms). It decodes every change on every published
-- table, and these two run tables were ~99% of that write volume
-- (57k + 35k writes since restart) while only two admin screens listened:
-- the cockpit (useCockpitRealtime, which never read workflow_runs) and the
-- pipeline builder's run overlay (usePipelineExecution, now polled every 10 s).
-- Every other published table carries user-facing live features and stays.
--
-- Soft on preconditions: drops only what is still published, so a re-run or a
-- manual drop first is a no-op. Hard on the postcondition.

do $$
declare
  t text;
begin
  foreach t in array array['workflow_runs', 'pipeline_runs'] loop
    if exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime drop table public.%I', t);
    end if;
  end loop;
end
$$;

do $verify$
declare
  v_left text;
begin
  select string_agg(tablename, ', ') into v_left
  from pg_publication_tables
  where pubname = 'supabase_realtime' and schemaname = 'public'
    and tablename in ('workflow_runs', 'pipeline_runs');
  if v_left is not null then
    raise exception 'still in supabase_realtime: %', v_left;
  end if;
end
$verify$;
