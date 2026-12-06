-- Explicit publisher precision; UTC midnight can also be a real evening screening.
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
           case when e.field_provenance#>>'{start_date,precision}'='day' then 'day' else 'datetime' end as date_precision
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

update public.events set field_provenance=field_provenance||jsonb_build_object('start_date',jsonb_build_object('source',website,'precision','day','time_status','pending','checked_at',now()))
where data_source='festival-programme' and external_id like 'c12fa036-ff25-4115-8ce0-e521d0b2a05f|native|%' and venue_name='ONLINE';

do $$ begin
 if (select prosecdef from pg_proc where oid='public.event_programme(uuid)'::regprocedure) then raise exception 'Programme RPC must remain invoker';end if;
end $$;
