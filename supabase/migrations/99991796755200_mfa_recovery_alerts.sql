-- Two-factor recovery: tell the member, and record it.
--
-- 99991796712710 added recovery codes. A code turns two-factor sign-in off,
-- which is exactly what someone holding a stolen password and a stolen code
-- sheet would do, and nothing told the member. Now:
--   * every successful use emails the member (always, like a password change:
--     the login_alerts switch does not apply). With discreet notifications on,
--     the email is the neutral form used by notify_new_sign_in.
--   * security_events records MFA_RECOVERY_CODE_USED and, when the hourly
--     limit is hit, MFA_RECOVERY_RATE_LIMITED.
--
-- security_events.valid_security_event_types is an allow-list, and
-- log_enhanced_security_event swallows a violation, so a new type that is
-- not added here records nothing and looks as if it did. The list is widened
-- from the LIVE constraint (values read back out of its definition), never
-- restated by hand, so a type someone added since cannot be dropped.

-- 1. Widen the event-type allow-list.
do $widen$
declare
  v_def text;
  v_vals text[];
begin
  select pg_get_constraintdef(oid) into v_def
    from pg_constraint
   where conrelid = 'public.security_events'::regclass
     and conname = 'valid_security_event_types';
  if v_def is null then
    raise notice 'valid_security_event_types not present; nothing to widen';
    return;
  end if;

  select array_agg(distinct m[1] order by m[1]) into v_vals
    from regexp_matches(v_def, '''([^'']+)''', 'g') as m;
  if coalesce(cardinality(v_vals), 0) < 10 then
    raise exception 'could not read the event-type list back (% values) from: %',
      coalesce(cardinality(v_vals), 0), v_def;
  end if;

  v_vals := array(select distinct unnest(v_vals || array['MFA_RECOVERY_CODE_USED', 'MFA_RECOVERY_RATE_LIMITED']) order by 1);

  alter table public.security_events drop constraint valid_security_event_types;
  execute format(
    'alter table public.security_events add constraint valid_security_event_types check (event_type = any (%L::text[])) not valid',
    v_vals);
  alter table public.security_events validate constraint valid_security_event_types;
end
$widen$;

