-- Account security: two-factor enforcement, "where you're signed in", new sign-in email.
-- Plan: docs/plans/2026-12-08-member-privacy-security-design.md (slice 2).
--
-- 1. Two-factor enforcement. A member who has a verified TOTP factor must use an
--    AAL2 session (code entered) for everything. The app prompts for the code;
--    this file makes the server refuse an AAL1 session for that member, so a
--    stolen password cannot reach their data by calling the API directly:
--    * public.mfa_pre_request() runs before EVERY PostgREST request (tables,
--      views, RPCs, GraphQL) and raises 42501 "mfa_required" for an enrolled
--      member on an AAL1 session. Anyone without a verified factor is untouched.
--    * Realtime and Storage bypass PostgREST, so the private tables that stream
--      over realtime, and the private storage buckets, get a RESTRICTIVE policy
--      with the same test.
--    Recovery: there are no backup codes. A member who loses the authenticator
--    signs in with a password or passkey (AAL1) and support removes the factor.
-- 2. my_sessions() / revoke_my_session(): the member's own sign-ins with a
--    coarse device label and the day of last activity. Never IP addresses.
-- 3. New sign-in email: when a session starts from a device label the member
--    has not used in 90 days. Respects discreet notifications and the
--    privacy_settings.login_alerts switch (on unless set to false). A failure
--    here can never block a sign-in.

-- ---------------------------------------------------------------------------
-- 1. Two-factor enforcement
-- ---------------------------------------------------------------------------
create or replace function api_private.mfa_ok()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is null
      or coalesce(auth.jwt()->>'aal', 'aal1') = 'aal2'
      or not exists (select 1 from auth.mfa_factors f
                      where f.user_id = auth.uid() and f.status = 'verified');
$$;
grant execute on function api_private.mfa_ok() to anon, authenticated, service_role;

create or replace function public.mfa_pre_request()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if coalesce(auth.jwt()->>'role', '') <> 'authenticated' then
    return;
  end if;
  if api_private.mfa_ok() then
    return;
  end if;
  raise exception 'Two-factor verification required' using errcode = '42501', hint = 'mfa_required';
exception
  when insufficient_privilege then raise;
  -- Any other error is a bug in this check; it must not take the whole API down.
  when others then return;
end;
$$;
revoke all on function public.mfa_pre_request() from public;
grant execute on function public.mfa_pre_request() to anon, authenticated, service_role;

alter role authenticator set pgrst.db_pre_request = 'public.mfa_pre_request';
notify pgrst, 'reload config';

do $policies$
declare
  t text;
begin
  foreach t in array array['messages','conversations','conversation_participants','message_reactions',
                           'intimate_likes','intimate_thread_consent','kink_grants','mailbox_emails',
                           'trip_messages','trip_inbox_messages','trip_inbox_items']
  loop
    execute format('drop policy if exists mfa_required on public.%I', t);
    execute format('create policy mfa_required on public.%I as restrictive for select to authenticated using ((select api_private.mfa_ok()))', t);
  end loop;
end
$policies$;

drop policy if exists mfa_required_private_buckets on storage.objects;
create policy mfa_required_private_buckets on storage.objects
  as restrictive for all to authenticated
  using (bucket_id not in ('csv-imports','dam-private','mailbox-attachments','personality-attachments',
                           'trip-documents','trip-photos','user-photos')
         or (select api_private.mfa_ok()))
  with check (bucket_id not in ('csv-imports','dam-private','mailbox-attachments','personality-attachments',
                                'trip-documents','trip-photos','user-photos')
              or (select api_private.mfa_ok()));

