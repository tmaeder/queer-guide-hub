-- Under RLS, ILIKE cannot use the title trigram index. Only the IDs of
-- editorially visible, public, ungated matches leave this private helper.
create or replace function api_private.public_event_title_ids(p_query text)
returns setof uuid
language sql stable rows 50 security definer set search_path = ''
as $$
  select e.id
  from public.events e
  where e.is_public and not e.safety_gated and e.duplicate_of_id is null
    and (e.review_status is null or e.review_status not in ('archived','pending','pending_review','rejected'))
    and length(btrim(p_query)) >= 2
    and e.title ilike '%' || replace(replace(replace(btrim(p_query), E'\\', E'\\\\'), '%', E'\\%'), '_', E'\\_') || '%'
$$;

-- Return rows through the caller's RLS policies. Keep the directory's
-- supplemental upcoming description matches separate from the title scan.
create or replace function public.public_event_matches(p_query text, p_descriptions boolean default false)
returns setof public.events
language sql stable security invoker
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
       and d.is_public and d.duplicate_of_id is null and d.start_date >= now()
       and d.description ilike '%' || replace(replace(replace(btrim(p_query), E'\\', E'\\\\'), '%', E'\\%'), '_', E'\\_') || '%'
     order by d.start_date limit 100)
  ) hits on e.id = hits.id
  where e.is_public and e.duplicate_of_id is null
    and (e.review_status is null or e.review_status not in ('archived','pending','pending_review','rejected'))
$$;
revoke all on function api_private.public_event_title_ids(text) from public;
revoke all on function public.public_event_matches(text,boolean) from public;
grant execute on function api_private.public_event_title_ids(text) to anon, authenticated, service_role;
grant execute on function public.public_event_matches(text,boolean) to anon, authenticated, service_role;
notify pgrst, 'reload schema';
