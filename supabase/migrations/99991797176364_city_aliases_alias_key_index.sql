-- Index city_aliases by alias_key alone.
--
-- city_resolve_or_create looks aliases up by (alias_key, country), but the
-- only index leading with alias_key is (city_id, alias_key), so the planner
-- walks every city of the country and probes each: for 'elgin' in the US,
-- 3,045 probes, 11,547 buffers, 537 ms. Every event and venue commit that
-- names a city it cannot match exactly pays this, and the commit timeout at
-- 2026-12-13 04:20 that paused event_ingestion_queue was cancelled inside
-- this statement. Measured with the index: the whole resolve call
-- 929 ms -> 592-735 ms warm.
--
-- city_aliases is ~141k rows (index build ~6s on prod); built under a 2s
-- lock_timeout with retries so alias writers wait at most one build.

do $mig$
declare v_attempt int := 0;
begin
  loop
    v_attempt := v_attempt + 1;
    begin
      set local lock_timeout = '2s';
      create index if not exists city_aliases_alias_key_idx
        on public.city_aliases (alias_key);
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
                 and indexname = 'city_aliases_alias_key_idx') then
    raise exception 'city_aliases_alias_key_idx was not created';
  end if;
end
$verify$;
