-- Realtime: empty the supabase_realtime publication.
--
-- Every frontend postgres_changes subscription moved to database-sent
-- Broadcast (#7073, #7075, #7081, #7082, #7084, #7085). Measured on prod
-- 2026-12-22: realtime.subscription empty, and the wal2json poller
-- (pg_stat_statements queryid -1321020335445756206) went from ~57 calls/min
-- (~30 s of DB time per minute, ~8% of all DB time) to 0 calls in 10 minutes.
--
-- Nothing reads this publication any more. Broadcast from the database uses
-- the separate supabase_realtime_messages_publication (realtime.messages),
-- which is untouched. A reintroduced postgres_changes listener now receives
-- nothing, which is loud in review rather than a silent 8% DB cost;
-- src/lib/__tests__/noPostgresChanges.test.ts guards the source side.

do $drop$
declare
  r record;
begin
  for r in
    select schemaname, tablename from pg_publication_tables where pubname = 'supabase_realtime'
  loop
    execute format('alter publication supabase_realtime drop table %I.%I', r.schemaname, r.tablename);
  end loop;
end
$drop$;

do $verify$
begin
  if exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime') then
    raise exception 'P1 failed: supabase_realtime still publishes tables';
  end if;
  if not exists (select 1 from pg_publication_tables
                  where pubname = 'supabase_realtime_messages_publication'
                    and schemaname = 'realtime' and tablename = 'messages') then
    raise exception 'P2 failed: realtime.messages publication missing (Broadcast depends on it)';
  end if;
end
$verify$;
