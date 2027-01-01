-- Venue opening hours that a source carried but the venue never got.
--
-- Measured 2027-01-01: 54 live, non-cruising venues had empty `hours` while a
-- venue_sources payload held them — 42 agendaq (`hours`, weekly intervals,
-- from an October import outside the current commit path), 12 outxout
-- (legacy key `opening_hours`, stored as a JSON string) and 1 lavenderatlas
-- (display text). All current producers emit `normalized.hours` as an object,
-- which commit_venue_staging_item already copies, so this is a one-shot repair.
--
-- No new parser: src/utils/openingHours.ts and functions/_lib/venueHours.ts
-- already read `weekly`, day keys and `display`. The JSON string is stored as
-- the object it encodes.
--
-- Skipped, not guessed:
--   * a venue whose sources disagree (more than one distinct hours value);
--   * an agendaq entry with a start of "23:59", the feed's artefact for
--     midnight ("Fri 23:59-10:00"), which reads as a wrong slot.

set local statement_timeout = '300s';

create temp table _vh on commit drop as
with v as (
  select id from public.venues
  where duplicate_of_id is null
    and closed_at is null
    and coalesce(review_status, '') <> 'archived'
    and category <> 'cruising'
    and (hours is null or hours::text in ('{}', '[]', 'null'))
),
raw as (
  select vs.venue_id, vs.source_slug,
         coalesce(vs.payload->'normalized'->'hours', vs.payload->'normalized'->'opening_hours') as h
  from public.venue_sources vs
  join v on v.id = vs.venue_id
),
parsed as (
  select venue_id, source_slug,
         case
           when jsonb_typeof(h) = 'object' then h
           when jsonb_typeof(h) = 'string' and (h #>> '{}') ~ '^\s*\{' then (h #>> '{}')::jsonb
         end as h
  from raw
  where h is not null and h::text not in ('null', '{}', '[]', '""')
),
usable as (
  select * from parsed p
  where jsonb_typeof(p.h) = 'object'
    and not exists (
      select 1 from jsonb_array_elements(coalesce(p.h->'weekly', '[]'::jsonb)) e
      where e->>'start' = '23:59'
    )
)
select venue_id, min(source_slug) as source_slug, (array_agg(h))[1] as h
from usable
group by venue_id
having count(distinct h) = 1;

update public.venues v
set hours = case when x.h ? 'source' then x.h else x.h || jsonb_build_object('source', x.source_slug) end
from _vh x
where v.id = x.venue_id
  and (v.hours is null or v.hours::text in ('{}', '[]', 'null'));

do $verify$
declare v_n int; v_left int;
begin
  select count(*) into v_n from _vh;
  raise notice 'venue hours backfill: % venues filled', v_n;
  select count(*) into v_left
  from _vh x join public.venues v on v.id = x.venue_id
  where v.hours is null or v.hours::text in ('{}', '[]', 'null');
  if v_left <> 0 then
    raise exception 'venue hours backfill: % candidates still empty', v_left;
  end if;
end
$verify$;
