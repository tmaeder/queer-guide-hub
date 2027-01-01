-- Venue social links that were imported but never written to the venue.
--
-- lavenderatlas and queer-connect store a clean social_links object in
-- venue_sources.payload.normalized, but the commit path never copied it onto
-- venues.social_links. Measured 2027-01-01: 364 live, non-cruising venues had
-- no social links while one of their own sources carried them.
--
-- Fill-if-empty only: a venue that already has social_links or an instagram
-- handle is never touched. Only known network keys with an http(s) URL are
-- copied. Website/hours in the same payloads were measured and NOT copied:
-- the website candidates are mostly social or event pages, and the hours use
-- three different formats that the venue page does not render.

set local statement_timeout = '300s';

with cand as (
  select v.id, jsonb_object_agg(e.key, e.value) as sl
  from public.venues v
  join public.venue_sources vs on vs.venue_id = v.id
  cross join lateral jsonb_each(
    coalesce(vs.payload->'normalized'->'social_links', vs.payload->'normalized'->'social')
  ) e
  where v.duplicate_of_id is null
    and v.closed_at is null
    and coalesce(v.review_status, '') <> 'archived'
    and v.category <> 'cruising'
    and (v.social_links is null or v.social_links::text in ('{}', '[]', 'null'))
    and nullif(v.instagram, '') is null
    and jsonb_typeof(coalesce(vs.payload->'normalized'->'social_links', vs.payload->'normalized'->'social')) = 'object'
    and e.key in ('instagram', 'facebook', 'tiktok', 'twitter', 'x', 'linkedin', 'youtube', 'threads', 'bluesky')
    and jsonb_typeof(e.value) = 'string'
    and e.value #>> '{}' ~ '^https?://'
  group by v.id
)
update public.venues v
set social_links = c.sl
from cand c
where v.id = c.id;

-- venue_accessibility_osm auto-paused on 2026-12-15 after three HTTP 500s.
-- A dry run on 2027-01-01 returned 200 (upstream Overpass busy, handled as a
-- success by the function), so the fault is gone. Re-enable the registry row;
-- the nightly sync_automations_to_cron recreates the cron from action.command.
update public.admin_automations
set enabled = true, consecutive_failures = 0
where slug = 'venue_accessibility_osm' and enabled = false;

do $verify$
declare v_left int;
begin
  select count(distinct v.id) into v_left
  from public.venues v
  join public.venue_sources vs on vs.venue_id = v.id
  where v.duplicate_of_id is null
    and v.closed_at is null
    and coalesce(v.review_status, '') <> 'archived'
    and v.category <> 'cruising'
    and (v.social_links is null or v.social_links::text in ('{}', '[]', 'null'))
    and nullif(v.instagram, '') is null
    and vs.payload->'normalized'->'social_links'->>'instagram' ~ '^https?://';
  if v_left <> 0 then
    raise exception 'venue social backfill: % venues still missing an instagram link their source carries', v_left;
  end if;
end
$verify$;
