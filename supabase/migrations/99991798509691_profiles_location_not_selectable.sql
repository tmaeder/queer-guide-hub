-- profiles.location is no longer a column other members can read.
--
-- privacy_settings.location_visibility decides who sees a member's location. Lists and
-- search have used member_locations / member_ids_by_location since
-- member_location_visibility, but both API roles could still read the raw column and so
-- step around the setting. This withdraws that, now that no released frontend selects it.
--
-- Readers checked before revoking:
--   * the member's own row comes through get_my_profile(), other people's through
--     get_public_profile_safe(), admin reads through the admin_* RPCs, all SECURITY DEFINER;
--   * recommend_groups and get_user_signal are SECURITY DEFINER too;
--   * public_profiles (security_invoker) names the column and carries no grant to either
--     API role; profile_status_v does not name it.
-- INSERT and UPDATE stay granted: members still edit their own location.

revoke select (location) on public.profiles from anon, authenticated;

-- profiles_column_exposure() holds its own copy of both allowlists: narrow them, so a
-- later re-grant is reported by the CI gate.
do $patch$
declare
  v_src text := pg_get_functiondef('public.profiles_column_exposure()'::regprocedure);
  v_auth text := $s$'is_business','location','presence_visibility'$s$;
  v_anon text := $s$'bio','location','created_at'$s$;
begin
  if position($s$'location'$s$ in v_src) = 0 then
    raise notice 'profiles_column_exposure() already excludes location; skipping';
    return;
  end if;
  if (length(v_src) - length(replace(v_src, v_auth, ''))) / length(v_auth) <> 1
     or (length(v_src) - length(replace(v_src, v_anon, ''))) / length(v_anon) <> 1 then
    raise exception 'profiles_column_exposure() no longer has the expected allowlist text';
  end if;
  execute replace(replace(v_src,
    v_auth, $s$'is_business','presence_visibility'$s$),
    v_anon, $s$'bio','created_at'$s$);
end
$patch$;

do $verify$
begin
  if has_column_privilege('anon', 'public.profiles', 'location', 'SELECT')
     or has_column_privilege('authenticated', 'public.profiles', 'location', 'SELECT') then
    raise exception 'P1 failed: profiles.location is still readable';
  end if;
  if not has_column_privilege('authenticated', 'public.profiles', 'location', 'UPDATE') then
    raise exception 'P2 failed: members can no longer edit their own location';
  end if;
  if not has_column_privilege('anon', 'public.profiles', 'bio', 'SELECT')
     or not has_column_privilege('authenticated', 'public.profiles', 'bio', 'SELECT') then
    raise exception 'P3 failed: the directory columns were withdrawn too';
  end if;
  if not has_function_privilege('authenticated', 'public.member_locations(uuid[])', 'EXECUTE') then
    raise exception 'P4 failed: lists have no way left to show a shared location';
  end if;
  if position($s$'location'$s$ in regexp_replace(
       pg_get_functiondef('public.profiles_column_exposure()'::regprocedure),
       '--[^' || chr(10) || ']*', '', 'g')) > 0 then
    raise exception 'P5 failed: profiles_column_exposure() still allows location';
  end if;
end
$verify$;
