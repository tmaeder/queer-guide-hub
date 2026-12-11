-- Check-in coordinates may be cleared: drop NOT NULL on venue_checkins.latitude
-- and .longitude.
--
-- run_privacy_retention_purge() (99991796691347) clears the exact location of
-- check-ins older than 30 days:
--
--   update public.venue_checkins set latitude = null, longitude = null ...
--
-- Both columns are NOT NULL in the baseline and no migration ever relaxed
-- that, so the update raises 23502 as soon as one check-in is older than 30
-- days. The purge is ONE function call in one cron transaction, so that error
-- rolls back the whole night's run: sessions idle 90 days are not ended,
-- security logs older than 180 days are not deleted, sign-up funnel rows are
-- not deleted. The purge migration's own check ran the job once and passed
-- only because no check-in was old enough yet on 2026-12-08.
--
-- Clearing the coordinates is the documented intent (the About page and the
-- Privacy Policy say check-in locations go after 30 days; the check-in itself
-- stays), so the column constraint is what changes, not the purge.
--
-- Readers are safe with NULL: every trigger on the table is AFTER INSERT;
-- the only reader of the values is get_secure_venue_checkins(), which passes
-- them through inside location_data for the owner or an admin; the client
-- has no SELECT on either column (20260914120000). New check-ins still
-- write coordinates: useVenueCheckins inserts them from the device position.
--
-- DROP NOT NULL on a column that is already nullable is a no-op, so this is
-- safe whatever production currently holds.

alter table public.venue_checkins
  alter column latitude drop not null,
  alter column longitude drop not null;

do $verify$
begin
  if exists (
    select 1
      from pg_attribute
     where attrelid = 'public.venue_checkins'::regclass
       and attname in ('latitude', 'longitude')
       and attnotnull
  ) then
    raise exception 'venue_checkins latitude/longitude are still NOT NULL';
  end if;
end
$verify$;
