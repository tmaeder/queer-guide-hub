-- Match public biographies to a canonical profession or its approved aliases.
create function public.get_public_profession_people(p_profession text default null)
returns setof public.personalities
language sql stable security invoker set search_path='' as $fn$
  with requested as (
    select nullif(lower(btrim(p_profession)),'') as label
  ), canonical as (
    select p.slug,p.name,p.aliases
    from public.professions p,requested r
    where p.is_active and (lower(p.name)=r.label or p.slug=r.label)
  ), accepted as (
    select r.label from requested r where r.label is not null
    union
    select lower(btrim(spelling))
    from canonical p cross join lateral unnest(array[p.name]||coalesce(p.aliases,'{}')) spelling
  ), filters as (
    select array(select label from accepted) as labels,array(select slug from canonical) as roles
  )
  select p.*
  from public.personalities p cross join requested r cross join filters f
  where p.visibility='public' and p.duplicate_of_id is null and not p.is_adult
    and (
      (r.label is null and p.profession is not null)
      or lower(btrim(p.profession))=any(f.labels)
      or case when strpos(p.profession,',')>0 then exists (
        select 1 from string_to_table(p.profession,',') token where lower(btrim(token))=any(f.labels)
      ) else false end
      or p.roles && f.roles
    )
  order by p.name,p.id
  limit 1000
$fn$;

revoke all on function public.get_public_profession_people(text) from public;
grant execute on function public.get_public_profession_people(text) to anon,authenticated,service_role;
