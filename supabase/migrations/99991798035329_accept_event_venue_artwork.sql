-- Accept event artwork that a single owner reuses.
--
-- IMAGE_REUSED (10+ events share an image URL) and IMAGE_CONTENT_REUSED
-- (10+ events share the same image bytes) were escalated to a person as
-- visual_evidence_requires_human_review. Measured 2026-12-23: 1,175 open
-- IMAGE_REUSED and 362 open IMAGE_CONTENT_REUSED issues. 99991797871087
-- accepts one series only when source, title, city and venue all match.
--
-- Read by hand, the shared images are a venue's house artwork (Round-Up
-- Saloon, The Stonewall Inn, Club Cumming), a series flyer ("Friday Sex
-- Party"), one organizer's programme image on one calendar (SAGE Center), or
-- one performer's tour image across Ticketmaster dates. None was a wrong or
-- placeholder image. What they share is a single owner:
--   * one publisher: every event carrying the URL has the same data_source
--     (1,156 of 1,175 IMAGE_REUSED, 350 of 362 IMAGE_CONTENT_REUSED), or
--   * one venue in one city, venue and city compared by name so that
--     "Round-Up Saloon" linked by id and by text count once, or
--   * one title in one city.
-- Every arm needs at least two dates. What stays with a person is an image
-- shared across publishers, venues and titles (31 issues), the case where a
-- stock or someone else's picture is likely.
set local lock_timeout = '5s';

create function api_private.event_artwork_has_single_owner(p_url text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  with k as (
    select e.start_date, e.data_source, e.title,
           public.dedup_despace(coalesce(v.name, e.venue_name)) as vkey,
           lower(btrim(coalesce(c.name, e.city))) as ckey
    from public.events e
    left join public.venues v on v.id = e.venue_id
    left join public.cities c on c.id = e.city_id
    where e.duplicate_of_id is null and e.images @> array[p_url]
  )
  select count(*) >= 2
    and count(distinct (k.start_date at time zone 'UTC')::date) >= 2
    and (
      -- one publisher
      bool_and(nullif(btrim(k.data_source), '') is not null)
      and count(distinct k.data_source) = 1
      or
      -- one venue or one title, in one city
      bool_and(nullif(k.ckey, '') is not null)
      and count(distinct k.ckey) = 1
      and (
        bool_and(nullif(k.vkey, '') is not null) and count(distinct k.vkey) = 1
        or bool_and(nullif(public.dedup_despace(k.title), '') is not null)
           and count(distinct public.dedup_despace(k.title)) = 1
      )
    )
  from k;
$$;

revoke all on function api_private.event_artwork_has_single_owner(text) from public, anon, authenticated;

do $patch$
declare
  detector text := pg_get_functiondef('public.event_quality_findings(uuid)'::regprocedure);
  scanner text := pg_get_functiondef('api_private.run_event_quality_scan(integer,text,boolean)'::regprocedure);
  reuse text := pg_get_functiondef('public.event_image_reuse_assessment(uuid,text,text)'::regprocedure);
  series_gate text := 'and not api_private.event_artwork_is_single_series(u)';
  accepted_filter text := 'i.resolution is distinct from ''auto_accepted_single_series_artwork''';
  reuse_flag text := '''should_flag'',event_count>=10 and not same_series,';
  reuse_return text := ' return jsonb_build_object(''contract'',''current-event-artwork-reuse:v1'',''current_image'',true,';
begin
  if (length(detector) - length(replace(detector, series_gate, ''))) / length(series_gate) <> 2
     or (length(scanner) - length(replace(scanner, accepted_filter, ''))) / length(accepted_filter) <> 1
     or (length(reuse) - length(replace(reuse, reuse_flag, ''))) / length(reuse_flag) <> 1
     or (length(reuse) - length(replace(reuse, reuse_return, ''))) / length(reuse_return) <> 1 then
    raise exception 'Event image reuse definitions changed';
  end if;
  -- IMAGE_REUSED: not raised for single-owner artwork.
  execute replace(detector, series_gate,
    series_gate || ' and not api_private.event_artwork_has_single_owner(u)');
  -- An accepted shared image can later be reused by an unrelated event.
  execute replace(scanner, accepted_filter,
    'coalesce(i.resolution, '''') not in (''auto_accepted_single_series_artwork'', ''auto_accepted_single_owner_artwork'')');
  -- IMAGE_CONTENT_REUSED: event-image-quality flags only when should_flag is
  -- true or the image is outside one recurrence cluster; single-owner artwork
  -- counts as one cluster.
  execute replace(replace(reuse,
    reuse_return,
    ' same_series := coalesce(same_series, false) or api_private.event_artwork_has_single_owner(p_image_url);
' || reuse_return),
    'when same_series then ''declared_single_series_artwork''',
    'when same_series then ''single_owner_or_series_artwork''');
end
$patch$;

with urls as materialized (
  select distinct image->>'url' as url
  from public.event_quality_issues i
  cross join lateral jsonb_array_elements(i.evidence->'images') image
  where i.status = 'open' and i.issue_code = 'IMAGE_REUSED' and jsonb_typeof(i.evidence->'images') = 'array'
  union
  select distinct i.evidence->>'url'
  from public.event_quality_issues i
  where i.status = 'open' and i.issue_code = 'IMAGE_CONTENT_REUSED' and i.evidence->>'url' is not null
), owned as materialized (
  select url from urls where api_private.event_artwork_has_single_owner(url)
), candidates as materialized (
  select i.id, to_jsonb(i) as previous_value
  from public.event_quality_issues i
  join public.events e on e.id = i.event_id
  where i.status = 'open' and i.issue_code in ('IMAGE_REUSED', 'IMAGE_CONTENT_REUSED')
    and i.reviewed_by is null and i.reviewed_at is null and i.resolution is null
    and not (i.evidence ?| array['governance_resolution', 'manual_hold', 'manual_review_required'])
    and not coalesce(e.safety_gated, false) and e.duplicate_of_id is null
    and (
      i.issue_code = 'IMAGE_CONTENT_REUSED'
        and coalesce(e.images @> array[i.evidence->>'url'], false)
        and i.evidence->>'url' in (select url from owned)
      or i.issue_code = 'IMAGE_REUSED' and jsonb_typeof(i.evidence->'images') = 'array'
        and exists (
          select 1 from jsonb_array_elements(i.evidence->'images') image
          having count(*) > 0 and bool_and(
            coalesce(e.images @> array[image->>'url'], false)
            and image->>'url' in (select url from owned)))
    )
  for update of i
), accepted as (
  update public.event_quality_issues i
  set status = 'accepted', resolved_at = now(), resolution = 'auto_accepted_single_owner_artwork'
  from candidates c where i.id = c.id
  returning i.id, i.event_id, i.issue_code, c.previous_value, to_jsonb(i) as next_value
), audit as (
  insert into public.admin_review_repairs(entity_type, entity_id, reason, previous_value, next_value)
  select 'event_quality_issue', id, 'auto_accepted_single_owner_artwork', previous_value, next_value
  from accepted
)
update public.event_quality_current q
set open_issue_codes = array(select x from unnest(q.open_issue_codes) x where x <> all(a.codes)),
    issue_codes = array(select x from unnest(q.issue_codes) x where x <> all(a.codes))
from (select event_id, array_agg(distinct issue_code) codes from accepted group by event_id) a
where q.event_id = a.event_id;

do $verify$
begin
  if position('event_artwork_has_single_owner' in
       regexp_replace(pg_get_functiondef('public.event_quality_findings(uuid)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0
     or position('auto_accepted_single_owner_artwork' in
       regexp_replace(pg_get_functiondef('api_private.run_event_quality_scan(integer,text,boolean)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0
     or position('event_artwork_has_single_owner' in
       regexp_replace(pg_get_functiondef('public.event_image_reuse_assessment(uuid,text,text)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'event artwork single-owner gate not installed';
  end if;
end $verify$;
