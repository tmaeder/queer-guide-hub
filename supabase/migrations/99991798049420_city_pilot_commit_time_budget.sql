-- City ingestion pilot: commit against a time budget, not a fixed batch of 20.
--
-- commit_city_ingestion_pilot is called by city-ingestion-pilot through
-- PostgREST, which cancels a statement after 8 s. It committed
-- commit_city_staging_batch(20) in one call. Measured on prod 2026-12-23
-- (rolled back): one city commit takes 1.8-4.6 s, almost all of it in the
-- trigger chain on a new or first-touched cities row (geo spine sync, content
-- revision, directory and review triggers); 5 cities took 8.9 s. Every run
-- since city dedup was unwedged ended in "commit: canceling statement due to
-- statement timeout", the queue backed off 30 minutes, and 1,816 GeoNames
-- rows waited.
--
-- Now: commit one city at a time and stop once 2.5 s have passed (worst
-- case one more 4.6 s commit, still under 8 s) or when nothing is eligible.
-- The pilot runs every minute, so 2-3 cities a minute. Rows that fail are
-- still rejected by commit_city_staging_batch and reported as items_failed.
create or replace function public.commit_city_ingestion_pilot(p_lease_token uuid)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare
  v_start timestamptz := clock_timestamp();
  v_results jsonb := '[]';
  v_done integer := 0;
  v_failed integer;
  v_n integer;
  r record;
begin
  perform 1 from api_private.city_ingestion_queue where singleton
    and lease_token = p_lease_token and lease_expires_at > now() for update;
  if not found then raise exception 'stale city ingestion lease' using errcode = '40001'; end if;
  if not public.city_ingestion_pilot_lease_valid(p_lease_token)
  then raise exception 'city ingestion pilot paused'; end if;

  loop
    v_n := 0;
    for r in select * from public.commit_city_staging_batch(1) loop
      v_n := v_n + 1;
      v_done := v_done + 1;
      v_results := v_results || jsonb_build_array(to_jsonb(r));
    end loop;
    -- v_n = 0: nothing eligible, or the one row failed and was rejected.
    exit when v_n = 0 or clock_timestamp() - v_start > interval '2.5 seconds';
  end loop;

  -- commit_city_staging_batch rejects a failing row with updated_at = now()
  -- (this transaction's start) and does not return it.
  select count(*) into v_failed from public.ingestion_staging
   where target_table = 'cities' and disposition = 'rejected'
     and error_message like 'commit_fn:%' and updated_at = now();

  return jsonb_build_object('items_processed', v_done + v_failed, 'items_succeeded', v_done,
    'items_failed', v_failed, 'results', v_results);
end
$function$;

do $verify$
declare d text := regexp_replace(
  pg_get_functiondef('public.commit_city_ingestion_pilot(uuid)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
begin
  if position('commit_city_staging_batch(1)' in d) = 0 or position('2.5 seconds' in d) = 0 then
    raise exception 'commit_city_ingestion_pilot is not time-budgeted';
  end if;
end $verify$;
