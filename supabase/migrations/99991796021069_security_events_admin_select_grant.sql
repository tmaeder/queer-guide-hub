-- /admin/security has shown "Security events could not be loaded" for every
-- admin: security_events carries an admin-only SELECT policy
-- ("Only admins can view security events", has_role_jwt('admin')) but the
-- authenticated role was never granted SELECT on the table, so PostgREST
-- answered 42501 before RLS was ever consulted.
--
-- Grant SELECT only. The policy is what restricts rows to admins; without
-- the grant the policy is unreachable. No INSERT/UPDATE/DELETE: writes stay
-- service_role-only (security_events_service_role_insert).

grant select on public.security_events to authenticated;

do $verify$
begin
  if not has_table_privilege('authenticated', 'public.security_events', 'SELECT') then
    raise exception 'authenticated still lacks SELECT on security_events';
  end if;
  if has_table_privilege('anon', 'public.security_events', 'SELECT') then
    raise exception 'anon must not read security_events';
  end if;
  if has_table_privilege('authenticated', 'public.security_events', 'INSERT') then
    raise exception 'authenticated must not write security_events';
  end if;
  if not exists (
    select 1 from pg_policy
    where polrelid = 'public.security_events'::regclass
      and polcmd in ('r', '*')
      and pg_get_expr(polqual, polrelid) ilike '%has_role_jwt(''admin''%'
  ) then
    raise exception 'admin-only SELECT policy on security_events is missing';
  end if;
  if not (select relrowsecurity from pg_class where oid = 'public.security_events'::regclass) then
    raise exception 'RLS must stay enabled on security_events';
  end if;
end
$verify$;
