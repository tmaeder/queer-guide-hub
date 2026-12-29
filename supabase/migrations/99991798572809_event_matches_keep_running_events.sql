-- An event that has started but not ended is still on, but the description
-- lookup kept only future start dates, so a festival on its second day was
-- missing when the term appears only in its description. Running events get
-- their own limit: "party" matches 240 of them, enough to push every future
-- event out of a shared 100. Everything else is unchanged from 99991798541523, with the search path 99991798541524 pinned.
create or replace function public.public_event_matches(p_query text, p_descriptions boolean default false)
returns setof public.events
language sql stable security invoker set search_path = ''
as $$
  select e.* from public.events e
  join (
    select id from api_private.public_event_title_ids(p_query) as t(id)
    union
    select g.id from public.events g
    where (select auth.uid()) is not null and g.safety_gated and g.is_public
      and length(btrim(p_query)) >= 2
      and g.title ilike '%' || replace(replace(replace(btrim(p_query), E'\\', E'\\\\'), '%', E'\\%'), '_', E'\\_') || '%'
    union
    (select d.id from public.events d
     where p_descriptions and length(btrim(p_query)) >= 2
       and d.is_public and d.duplicate_of_id is null
       and d.start_date >= now()
       and d.description ilike '%' || replace(replace(replace(btrim(p_query), E'\\', E'\\\\'), '%', E'\\%'), '_', E'\\_') || '%'
     order by d.start_date limit 100)
    union
    (select r.id from public.events r
     where p_descriptions and length(btrim(p_query)) >= 2
       and r.is_public and r.duplicate_of_id is null
       and (r.review_status is null or r.review_status not in ('archived','pending','pending_review','rejected'))
       and r.start_date < now() and r.end_date >= now()
       and r.description ilike '%' || replace(replace(replace(btrim(p_query), E'\\', E'\\\\'), '%', E'\\%'), '_', E'\\_') || '%'
     order by r.start_date desc limit 100)
  ) hits on e.id = hits.id
  where e.is_public and e.duplicate_of_id is null
    and (e.review_status is null or e.review_status not in ('archived','pending','pending_review','rejected'))
$$;