-- ---------------------------------------------------------------------------
-- 2. Where you're signed in
-- ---------------------------------------------------------------------------
create or replace function api_private.device_label(p_ua text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
           when p_ua is null or p_ua = '' then 'Unknown browser'
           when p_ua ~* '(okhttp|CFNetwork|Expo|QueerGuide)' then 'Queer Guide app'
           when p_ua ~* 'Edg/' then 'Edge'
           when p_ua ~* '(OPR/|Opera)' then 'Opera'
           when p_ua ~* 'Firefox/' then 'Firefox'
           when p_ua ~* '(Chrome/|CriOS/)' then 'Chrome'
           when p_ua ~* 'Safari/' then 'Safari'
           else 'Browser'
         end
      || ' on '
      || case
           when p_ua ~* '(iPhone|iPad|iOS)' then 'iOS'
           when p_ua ~* 'Android' then 'Android'
           when p_ua ~* '(Mac OS X|Macintosh)' then 'Mac'
           when p_ua ~* 'Windows' then 'Windows'
           when p_ua ~* 'Linux' then 'Linux'
           else 'unknown device'
         end;
$$;

create or replace function public.my_sessions()
returns table(id uuid, device text, signed_in_at timestamptz, last_active date, is_current boolean)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id,
         api_private.device_label(s.user_agent),
         s.created_at,
         coalesce(s.refreshed_at at time zone 'UTC', s.updated_at, s.created_at)::date,
         s.id::text = coalesce(auth.jwt()->>'session_id', '')
    from auth.sessions s
   where s.user_id = auth.uid()
   order by coalesce(s.refreshed_at at time zone 'UTC', s.updated_at, s.created_at) desc
   limit 50;
$$;
revoke all on function public.my_sessions() from public, anon;
grant execute on function public.my_sessions() to authenticated;

-- Signs out one of the caller's OTHER sessions (the current one uses signOut()).
-- Its refresh token stops working at once; an access token already issued to
-- it stays valid until it expires (up to an hour).
create or replace function public.revoke_my_session(p_session uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  delete from auth.sessions
   where id = p_session
     and user_id = auth.uid()
     and id::text <> coalesce(auth.jwt()->>'session_id', '');
  return found;
end;
$$;
revoke all on function public.revoke_my_session(uuid) from public, anon;
grant execute on function public.revoke_my_session(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. New sign-in email
-- ---------------------------------------------------------------------------
create or replace function api_private.notify_new_sign_in()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
  v_user_created timestamptz;
  v_ps jsonb;
  v_test boolean;
  v_label text;
  v_when text;
  v_link constant text := 'https://queer.guide/settings/security';
  v_from text;
  v_subject text;
  v_html text;
  v_text text;
begin
  select lower(btrim(u.email)), u.created_at into v_email, v_user_created
    from auth.users u where u.id = NEW.user_id;
  -- No address, or the sign-in that comes with creating the account.
  if v_email is null or v_user_created > now() - interval '10 minutes' then
    return NEW;
  end if;

  select p.privacy_settings, coalesce(p.is_test_account, false) into v_ps, v_test
    from public.profiles p where p.user_id = NEW.user_id;
  if coalesce(v_test, false) or coalesce(v_ps->>'login_alerts', 'true') = 'false' then
    return NEW;
  end if;

  v_label := api_private.device_label(NEW.user_agent);
  if exists (select 1 from auth.sessions s
              where s.user_id = NEW.user_id and s.id <> NEW.id
                and s.created_at > now() - interval '90 days'
                and api_private.device_label(s.user_agent) = v_label) then
    return NEW;
  end if;

  v_when := to_char(coalesce(NEW.created_at, now()) at time zone 'UTC', 'DD Mon YYYY, HH24:MI "UTC"');

  if coalesce(v_ps->>'discreet_notifications', 'false') = 'true' then
    -- Same neutral form as _shared/discreet.ts; the domain matches the
    -- DISCREET_SENDER_DOMAIN secret and the email worker's allowed list.
    v_from := 'Notifications <noreply@kampa.app>';
    v_subject := 'You have a new notification';
    v_html := '<p>You have a new notification. Sign in to see it.</p><p><a href="' || v_link || '">Open</a></p>';
    v_text := 'You have a new notification. Sign in to see it: ' || v_link;
  else
    v_from := 'The Queer Guide <noreply@queer.guide>';
    v_subject := 'New sign-in to your account';
    v_html := '<p>Your account was just signed in to from <strong>' || v_label || '</strong> on ' || v_when || '.</p>'
           || '<p>If this was you, there is nothing to do.</p>'
           || '<p>If it was not, open <a href="' || v_link || '">Settings &rarr; Security</a>, sign that session out and change your password.</p>';
    v_text := 'Your account was just signed in to from ' || v_label || ' on ' || v_when || '. '
           || 'If this was you, there is nothing to do. If it was not, sign that session out and change your password: ' || v_link;
  end if;

  perform public.email_enqueue(
    'login-alert:' || NEW.id::text,
    v_email,
    jsonb_build_object('category', 'transactional', 'from', v_from, 'to', v_email,
                       'subject', v_subject, 'html', v_html, 'text', v_text, 'headers', '{}'::jsonb),
    'login_alert',
    now() + interval '24 hours',
    NEW.user_id);
  return NEW;
exception when others then
  -- A sign-in must never fail because the alert could not be queued.
  return NEW;
end;
$$;

drop trigger if exists trg_notify_new_sign_in on auth.sessions;
create trigger trg_notify_new_sign_in
  after insert on auth.sessions
  for each row execute function api_private.notify_new_sign_in();

-- ---------------------------------------------------------------------------
-- Postconditions
-- ---------------------------------------------------------------------------
do $verify$
declare
  v_role text := current_user;
  v_user uuid;
  v_session uuid := gen_random_uuid();
  v_n int;
begin
  if not exists (select 1 from pg_db_role_setting s join pg_roles r on r.oid = s.setrole
                  where r.rolname = 'authenticator'
                    and 'pgrst.db_pre_request=public.mfa_pre_request' = any(s.setconfig)) then
    raise exception 'P1 failed: pre-request hook not configured';
  end if;
  select count(*) into v_n from pg_policies
   where policyname = 'mfa_required' and permissive = 'RESTRICTIVE' and schemaname = 'public';
  if v_n <> 11 then
    raise exception 'P2 failed: expected 11 restrictive mfa_required policies, found %', v_n;
  end if;
  if has_function_privilege('anon', 'public.my_sessions()', 'EXECUTE')
     or has_function_privilege('anon', 'public.revoke_my_session(uuid)', 'EXECUTE') then
    raise exception 'P3 failed: session functions callable by anon';
  end if;
  if api_private.device_label('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1')
     <> 'Safari on iOS' then
    raise exception 'P4 failed: device label';
  end if;

  -- A member with no factor passes; the hook does nothing for them.
  select u.id into v_user from auth.users u
    join public.profiles p on p.user_id = u.id
   where not coalesce(p.is_test_account, false)
     and u.created_at < now() - interval '1 day'
     and not exists (select 1 from auth.mfa_factors f where f.user_id = u.id)
   limit 1;
  if v_user is null then return; end if;

  begin
    perform set_config('request.jwt.claims',
      json_build_object('sub', v_user, 'role', 'authenticated', 'aal', 'aal1')::text, true);
    if not api_private.mfa_ok() then
      raise exception 'P5 failed: a member without a factor was refused';
    end if;
    set local role authenticated;
    perform public.mfa_pre_request();
    execute format('set local role %I', v_role);

    -- With a verified factor and an AAL1 session, the hook refuses.
    insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at, secret)
    values (gen_random_uuid(), v_user, 'probe', 'totp', 'verified', now(), now(), 'probe');
    if api_private.mfa_ok() then
      raise exception 'P6 failed: an enrolled member on AAL1 passed';
    end if;
    begin
      set local role authenticated;
      perform public.mfa_pre_request();
      execute format('set local role %I', v_role);
      raise exception 'P7 failed: pre-request let an enrolled AAL1 session through';
    exception when insufficient_privilege then
      execute format('set local role %I', v_role);
    end;
    perform set_config('request.jwt.claims',
      json_build_object('sub', v_user, 'role', 'authenticated', 'aal', 'aal2')::text, true);
    if not api_private.mfa_ok() then
      raise exception 'P8 failed: an AAL2 session was refused';
    end if;

    -- A sign-in from a new device queues the alert.
    insert into auth.sessions (id, user_id, created_at, updated_at, user_agent, aal)
    values (v_session, v_user, now(), now(), 'ProbeAgent/1.0 (Nintendo Switch)', 'aal1');
    if not exists (select 1 from public.email_outbox where idempotency_key = 'login-alert:' || v_session::text)
       and not exists (select 1 from public.email_disabled_accounts where user_id = v_user) then
      raise exception 'P9 failed: no sign-in email queued for a new device';
    end if;

    raise exception using errcode = 'QGOK0', message = 'probe done';
  exception when sqlstate 'QGOK0' then null;
  end;
  perform set_config('request.jwt.claims', '{}', true);
end
$verify$;
