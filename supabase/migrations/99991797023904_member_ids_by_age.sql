-- The /meet "Age" filter, on the real age instead of profiles.age_range.
--
-- age_range was never written by any editor, so the filter matched nobody.
-- This returns the ids of members whose derived age falls in
-- [p_min_age, p_max_age] (p_max_age NULL = no upper bound), restricted to the
-- members member_ages (99991797022872) would show an age for: opted in via
-- privacy_settings.age_visibility = 'public' and visible to this viewer.
-- The audience rule lives in member_ages only; this function narrows by date
-- of birth and then asks member_ages, so the two cannot drift.
--
-- Members who did not opt in never match an age filter: their age is not
-- shown, so it must not be inferable from a filter either.
-- At most 200 ids (member_ages' cap): the newest 200 opted-in members in
-- the date-of-birth window are checked, so with more than that a few visible
-- older accounts can be missed. Fine at today's member count.

create or replace function public.member_ids_by_age(p_min_age int, p_max_age int default null)
returns setof uuid
language sql
stable
security definer
set search_path to ''
as $function$
  select m.user_id
    from public.member_ages(array(
           select pr.user_id
             from public.profiles pr
            where pr.privacy_settings ->> 'age_visibility' = 'public'
              and pr.date_of_birth is not null
              and pr.date_of_birth <= (current_date - make_interval(years => greatest(coalesce(p_min_age, 0), 0)))::date
              and (p_max_age is null
                   or pr.date_of_birth > (current_date - make_interval(years => p_max_age + 1))::date)
            order by pr.created_at desc
            limit 200
         )) m
   where m.age >= coalesce(p_min_age, 0)
     and (p_max_age is null or m.age <= p_max_age);
$function$;

comment on function public.member_ids_by_age(int, int) is
  'Member ids whose opted-in age is in [p_min_age, p_max_age], for the /meet age filter. '
  'Audience rule delegated to member_ages.';

revoke all on function public.member_ids_by_age(int, int) from public, anon;
grant execute on function public.member_ids_by_age(int, int) to authenticated, service_role;

do $verify$
begin
  if not (select p.prosecdef from pg_proc p
           where p.oid = 'public.member_ids_by_age(int,int)'::regprocedure) then
    raise exception 'member_ids_by_age must be SECURITY DEFINER';
  end if;
  if has_function_privilege('anon', 'public.member_ids_by_age(int,int)', 'EXECUTE') then
    raise exception 'anon must not execute member_ids_by_age';
  end if;
  -- An impossible range must return nothing, whoever is asking.
  if exists (select 1 from public.member_ids_by_age(200, 199)) then
    raise exception 'member_ids_by_age returned a row for an empty range';
  end if;
end
$verify$;
