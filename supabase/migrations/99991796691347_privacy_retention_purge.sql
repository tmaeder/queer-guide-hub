-- Data held: keep personal data only as long as it is useful.
-- Plan: docs/plans/2026-12-08-member-privacy-security-design.md (slice 3).
--
-- Measured before this change (2026-12-08): 14,722 auth sessions for 22
-- accounts, every one carrying an IP address and browser string, none ever
-- expiring; security/audit logs going back to July 2025 with no cleanup;
-- 7,079 sign-up funnel rows kept forever; account deletion clearing the user id
-- on the security tables but leaving the IP address and browser string.
--
-- Nightly run_privacy_retention_purge():
--   * auth.sessions idle 90 days are deleted. That also signs them out: their
--     refresh tokens and MFA claims cascade. This is what enforces "signed out
--     after 90 days without use" (no Auth project setting is involved).
--   * security_events, access_logs, security_monitoring, suspicious_activities,
--     cms_audit_log, import_audit_log: deleted after 180 days.
--   * signup_funnel_events: deleted after 90 days (the retention the
--     user_events_hardening migration promised for this table).
--   * venue_checkins: exact coordinates cleared after 30 days; the venue stays.
-- Each step is capped per run so a backlog drains over several nights.
--
-- Account deletion now also clears ip_address and user_agent on the security
-- rows whose user id it clears.

create or replace function public.run_privacy_retention_purge(p_limit integer default 5000)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  cap constant integer := greatest(1, least(coalesce(p_limit, 5000), 20000));
  n integer;
  out jsonb := '{}'::jsonb;
begin
  delete from auth.sessions where id in (
    select id from auth.sessions
     where coalesce(refreshed_at at time zone 'UTC', updated_at, created_at) < now() - interval '90 days'
     limit cap);
  get diagnostics n = row_count; out := out || jsonb_build_object('sessions', n);

  delete from public.security_events where ctid in (
    select ctid from public.security_events where created_at < now() - interval '180 days' limit cap);
  get diagnostics n = row_count; out := out || jsonb_build_object('security_events', n);

  delete from public.access_logs where ctid in (
    select ctid from public.access_logs where created_at < now() - interval '180 days' limit cap);
  get diagnostics n = row_count; out := out || jsonb_build_object('access_logs', n);

  delete from public.security_monitoring where ctid in (
    select ctid from public.security_monitoring where created_at < now() - interval '180 days' limit cap);
  get diagnostics n = row_count; out := out || jsonb_build_object('security_monitoring', n);

  delete from public.suspicious_activities where ctid in (
    select ctid from public.suspicious_activities where created_at < now() - interval '180 days' limit cap);
  get diagnostics n = row_count; out := out || jsonb_build_object('suspicious_activities', n);

  delete from public.cms_audit_log where ctid in (
    select ctid from public.cms_audit_log where "timestamp" < now() - interval '180 days' limit cap);
  get diagnostics n = row_count; out := out || jsonb_build_object('cms_audit_log', n);

  delete from public.import_audit_log where ctid in (
    select ctid from public.import_audit_log where created_at < now() - interval '180 days' limit cap);
  get diagnostics n = row_count; out := out || jsonb_build_object('import_audit_log', n);

  delete from public.signup_funnel_events where ctid in (
    select ctid from public.signup_funnel_events where created_at < now() - interval '90 days' limit cap);
  get diagnostics n = row_count; out := out || jsonb_build_object('signup_funnel_events', n);

  update public.venue_checkins set latitude = null, longitude = null
   where ctid in (select ctid from public.venue_checkins
                   where checked_in_at < now() - interval '30 days'
                     and (latitude is not null or longitude is not null)
                   limit cap);
  get diagnostics n = row_count; out := out || jsonb_build_object('checkin_coordinates_cleared', n);

  return out;
end;
$$;
revoke all on function public.run_privacy_retention_purge(integer) from public, anon, authenticated;

