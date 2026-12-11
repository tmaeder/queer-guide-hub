-- Search queries: delete after 90 days.
--
-- The Privacy and Cookie policies (20700301100300) say usage records,
-- searches included, are kept for 90 days and then deleted automatically.
-- Nothing deleted search_queries by age: rows went only when an account was
-- deleted, so searches from signed-out visits were kept for good. The
-- longest window anything reads from the table is 30 days (search
-- intelligence analytics), so 90 days removes nothing in use.
--
-- 1. run_privacy_retention_purge() gains a search_queries step. The function
--    is patched in place (pg_get_functiondef + one anchored replace) rather
--    than restated, so the other steps cannot drift. The step has its own
--    per-run cap of 50,000: the backlog here is a year of searches, not the
--    small daily trickle the other steps were sized for.
-- 2. privacy_retention_signals() reports oldest_search_query, which the
--    nightly pipeline health check compares with the rule.

do $patch$
declare
  v_src text := pg_get_functiondef('public.run_privacy_retention_purge(integer)'::regprocedure);
  v_anchor constant text := E'  return out;\nend;';
  v_step constant text :=
E'  delete from public.search_queries where ctid in (\n'
'    select ctid from public.search_queries where created_at < now() - interval ''90 days'' limit 50000);\n'
'  get diagnostics n = row_count; out := out || jsonb_build_object(''search_queries'', n);\n\n';
begin
  if position('public.search_queries' in regexp_replace(v_src, '--[^' || chr(10) || ']*', '', 'g')) > 0 then
    return; -- already patched
  end if;
  if (length(v_src) - length(replace(v_src, v_anchor, ''))) / length(v_anchor) <> 1 then
    raise exception 'run_privacy_retention_purge no longer ends with the expected "return out;" — patch it by hand';
  end if;
  execute replace(v_src, v_anchor, v_step || v_anchor);
end
$patch$;

-- Restate the original access rule (99991796691347): clients must not run the
-- purge. Re-executing the definition keeps the ACL on production, but an
-- environment restored without privileges (the CI snapshot) would otherwise
-- leave it callable by PUBLIC.
revoke all on function public.run_privacy_retention_purge(integer) from public, anon, authenticated;

create or replace function public.privacy_retention_signals()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'oldest_session_activity', (select min(coalesce(refreshed_at at time zone 'UTC', updated_at, created_at)) from auth.sessions),
    'oldest_security_event', (select min(created_at) from public.security_events),
    'oldest_access_log', (select min(created_at) from public.access_logs),
    'oldest_cms_audit', (select min("timestamp") from public.cms_audit_log),
    'oldest_import_audit', (select min(created_at) from public.import_audit_log),
    'oldest_signup_funnel_event', (select min(created_at) from public.signup_funnel_events),
    'oldest_search_query', (select min(created_at) from public.search_queries),
    'checkins_with_old_coordinates', (select count(*) from public.venue_checkins
                                       where checked_in_at < now() - interval '31 days'
                                         and (latitude is not null or longitude is not null)));
$$;
revoke all on function public.privacy_retention_signals() from public, anon, authenticated;
grant execute on function public.privacy_retention_signals() to service_role;

do $verify$
begin
  if position('public.search_queries' in regexp_replace(
       pg_get_functiondef('public.run_privacy_retention_purge(integer)'::regprocedure),
       '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'run_privacy_retention_purge does not purge search_queries';
  end if;
  if not (public.privacy_retention_signals() ? 'oldest_search_query') then
    raise exception 'privacy_retention_signals does not report oldest_search_query';
  end if;
  if has_function_privilege('authenticated', 'public.run_privacy_retention_purge(integer)', 'EXECUTE')
     or has_function_privilege('anon', 'public.privacy_retention_signals()', 'EXECUTE') then
    raise exception 'retention functions became callable by clients';
  end if;
end
$verify$;
