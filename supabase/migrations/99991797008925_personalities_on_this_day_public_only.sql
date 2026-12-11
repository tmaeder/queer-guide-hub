-- personalities_on_this_day: only public people.
--
-- The RPC is callable by anon (through the public invoker wrapper created by
-- 20261021174528; the implementation lives in api_private and runs as
-- definer, so it bypasses the personalities RLS). It filtered only
-- duplicate_of_id, so it returned name, slug, image, profession and
-- nationality of draft and soft-archived rows too: the personhood
-- disposition (20260607400000) parks misfiled organisations and non-persons
-- at visibility = 'draft', and drafts are personalities not yet released.
-- personalities_anniversaries (20260711121000) added this filter for the
-- same reason; this brings the older per-day RPC in line.
--
-- Body otherwise unchanged from 20260531210204. CREATE OR REPLACE keeps the
-- function's owner, grants and OID, so the public wrapper keeps working.
-- 18+ personalities are not filtered here: the site itself shows them to
-- signed-out visitors behind a default-off filter, and changing that is a
-- separate decision.

create or replace function api_private.personalities_on_this_day(
  p_today date default current_date,
  p_limit int  default 12
) returns jsonb
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select coalesce(jsonb_agg(obj order by featured desc, years_ago, nm), '[]'::jsonb)
  from (
    select obj, nm, featured, years_ago
    from (
      select jsonb_build_object(
               'id', p.id, 'name', p.name, 'slug', p.slug, 'image_url', p.image_url,
               'profession', p.profession, 'nationality', p.nationality,
               'anniversary', 'born', 'date', p.birth_date,
               'years_ago', (extract(year from p_today) - extract(year from p.birth_date))::int,
               'featured', coalesce(p.is_featured, false)
             ) as obj,
             p.name as nm, coalesce(p.is_featured, false) as featured,
             (extract(year from p_today) - extract(year from p.birth_date))::int as years_ago
      from public.personalities p
      where p.duplicate_of_id is null and p.visibility = 'public' and p.birth_date is not null
        and extract(month from p.birth_date) = extract(month from p_today)
        and extract(day   from p.birth_date) = extract(day   from p_today)
      union all
      select jsonb_build_object(
               'id', p.id, 'name', p.name, 'slug', p.slug, 'image_url', p.image_url,
               'profession', p.profession, 'nationality', p.nationality,
               'anniversary', 'died', 'date', p.death_date,
               'years_ago', (extract(year from p_today) - extract(year from p.death_date))::int,
               'featured', coalesce(p.is_featured, false)
             ),
             p.name, coalesce(p.is_featured, false),
             (extract(year from p_today) - extract(year from p.death_date))::int
      from public.personalities p
      where p.duplicate_of_id is null and p.visibility = 'public' and p.death_date is not null
        and extract(month from p.death_date) = extract(month from p_today)
        and extract(day   from p.death_date) = extract(day   from p_today)
    ) u
    order by featured desc, years_ago, nm
    limit greatest(p_limit, 0)
  ) lim;
$$;

do $verify$
declare
  v_src text := pg_get_functiondef('api_private.personalities_on_this_day(date, integer)'::regprocedure);
begin
  if (length(v_src) - length(replace(v_src, 'p.visibility = ''public''', ''))) / length('p.visibility = ''public''') <> 2 then
    raise exception 'personalities_on_this_day must filter visibility = public in both branches';
  end if;
  if not has_function_privilege('anon', 'public.personalities_on_this_day(date, integer)', 'EXECUTE') then
    raise exception 'personalities_on_this_day lost its anon grant';
  end if;
end
$verify$;
