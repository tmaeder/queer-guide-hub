-- The member directory shows and filters profile fields only when the member shares them.
--
-- /meet/members read gender_identity, pronouns, occupation and education straight from
-- profiles, so identity_visibility (default: friends), pronouns_visibility and
-- interests_visibility were ignored there: a stranger saw a gender identity the profile
-- page hides, and the Gender filter found members by it.
--
-- Same shape as member_locations: both functions ask get_public_profile_safe per member,
-- so profile visibility, blocks, hidden test accounts and each field's own setting are the
-- rule the profile page uses. Signed-in members only.
--
-- Direct read access to the columns is withdrawn in a SECOND migration, once the frontend
-- that stops selecting them is live.

-- The existing profile lens can encounter malformed legacy JSON settings.
-- A directory lookup must not return a private setting or its raw value in
-- an exception. Fail closed for this member, not for every other safe match.
create or replace function api_private.member_directory_safe_profile(p_user_id uuid)
returns jsonb
language plpgsql
stable
set search_path to ''
as $fn$
begin
  if auth.uid() is null then return null; end if;
  return api_private.get_public_profile_safe(p_user_id);
exception when data_exception then
  return null;
end;
$fn$;
revoke all on function api_private.member_directory_safe_profile(uuid)
  from public, anon, authenticated, service_role;

create or replace function public.member_card_details(p_user_ids uuid[])
returns table (
  user_id uuid,
  location text,
  pronouns text,
  gender_identity text,
  occupation text
)
language sql
stable
security definer
set search_path to ''
as $function$
  with visible as materialized (
    select pr.user_id, api_private.member_directory_safe_profile(pr.user_id) as safe
    from public.profiles pr
    where (select auth.uid()) is not null and pr.user_id = any ((p_user_ids)[1:200])
  )
  select s.user_id,
         nullif(btrim(s.safe ->> 'location'), ''),
         nullif(btrim(s.safe ->> 'pronouns'), ''),
         nullif(btrim(s.safe ->> 'gender_identity'), ''),
         nullif(btrim(s.safe ->> 'occupation'), '')
    from visible s
   where s.safe is not null;
$function$;

comment on function public.member_card_details(uuid[]) is
  'Fields for member directory cards, per viewer: each one only when get_public_profile_safe '
  'shows it to this viewer, otherwise null. At most 200 ids.';

-- Ids for the directory's gender, occupation and education filters. A value the viewer may
-- not see must not be findable either. Filters that are null or blank do not apply; with
-- none set, nobody is returned. Apply the cap only to visible matches: raw
-- hidden values must not crowd out a visible member or influence the output.
create or replace function public.member_ids_by_details(
  p_gender_identity text default null,
  p_occupation text default null,
  p_education text default null
)
returns setof uuid
language sql
stable
security definer
set search_path to ''
as $function$
  with wanted as materialized (
    select nullif(btrim(p_gender_identity), '') as gender,
           lower(nullif(btrim(p_occupation), '')) as job,
           nullif(btrim(p_education), '') as school
     where (select auth.uid()) is not null
       and coalesce(length(btrim(p_gender_identity)), 0) <= 200
       and coalesce(length(btrim(p_occupation)), 0) <= 200
       and coalesce(length(btrim(p_education)), 0) <= 200
  ),
  -- Materialized on viewer-safe values, independent of the raw search
  -- predicate. Filtering or limiting raw hidden values first leaks through
  -- the presence/absence of otherwise visible results, even if later masked.
  visible as materialized (
    select pr.user_id, pr.created_at,
           api_private.member_directory_safe_profile(pr.user_id) as safe
      from public.profiles pr
     cross join wanted w
     where coalesce(w.gender, w.job, w.school) is not null
  )
  select s.user_id
    from visible s
   cross join wanted w
   where s.safe is not null
     and (w.gender is null or s.safe ->> 'gender_identity' = w.gender)
     and (w.job is null or strpos(lower(s.safe ->> 'occupation'), w.job) > 0)
     and (w.school is null or s.safe ->> 'education' = w.school)
   order by s.created_at desc nulls last, s.user_id
   limit 300;
$function$;

comment on function public.member_ids_by_details(text, text, text) is
  'Member ids matching the gender, occupation and education filters, only where the viewer '
  'may see the matched field. At most 300 visible matches, newest first, then member ID.';

revoke all on function public.member_card_details(uuid[]) from public, anon;
revoke all on function public.member_ids_by_details(text, text, text) from public, anon;
grant execute on function public.member_card_details(uuid[]) to authenticated, service_role;
grant execute on function public.member_ids_by_details(text, text, text) to authenticated, service_role;

do $verify$
begin
  if has_function_privilege('anon', 'public.member_card_details(uuid[])', 'EXECUTE')
     or has_function_privilege('anon', 'public.member_ids_by_details(text,text,text)', 'EXECUTE') then
    raise exception 'P1 failed: anon can read member details';
  end if;
  -- A migration has no signed-in viewer, so neither may return anything.
  if exists (select 1 from public.member_card_details(
               array(select user_id from public.profiles limit 20)))
     or exists (select 1 from public.member_ids_by_details(p_occupation => 'a')) then
    raise exception 'P2 failed: member details were returned without a signed-in viewer';
  end if;
end
$verify$;
