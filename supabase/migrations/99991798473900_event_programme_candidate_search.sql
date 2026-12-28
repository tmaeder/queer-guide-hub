-- Keep the existing suggestions RPC intact. Search all eligible candidates before
-- the limit; callers still see only rows allowed by their own events RLS policies.
CREATE OR REPLACE FUNCTION public.event_programme_candidates_search(p_event_id uuid, p_search text, p_limit integer DEFAULT 40)
 RETURNS TABLE (
   id uuid, slug text, title text, start_date timestamptz, end_date timestamptz,
   event_type text, venue_name text, data_source text
 )
 LANGUAGE sql
 STABLE
 SECURITY INVOKER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  with umbrella as (
    select e.id, e.city_id, e.city, e.start_date,
           coalesce(e.end_date, e.start_date) as end_date
    from public.events e
    where e.id = p_event_id and e.parent_event_id is null
  )
  select c.id, c.slug, c.title, c.start_date, c.end_date,
         c.event_type, c.venue_name, c.data_source
  from public.events c, umbrella u
  where c.id <> u.id
    and c.parent_event_id is null
    and c.duplicate_of_id is null
    and coalesce(c.status, '') <> 'archived'
    and (
      (u.city_id is not null and c.city_id = u.city_id)
      or (u.city_id is null and u.city is not null and lower(c.city) = lower(u.city))
    )
    -- A satellite may open a few days before the umbrella's own span and run a
    -- little past it; the window is deliberately wider than the span itself.
    and c.start_date >= u.start_date - interval '10 days'
    and c.start_date <= u.end_date + interval '10 days'
    and not exists (select 1 from public.events k where k.parent_event_id = c.id)
  -- Literal title match BEFORE the bounded LIMIT. No LIKE wildcards or unbounded query.
  and char_length(btrim(coalesce(p_search, ''))) <= 120
  and (nullif(btrim(coalesce(p_search, '')), '') is null
       or strpos(lower(c.title), lower(btrim(p_search))) > 0)
  order by c.start_date, c.title, c.id
  limit greatest(1, least(coalesce(p_limit, 40), 200));
$function$;

COMMENT ON FUNCTION public.event_programme_candidates_search(uuid, text, integer) IS
  'Title search within the same-city, bounded-date, unattached programme suggestion set; does not attach or mutate any event.';

-- Same intended authenticated/service roles as the original admin RPC, not a
-- new unauthenticated catalogue search.
REVOKE ALL ON FUNCTION public.event_programme_candidates_search(uuid, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.event_programme_candidates_search(uuid, text, integer) TO authenticated, service_role;
