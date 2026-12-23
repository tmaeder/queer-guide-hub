-- Accept event artwork that one venue or one titled series reuses.
--
-- IMAGE_REUSED is raised when 10+ events share an image. 99991797871087
-- accepts a single series only when source, title, city and venue all match.
-- Measured 2026-12-23: 1,175 open IMAGE_REUSED issues, all escalated to a
-- person as visual_evidence_requires_human_review. Of those, 226 use an image
-- that only one venue's events carry (house artwork: The Stonewall Inn, Club
-- Cumming, Micky's WeHo), and 233 an image that one title in one city carries
-- across dates without a recorded venue (a series flyer: "Friday Sex Party",
-- "TINA+ Schwimmen"). Both were read by hand; neither is a wrong image.
--
-- Rule: at least two dates, one city, and either one venue identity across
-- every event or one title across every event. The other 716 issues (many
-- titles, several cities or no city) stay with a person: those can be a
-- placeholder or another event's picture.
set local lock_timeout = '5s';

create function api_private.event_artwork_is_single_place(p_url text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select count(*) >= 2
    and count(distinct (e.start_date at time zone 'UTC')::date) >= 2
    and bool_and(e.city_id is not null or nullif(btrim(e.city), '') is not null)
    and count(distinct coalesce(e.city_id::text, lower(btrim(e.city)))) = 1
    and (
      bool_and(e.venue_id is not null or nullif(public.dedup_despace(e.venue_name), '') is not null)
      and count(distinct coalesce(e.venue_id::text, public.dedup_despace(e.venue_name))) = 1
      or
      bool_and(nullif(public.dedup_despace(e.title), '') is not null)
      and count(distinct public.dedup_despace(e.title)) = 1
    )
  from public.events e
  where e.duplicate_of_id is null and e.images @> array[p_url];
$$;

revoke all on function api_private.event_artwork_is_single_place(text) from public, anon, authenticated;

do $patch$
declare
  detector text := pg_get_functiondef('public.event_quality_findings(uuid)'::regprocedure);
  scanner text := pg_get_functiondef('api_private.run_event_quality_scan(integer,text,boolean)'::regprocedure);
  series_gate text := 'and not api_private.event_artwork_is_single_series(u)';
  accepted_filter text := 'i.resolution is distinct from ''auto_accepted_single_series_artwork''';
begin
  if (length(detector) - length(replace(detector, series_gate, ''))) / length(series_gate) <> 2
     or (length(scanner) - length(replace(scanner, accepted_filter, ''))) / length(accepted_filter) <> 1 then
    raise exception 'Event image reuse scanner definition changed';
  end if;
  execute replace(detector, series_gate,
    series_gate || ' and not api_private.event_artwork_is_single_place(u)');
  -- An accepted shared image can later be reused by an unrelated event.
  execute replace(scanner, accepted_filter,
    'coalesce(i.resolution, '''') not in (''auto_accepted_single_series_artwork'', ''auto_accepted_single_place_artwork'')');
end
$patch$;

with urls as materialized (
  select distinct image->>'url' as url
  from public.event_quality_issues i
  cross join lateral jsonb_array_elements(i.evidence->'images') image
  where i.status = 'open' and i.issue_code = 'IMAGE_REUSED'
    and jsonb_typeof(i.evidence->'images') = 'array'
), shared as materialized (
  select url from urls where api_private.event_artwork_is_single_place(url)
), candidates as materialized (
  select i.id, to_jsonb(i) as previous_value
  from public.event_quality_issues i
  join public.events e on e.id = i.event_id
  where i.status = 'open' and i.issue_code = 'IMAGE_REUSED'
    and i.detector = 'event-quality-scan'
    and i.reviewed_by is null and i.reviewed_at is null and i.resolution is null
    and not (i.evidence ?| array['governance_resolution', 'manual_hold', 'manual_review_required'])
    and not coalesce(e.safety_gated, false) and e.duplicate_of_id is null
    and jsonb_typeof(i.evidence->'images') = 'array'
    and exists (
      select 1 from jsonb_array_elements(i.evidence->'images') image
      having count(*) > 0 and bool_and(
        coalesce(e.images @> array[image->>'url'], false)
        and image->>'url' in (select url from shared)
      )
    )
  for update of i
), accepted as (
  update public.event_quality_issues i
  set status = 'accepted', resolved_at = now(), resolution = 'auto_accepted_single_place_artwork'
  from candidates c where i.id = c.id
  returning i.id, i.event_id, c.previous_value, to_jsonb(i) as next_value
), audit as (
  insert into public.admin_review_repairs(entity_type, entity_id, reason, previous_value, next_value)
  select 'event_quality_issue', id, 'auto_accepted_single_place_artwork', previous_value, next_value
  from accepted
)
update public.event_quality_current q
set open_issue_codes = array_remove(q.open_issue_codes, 'IMAGE_REUSED'),
    issue_codes = array_remove(q.issue_codes, 'IMAGE_REUSED')
from accepted a where q.event_id = a.event_id;

do $verify$
begin
  if position('event_artwork_is_single_place' in
       regexp_replace(pg_get_functiondef('public.event_quality_findings(uuid)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0
     or position('auto_accepted_single_place_artwork' in
       regexp_replace(pg_get_functiondef('api_private.run_event_quality_scan(integer,text,boolean)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'event artwork single-place gate not installed';
  end if;
end $verify$;
