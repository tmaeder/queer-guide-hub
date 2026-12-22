-- A venues_country_iso2_check rejection fails the commit stage again.
--
-- 99991797849315_venue_commit_deterministic_rejections classified it as an
-- expected rejection, on the reasoning that a row with non-ISO country text
-- can never commit. On 2026-12-21 between about 21:00 and 05:30 UTC the check
-- rejected 152 venues whose staged country was the valid code 'NL' (143 of
-- them qmeet.nl places): something else in the write path was broken, not the
-- rows, and committing the same rows later succeeded. Because the class was
-- "expected", the queue kept running and nothing reported the failure for
-- eight hours.
--
-- The commit already writes the resolved ISO-2 code (or the raw value only
-- when nothing resolved), so this error is more likely a systemic fault than
-- a bad row. It now counts as a stage failure again, and three failed cohorts
-- auto-pause the venue queue. The other classes from 99991797849315 stay.
--
-- One exact removal on the live definition, not a restatement.
set local lock_timeout = '5s';

do $patch$
declare
  v_old constant text := E'\n            OR SQLERRM LIKE ''new row for relation "venues" violates check constraint "venues_country_iso2_check"%''';
  v_def text;
  v_code text;
begin
  v_def := pg_get_functiondef('public.commit_venue_staging_batch(integer)'::regprocedure);
  v_code := regexp_replace(pg_get_functiondef('public.commit_venue_staging_batch(integer)'::regprocedure), '--[^\n]*', '', 'g');
  if position('venues_country_iso2_check' in v_code) = 0 then
    return; -- already removed
  end if;
  if (length(v_code) - length(replace(v_code, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'commit_venue_staging_batch: expected exactly one venues_country_iso2_check classification';
  end if;
  execute replace(v_def, v_old, '');
end $patch$;

do $verify$
declare
  v_code text := regexp_replace(pg_get_functiondef('public.commit_venue_staging_batch(integer)'::regprocedure), '--[^\n]*', '', 'g');
begin
  if position('venues_country_iso2_check' in v_code) > 0 then
    raise exception 'commit_venue_staging_batch still classifies venues_country_iso2_check as expected';
  end if;
  if position($t$SQLERRM LIKE 'Choose an active venue_category term:%'$t$ in v_code) = 0
     or position($t$SQLERRM LIKE 'Matching content already exists%'$t$ in v_code) = 0
     or position($t$SQLERRM LIKE 'Country % conflicts with coordinate country %'$t$ in v_code) = 0 then
    raise exception 'commit_venue_staging_batch lost another expected-rejection class';
  end if;
end $verify$;
