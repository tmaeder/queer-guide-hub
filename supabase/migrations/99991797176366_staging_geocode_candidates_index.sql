-- Index the work list pipeline-geocode reads.
--
-- staging_geocode auto-paused on 2026-12-06 after six HTTP 500s. The
-- function's work list was "pending, normalized, oldest first, limit 25"
-- over every entity type: a bitmap scan of ~31k pending rows, measured on prod
-- 2026-12-13 at 11.3 s, past the 8 s statement timeout. It also only ever
-- returned marketplace rows (29k of them are the oldest pending), which the
-- function skips, so even a successful run geocoded nothing.
--
-- pipeline-geocode now filters entity_type to the types it handles
-- (venue, event, stay). With this index the list is 0.16 ms.
--
-- Built under a 2s lock_timeout with retries: the build holds a SHARE lock on
-- ingestion_staging for ~10 s (measured), so it is its own migration.

do $mig$
declare v_attempt int := 0;
begin
  loop
    v_attempt := v_attempt + 1;
    begin
      set local lock_timeout = '2s';
      create index if not exists ingestion_staging_geocode_candidates_idx
        on public.ingestion_staging (created_at)
        where disposition = 'pending'
          and normalized_data is not null
          and entity_type in ('venue', 'event', 'stay');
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
                 and indexname = 'ingestion_staging_geocode_candidates_idx') then
    raise exception 'ingestion_staging_geocode_candidates_idx was not created';
  end if;
end
$verify$;
