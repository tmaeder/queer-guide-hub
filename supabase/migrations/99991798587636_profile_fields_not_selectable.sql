-- Profile fields with their own visibility setting are no longer columns others can read.
--
-- identity_visibility, pronouns_visibility, interests_visibility, contact_visibility,
-- relationships_visibility and age_visibility decide who sees these fields, and the member
-- directory follows them since member_card_details. Both API roles could still read the raw
-- columns and so step around the settings. privacy_settings itself told every member what
-- another member hides.
--
-- Readers checked before revoking: no frontend, worker or edge function selects these
-- columns with a member's token. The own row comes through get_my_profile(), other people's
-- through get_public_profile_safe(), admin reads through admin_*, matching and discovery
-- through SECURITY DEFINER functions. The invoker views the API roles may read
-- (profile_status_v, intimate_discovery_v) name none of them; the RLS policies on profiles
-- read privacy_settings, which needs no column privilege.
-- INSERT and UPDATE stay as they are: members still edit their own profile.

revoke select (
  gender_identity, sexual_orientation, pronouns, occupation, education, website, social_links,
  relationship_status, has_children, has_pets, age_range, privacy_settings
) on public.profiles from anon, authenticated;

-- profiles_column_exposure() holds its own copy of both allowlists: narrow them, so a
-- later re-grant is reported by the CI gate.
do $patch$
declare
  v_src text := pg_get_functiondef('public.profiles_column_exposure()'::regprocedure);
  v_col text;
begin
  foreach v_col in array array[
    'gender_identity','sexual_orientation','pronouns','occupation','education','website',
    'social_links','relationship_status','has_children','has_pets','age_range','privacy_settings'
  ] loop
    -- Every listed column is followed by another one, so this drops the entry whole.
    v_src := regexp_replace(v_src, '''' || v_col || ''',\s*', '', 'g');
  end loop;
  execute v_src;
end
$patch$;

do $verify$
declare
  v_bad text;
  v_code text := regexp_replace(
    pg_get_functiondef('public.profiles_column_exposure()'::regprocedure),
    '--[^' || chr(10) || ']*', '', 'g');
begin
  select string_agg(r || '.' || c, ', ') into v_bad
    from unnest(array['anon','authenticated']) r
   cross join unnest(array[
    'gender_identity','sexual_orientation','pronouns','occupation','education','website',
    'social_links','relationship_status','has_children','has_pets','age_range','privacy_settings'
   ]) c
   where has_column_privilege(r, 'public.profiles', c, 'SELECT')
      or position('''' || c || '''' in v_code) > 0;
  if v_bad is not null then
    raise exception 'P1 failed: still readable or still allowlisted: %', v_bad;
  end if;

  select string_agg(r || '.' || c, ', ') into v_bad
    from unnest(array['anon','authenticated']) r
   cross join unnest(array[
    'user_id','display_name','avatar_url','bio','user_mode','is_business','verified_identity',
    'created_at']) c
   where not has_column_privilege(r, 'public.profiles', c, 'SELECT')
      or position('''' || c || '''' in v_code) = 0;
  if v_bad is not null then
    raise exception 'P2 failed: the directory lost a column it reads: %', v_bad;
  end if;

  if not has_column_privilege('authenticated', 'public.profiles', 'gender_identity', 'UPDATE')
     or not has_column_privilege('authenticated', 'public.profiles', 'privacy_settings', 'UPDATE') then
    raise exception 'P3 failed: members can no longer edit their own profile';
  end if;
  if not has_function_privilege('authenticated', 'public.member_card_details(uuid[])', 'EXECUTE') then
    raise exception 'P4 failed: the directory has no way left to show shared fields';
  end if;
end
$verify$;