-- Oldest row still held per rule, so a stalled purge is visible.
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
    'checkins_with_old_coordinates', (select count(*) from public.venue_checkins
                                       where checked_in_at < now() - interval '31 days'
                                         and (latitude is not null or longitude is not null)));
$$;
revoke all on function public.privacy_retention_signals() from public, anon, authenticated;
grant execute on function public.privacy_retention_signals() to service_role;

-- Account deletion: the security rows keep no IP address or browser string.
do $patch$
declare
  v_src text := pg_get_functiondef('public._delete_user_data_before_email(uuid)'::regprocedure);
  v_pairs text[][] := array[
    array['update security_events      set user_id        = null where user_id        = p_user_id;',
          'update security_events      set user_id = null, ip_address = null, user_agent = null where user_id = p_user_id;'],
    array['update security_monitoring  set user_id        = null where user_id        = p_user_id;',
          'update security_monitoring  set user_id = null, ip_address = null, user_agent = null where user_id = p_user_id;'],
    array['update suspicious_activities set user_id       = null where user_id        = p_user_id;',
          'update suspicious_activities set user_id = null, ip_address = null, user_agent = null where user_id = p_user_id;']
  ];
  i int;
begin
  for i in 1 .. array_length(v_pairs, 1) loop
    if (length(v_src) - length(replace(v_src, v_pairs[i][1], ''))) / length(v_pairs[i][1]) <> 1 then
      raise exception 'account deletion no longer has the expected line: %', v_pairs[i][1];
    end if;
    v_src := replace(v_src, v_pairs[i][1], v_pairs[i][2]);
  end loop;
  execute v_src;
end
$patch$;

insert into public.admin_automations
  (name, slug, action, enabled, trigger, schedule, conditions, managed_by, description, auto_pause_threshold)
values (
  'Privacy retention purge', 'privacy_retention_purge',
  jsonb_build_object('type', 'cron', 'command', 'SELECT public.run_privacy_retention_purge(5000)', 'jobname', 'privacy_retention_purge'),
  true, '{"type":"schedule"}'::jsonb, '20 4 * * *', '[]'::jsonb, 'system',
  'Nightly: deletes sign-in sessions idle 90 days (signing them out), security and audit logs older than 180 days, sign-up funnel events older than 90 days, and clears check-in coordinates older than 30 days.',
  3
)
on conflict (slug) do nothing;

select cron.schedule('privacy_retention_purge', '20 4 * * *', 'SELECT public.run_privacy_retention_purge(5000)');

do $verify$
declare
  -- Comments stripped: the definition carries its own prose.
  v_src text := regexp_replace(pg_get_functiondef('public._delete_user_data_before_email(uuid)'::regprocedure),
                               '--[^\n]*', '', 'g');
  v_out jsonb;
  v_sig jsonb;
begin
  if position('ip_address = null' in v_src) = 0 then
    raise exception 'P1 failed: account deletion does not clear IP addresses';
  end if;
  if has_function_privilege('authenticated', 'public.run_privacy_retention_purge(integer)', 'EXECUTE')
     or has_function_privilege('anon', 'public.privacy_retention_signals()', 'EXECUTE') then
    raise exception 'P2 failed: retention functions callable by clients';
  end if;
  if not exists (select 1 from cron.job where jobname = 'privacy_retention_purge') then
    raise exception 'P3 failed: cron missing';
  end if;

  -- Run it once, then check nothing older than the rules is left (the backlog
  -- today is below one run's cap on every table).
  v_out := public.run_privacy_retention_purge(20000);
  v_sig := public.privacy_retention_signals();
  if (v_sig->>'oldest_session_activity')::timestamptz < now() - interval '90 days'
     or (v_sig->>'oldest_security_event')::timestamptz < now() - interval '180 days'
     or (v_sig->>'oldest_signup_funnel_event')::timestamptz < now() - interval '90 days' then
    raise exception 'P4 failed: rows older than the rules remain after a run: % (ran: %)', v_sig, v_out;
  end if;
end
$verify$;