-- 2. The email.
create or replace function api_private.notify_mfa_recovery_used(p_user uuid, p_code_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_ps jsonb;
  v_test boolean;
  v_link constant text := 'https://queer.guide/settings/security';
  v_when text := to_char(now() at time zone 'UTC', 'DD Mon YYYY, HH24:MI "UTC"');
  v_from text;
  v_subject text;
  v_html text;
  v_text text;
begin
  select lower(btrim(u.email)) into v_email from auth.users u where u.id = p_user;
  if v_email is null then
    return;
  end if;
  select p.privacy_settings, coalesce(p.is_test_account, false) into v_ps, v_test
    from public.profiles p where p.user_id = p_user;
  if coalesce(v_test, false) then
    return;
  end if;

  if coalesce(v_ps->>'discreet_notifications', 'false') = 'true' then
    v_from := 'Notifications <noreply@kampa.app>';
    v_subject := 'You have a new notification';
    v_html := '<p>You have a new notification. Sign in to see it.</p><p><a href="' || v_link || '">Open</a></p>';
    v_text := 'You have a new notification. Sign in to see it: ' || v_link;
  else
    v_from := 'The Queer Guide <noreply@queer.guide>';
    v_subject := 'Two-factor sign-in was turned off with a recovery code';
    v_html := '<p>A recovery code was used on ' || v_when || ' to sign in, and two-factor sign-in was turned off.</p>'
           || '<p>If this was you, set it up again in <a href="' || v_link || '">Settings &rarr; Security</a> and make new recovery codes.</p>'
           || '<p>If it was not, someone has your password and one of your codes: change your password, use Sign out everywhere else, and set up two-factor sign-in again.</p>';
    v_text := 'A recovery code was used on ' || v_when || ' to sign in, and two-factor sign-in was turned off. '
           || 'If this was you, set it up again and make new recovery codes. If it was not, change your password, '
           || 'use Sign out everywhere else, and set up two-factor sign-in again: ' || v_link;
  end if;

  perform public.email_enqueue(
    'mfa-recovery:' || p_code_id::text,
    v_email,
    jsonb_build_object('category', 'transactional', 'from', v_from, 'to', v_email,
                       'subject', v_subject, 'html', v_html, 'text', v_text, 'headers', '{}'::jsonb),
    'mfa_recovery_used',
    now() + interval '24 hours',
    p_user);
exception when others then
  -- The member gets in either way; the security event below is the record.
  return;
end;
$$;
revoke all on function api_private.notify_mfa_recovery_used(uuid, uuid) from public;

-- 3. consume: same contract as 99991796712710 ('ok' | 'wrong' | 'rate_limited'),
--    plus the event and the email.
create or replace function public.mfa_recovery_code_consume(p_user uuid, p_code text)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_fails int;
  v_id uuid;
begin
  if p_user is null then
    return 'wrong';
  end if;

  select count(*) into v_fails
    from public.mfa_recovery_attempts
   where user_id = p_user and not ok and attempted_at > now() - interval '1 hour';
  if v_fails >= 5 then
    perform public.log_enhanced_security_event('MFA_RECOVERY_RATE_LIMITED', p_user,
      jsonb_build_object('failed_last_hour', v_fails), 'high');
    return 'rate_limited';
  end if;

  update public.mfa_recovery_codes
     set used_at = now()
   where id = (select id from public.mfa_recovery_codes
                where user_id = p_user and used_at is null
                  and code_hash = api_private.mfa_recovery_hash(p_user, p_code)
                limit 1
                for update skip locked)
     and used_at is null
  returning id into v_id;

  insert into public.mfa_recovery_attempts (user_id, ok) values (p_user, v_id is not null);
  delete from public.mfa_recovery_attempts
   where user_id = p_user and attempted_at < now() - interval '1 day';

  if v_id is null then
    return 'wrong';
  end if;

  perform public.log_enhanced_security_event('MFA_RECOVERY_CODE_USED', p_user,
    jsonb_build_object('codes_left',
      (select count(*) from public.mfa_recovery_codes where user_id = p_user and used_at is null)),
    'high');
  perform api_private.notify_mfa_recovery_used(p_user, v_id);
  return 'ok';
end;
$$;
revoke all on function public.mfa_recovery_code_consume(uuid, text) from public, anon, authenticated;
grant execute on function public.mfa_recovery_code_consume(uuid, text) to service_role;

-- Postconditions.
do $verify$
declare
  v_def text;
begin
  select pg_get_constraintdef(oid) into v_def from pg_constraint
   where conrelid = 'public.security_events'::regclass and conname = 'valid_security_event_types';
  if v_def is not null and (v_def not like '%MFA_RECOVERY_CODE_USED%'
                            or v_def not like '%MFA_RECOVERY_RATE_LIMITED%'
                            or v_def not like '%PASSKEY_DATA_ACCESS%'
                            or v_def not like '%LOGIN_SUCCESS%') then
    raise exception 'P1 failed: event-type list not widened, or an existing type was lost: %', v_def;
  end if;
  if has_function_privilege('authenticated', 'public.mfa_recovery_code_consume(uuid, text)', 'EXECUTE')
     or has_function_privilege('anon', 'public.mfa_recovery_code_consume(uuid, text)', 'EXECUTE') then
    raise exception 'P2 failed: consume is callable by a client role';
  end if;
  -- Comments stripped: the body's own prose could name the call it should make.
  if position('notify_mfa_recovery_used' in
              regexp_replace(pg_get_functiondef('public.mfa_recovery_code_consume(uuid, text)'::regprocedure),
                             '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'P3 failed: consume does not send the recovery email';
  end if;
end
$verify$;
