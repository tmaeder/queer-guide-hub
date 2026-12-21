-- Venue rows whose own data can never commit are rejections, not failures.
--
-- 99991797845783 classified the identity guard ("Matching content already
-- exists") as an expected rejection and re-enabled venue_ingestion_queue. The
-- next cohort failed on a different deterministic error: a foursquare row
-- whose foursquare_id already belongs to another venue (23505 on
-- venues_foursquare_id_key, 2026-12-21 10:29). Over the previous week the
-- venue commit also rejected rows for a retired category ("Choose an active
-- venue_category term: organization"), country text disagreeing with the
-- linked country, country text that is not an ISO-2 code
-- (venues_country_iso2_check), and a country disagreeing with the
-- coordinates. Over the last 30 days these classes cover every venue commit
-- error (74 rejections). Each one
-- counts as items_failed in run_ingestion_domain_sql_stage, three failed
-- cohorts in a row auto-pause the domain, and while it is paused no venue
-- from any source reaches commit.
--
-- Retrying none of these changes the outcome: the provider id stays taken,
-- and the category and location stay wrong until someone edits the row. The
-- batch already writes disposition='rejected' and the reason on the row; this
-- only stops the ingestion_event from being counted as a stage failure. Same
-- pattern as 20261218132012_event_commit_deterministic_rejections: each class
-- is named by SQLSTATE and message, never by SQLSTATE alone.
--
-- Deliberately not classified: venues_slug_unique (a slug collision points at
-- the slug generator, not at the row), and every other error. Those still
-- fail the stage and can still auto-pause it.
--
-- The body is patched with one exact replacement on the live definition, not
-- restated, so later edits to the function survive.
set local lock_timeout = '5s';

do $patch$
declare
  v_old constant text := $old$'expected_rejection', SQLSTATE = '23505' AND SQLERRM LIKE 'Matching content already exists%'$old$;
  v_new constant text := $new$'expected_rejection',
          (SQLSTATE = '23505' AND (SQLERRM LIKE 'Matching content already exists%'
            OR SQLERRM LIKE 'duplicate key value violates unique constraint "venues_foursquare_id_key"%'
            OR SQLERRM LIKE 'duplicate key value violates unique constraint "venues_tomtom_id_key"%'))
          OR (SQLSTATE = '23514' AND (SQLERRM LIKE 'Choose an active venue_category term:%'
            OR SQLERRM LIKE 'new row for relation "venues" violates check constraint "venues_country_iso2_check"%'
            OR SQLERRM LIKE 'Venue country text (%) conflicts with linked country (%)'
            OR SQLERRM LIKE 'Country % conflicts with coordinate country %'))$new$;
  v_def text;
  v_code text;
begin
  -- v_def is what gets rewritten; v_code (comments stripped) is what gets
  -- searched, so prose in the function cannot satisfy or break a check.
  v_def := pg_get_functiondef('public.commit_venue_staging_batch(integer)'::regprocedure);
  v_code := regexp_replace(pg_get_functiondef('public.commit_venue_staging_batch(integer)'::regprocedure), '--[^\n]*', '', 'g');
  if position(v_new in v_code) > 0 then
    return; -- already applied
  end if;
  if (length(v_code) - length(replace(v_code, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'commit_venue_staging_batch: expected exactly one expected_rejection classification';
  end if;
  execute replace(v_def, v_old, v_new);
end $patch$;

update public.admin_automations
set enabled = true,
    consecutive_failures = 0
where slug = 'venue_ingestion_queue'
  and enabled = false
  and last_run_status = 'auto_paused';

do $verify$
declare
  v_code text := regexp_replace(pg_get_functiondef('public.commit_venue_staging_batch(integer)'::regprocedure), '--[^\n]*', '', 'g');
  v_src text;
begin
  if position($t$SQLERRM LIKE 'duplicate key value violates unique constraint "venues_foursquare_id_key"%'$t$ in v_code) = 0
     or position($t$SQLERRM LIKE 'Choose an active venue_category term:%'$t$ in v_code) = 0
     or position($t$SQLERRM LIKE 'Matching content already exists%'$t$ in v_code) = 0 then
    raise exception 'commit_venue_staging_batch: expected-rejection classes missing after patch';
  end if;

  -- The errors being classified must still be raised with these SQLSTATEs,
  -- or the classification matches nothing.
  if not exists (select 1 from pg_constraint where conrelid = 'public.venues'::regclass and conname = 'venues_foursquare_id_key' and contype = 'u')
     or not exists (select 1 from pg_constraint where conrelid = 'public.venues'::regclass and conname = 'venues_tomtom_id_key' and contype = 'u')
     or not exists (select 1 from pg_constraint where conrelid = 'public.venues'::regclass and conname = 'venues_country_iso2_check' and contype = 'c') then
    raise exception 'venues constraints no longer exist under the classified names';
  end if;
  v_src := regexp_replace(pg_get_functiondef('public.validate_managed_classification()'::regprocedure), '--[^\n]*', '', 'g');
  if position($t$raise exception 'Choose an active % term: %',TG_ARGV[1],current_value using errcode='23514'$t$ in v_src) = 0 then
    raise exception 'validate_managed_classification no longer raises the classified 23514 message';
  end if;
  v_src := regexp_replace(pg_get_functiondef('public.assert_venue_country_text_consistency()'::regprocedure), '--[^\n]*', '', 'g');
  if position($t$conflicts with linked country (%)',new.country,v_linked_code using errcode='23514'$t$ in v_src) = 0 then
    raise exception 'assert_venue_country_text_consistency no longer raises the classified 23514 message';
  end if;
  v_src := regexp_replace(pg_get_functiondef('public.assert_entity_location_consistency()'::regprocedure), '--[^\n]*', '', 'g');
  if position($t$raise exception 'Country % conflicts with coordinate country %: correct the location before saving',co_code,point_code using errcode='23514'$t$ in v_src) = 0 then
    raise exception 'assert_entity_location_consistency no longer raises the classified 23514 message';
  end if;
end $verify$;
