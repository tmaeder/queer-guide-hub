set local lock_timeout = '5s';

create index if not exists event_quality_image_url_lookup_idx
  on public.events using gin (images)
  where duplicate_of_id is null;

-- Browse series keys can disappear when occurrences pass. Exact publisher,
-- title and location across dates can still identify a single series.
create function api_private.event_artwork_is_single_series(p_url text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select count(distinct (e.start_date at time zone 'UTC')::date) >= 2
    and (
      count(nullif(btrim(e.series_key), '')) = count(*)
      and count(distinct nullif(btrim(e.series_key), '')) = 1
      or
      count(distinct nullif(btrim(e.series_key), '')) <= 1
      and bool_and(
        nullif(btrim(e.data_source), '') is not null
        and nullif(public.dedup_despace(e.title), '') is not null
        and (e.city_id is not null or nullif(btrim(e.city), '') is not null)
        and (e.venue_id is not null or nullif(public.dedup_despace(e.venue_name), '') is not null)
      )
      and count(distinct (
        e.data_source, public.dedup_despace(e.title),
        coalesce(e.country_id::text, lower(btrim(e.country))),
        coalesce(e.city_id::text, lower(btrim(e.city))),
        coalesce(e.venue_id::text, public.dedup_despace(e.venue_name))
      )) = 1
    )
  from public.events e
  where e.duplicate_of_id is null and e.images @> array[p_url];
$$;

revoke all on function api_private.event_artwork_is_single_series(text) from public, anon, authenticated;

do $patch$
declare
  detector text := pg_get_functiondef('public.event_quality_findings(uuid)'::regprocedure);
  scanner text := pg_get_functiondef('api_private.run_event_quality_scan(integer,text,boolean)'::regprocedure);
  image_join text := 'join public.event_quality_image_clusters ic on ic.image_url=u where ic.event_count>=10';
  accepted_filter text := 'i.issue_code=f.issue_code and i.status=''accepted'' and (';
begin
  if (length(detector) - length(replace(detector, image_join, ''))) / length(image_join) <> 2
     or (length(scanner) - length(replace(scanner, accepted_filter, ''))) / length(accepted_filter) <> 1 then
    raise exception 'Event image reuse scanner definition changed';
  end if;
  execute replace(detector, image_join,
    image_join || ' and not api_private.event_artwork_is_single_series(u)');
  -- An accepted series image can later be reused by an unrelated event.
  execute replace(scanner, accepted_filter,
    'i.issue_code=f.issue_code and i.status=''accepted''
     and i.resolution is distinct from ''auto_accepted_single_series_artwork'' and (');
end
$patch$;

with candidates as materialized (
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
        and api_private.event_artwork_is_single_series(image->>'url')
      )
    )
  for update of i
), accepted as (
  update public.event_quality_issues i
  set status = 'accepted', resolved_at = now(), resolution = 'auto_accepted_single_series_artwork'
  from candidates c where i.id = c.id
  returning i.id, i.event_id, c.previous_value, to_jsonb(i) as next_value
), audit as (
  insert into public.admin_review_repairs(entity_type, entity_id, reason, previous_value, next_value)
  select 'event_quality_issue', id, 'auto_accepted_single_series_artwork', previous_value, next_value
  from accepted
)
update public.event_quality_current q
set open_issue_codes = array_remove(q.open_issue_codes, 'IMAGE_REUSED'),
    issue_codes = array_remove(q.issue_codes, 'IMAGE_REUSED')
from accepted a where q.event_id = a.event_id;
