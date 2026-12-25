-- Approved duplicate venues were rejected at commit instead of merging.
--
-- commit_venue_staging_item passed v_phone_n = normalize_phone(raw) as the
-- "phone_e164" argument of staged_venue_match_corroborated. normalize_phone
-- only strips non-digits, so a national number ("030 76770787") arrived as
-- "03076770787" while the matched venue holds "+493076770787". The helper
-- reads two different E.164 values as a CONTRADICTION and vetoes the match,
-- so the merge branch was skipped, resolve_content_identity found nothing, the
-- INSERT hit the venues content-identity trigger (23505 "Matching content
-- already exists"), and the row ended disposition='rejected'.
--
-- Measured on prod 2026-12-25: 23 approved duplicate rows rejected this way
-- since 2026-12-14. 8 corroborate only with E.164 (all foursquare, which
-- ships national numbers); 14 lavenderatlas rows already commit as 'updated'
-- today (rejected before 99991797921434 existed); 1 (Quälgeist) is a correct
-- refusal: its match sits on the Berlin centroid with no address.
--
-- Fix: after the country is resolved, set v_phone_n to the E.164 form from
-- canonicalize_phone (the same function the phone_canonical_guard trigger
-- writes venues.phone_e164 with). An unparseable number becomes NULL, which
-- the helper treats as absent, not as a contradiction. The lock key above
-- still uses the digit form; it only needs to be consistent between callers.
-- The identity lock/resolve calls get the E.164 value too, matching the column
-- they compare against.
--
-- Then the cohort is re-committed, one savepoint per row: a row that still
-- fails stays 'rejected' with its original error.

do $patch$
declare
  v_old constant text := $old$  v_payload := jsonb_build_object('raw', v_stage.raw_data$old$;
  v_new constant text := $new$  v_phone_n := public.canonicalize_phone(v_phone, v_country_code)->>'e164';

  v_payload := jsonb_build_object('raw', v_stage.raw_data$new$;
  -- functiondef-assert-ok: v_def (raw) is only rewritten by replace() and executed; every check runs on comment-stripped v_code.
  v_def text;
  v_code text;
begin
  v_def := pg_get_functiondef('public.commit_venue_staging_item(uuid,text)'::regprocedure);
  v_code := regexp_replace(v_def, '--[^\n]*', '', 'g');
  if position('canonicalize_phone(v_phone, v_country_code)' in v_code) > 0 then
    return; -- already applied
  end if;
  if (length(v_code) - length(replace(v_code, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'commit_venue_staging_item: expected exactly one v_payload assignment';
  end if;
  execute replace(v_def, v_old, v_new);
end $patch$;

do $verify$
declare
  v_code text := regexp_replace(pg_get_functiondef('public.commit_venue_staging_item(uuid,text)'::regprocedure), '--[^\n]*', '', 'g');
  v_at int := position('v_phone_n := public.canonicalize_phone(v_phone, v_country_code)->>''e164''' in v_code);
begin
  if v_at = 0 then
    raise exception 'commit_venue_staging_item: E.164 phone missing after patch';
  end if;
  -- Must run after the country lookup and before every identity/corroboration use.
  if v_at < position('INTO v_country_id, v_country_code' in v_code)
     or v_at > position('api_private.lock_content_identity' in v_code)
     or v_at > position('api_private.staged_venue_match_corroborated' in v_code) then
    raise exception 'commit_venue_staging_item: E.164 phone assigned in the wrong place';
  end if;
end $verify$;

-- Re-commit the approved duplicates this defect rejected.
do $recommit$
declare
  r record;
  v_ok int := 0;
  v_failed int := 0;
begin
  for r in
    select s.id from public.ingestion_staging s
     where s.target_table = 'venues' and s.disposition = 'rejected'
       and s.review_status in ('approved', 'auto')
       and s.error_message ilike '%Matching content already exists%'
       and s.dedup_match_id is not null
       and s.dedup_status in ('duplicate', 'merge_candidate')
  loop
    begin
      update public.ingestion_staging set disposition = 'pending', error_message = null where id = r.id;
      perform public.commit_venue_staging_item(r.id, 'migration:99991798223974');
      v_ok := v_ok + 1;
    exception when others then
      v_failed := v_failed + 1; -- savepoint rolled back: row keeps 'rejected' and its error
    end;
  end loop;
  raise notice 'venue duplicate re-commit: % committed, % still rejected', v_ok, v_failed;
end $recommit$;
