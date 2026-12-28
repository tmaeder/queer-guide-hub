-- Keep explicit publisher precision, but do not invent a clock for legacy date-only bounds.
-- Mirrors isDateOnlyEvent in src/lib/event-time.ts only where no precision is recorded.
-- CREATE OR REPLACE retains the existing invoker function, ACL and row visibility.
CREATE OR REPLACE FUNCTION public.event_programme(p_event_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  with root as (
    select coalesce(e.parent_event_id, e.id) as id
    from public.events e
    where e.id = p_event_id
  ),
  umbrella as (
    select e.id, e.slug, e.title, e.start_date, e.end_date, e.city, e.country,
           e.pride_subtypes, e.event_type
    from public.events e join root r on r.id = e.id
    where e.duplicate_of_id is null
  ),
  children as (
    select e.id, e.slug, e.title, e.start_date, e.end_date, e.pride_subtypes,
           e.event_type, e.venue_name, e.venue_id, e.address, e.ticket_url,
           e.is_free, e.price_min, e.price_max, e.currency, e.status, e.images, e.programme_role, e.programme_official,
           case
             when e.field_provenance#>>'{start_date,precision}'='day' then 'day'
             when nullif(e.field_provenance#>>'{start_date,precision}','') is not null then 'datetime'
             when date_trunc('second', e.start_date at time zone 'UTC')::time = time '00:00:00'
               and (e.end_date is null or
                 date_trunc('minute', e.end_date at time zone 'UTC')::time in (time '00:00', time '23:59'))
               then 'day'
             else 'datetime'
           end as date_precision
    from public.events e join root r on e.parent_event_id = r.id
    where e.duplicate_of_id is null
      and coalesce(e.status, '') <> 'archived'
    order by e.start_date, e.title
  )
  select jsonb_build_object(
    'umbrella', (select to_jsonb(u) from umbrella u),
    'children', coalesce((select jsonb_agg(to_jsonb(c)) from children c), '[]'::jsonb)
  );
$function$
;
