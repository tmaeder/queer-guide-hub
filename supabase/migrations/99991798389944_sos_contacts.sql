-- SOS contacts: a member decides who their SOS reaches.
--
-- sos_trusted_contacts has existed since 20260623141131, but nothing in the app
-- could write to it, and send_sos trusted its rows without checking them: a
-- contact who was later unfriended or blocked would still have received the
-- alert and the sender's location. Removing the last contact would also have
-- silently widened the alert back to every friend.
--
-- Now:
--   * sos_settings.audience says who is alerted: 'all' accepted friends (also
--     the meaning of "no row") or only the 'chosen' ones. An empty choice means
--     nobody, never "everyone".
--   * recipients are resolved at send time and are always accepted, unblocked
--     friends, whatever the contact rows say.
--   * an alert (which carries coordinates) is readable by the sender and by the
--     people it was sent to, as long as they are still friends. Before, every
--     friend could read every alert, including ones not sent to them.
--   * a chosen contact is told once, so they are prepared.
--   * send_sos wakes a push job, so an alert reaches a phone and not only the
--     inbox. The alert links to /sos/<id>, which shows the location.
--   * coordinates live in sos_alerts only. They were also copied into every
--     recipient's notification, where ending the friendship did not remove them.
--   * coordinates are deleted 7 days after the SOS (hourly job). The alert itself
--     stays, and location_deleted_at lets the page say why there is no map.
set local lock_timeout = '5s';

create table if not exists public.sos_settings (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  audience   text not null default 'all' check (audience in ('all', 'chosen')),
  updated_at timestamptz not null default now()
);
alter table public.sos_settings enable row level security;
drop policy if exists sos_settings_select_own on public.sos_settings;
create policy sos_settings_select_own on public.sos_settings
  for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.sos_settings from anon, authenticated;
grant select on public.sos_settings to authenticated;
grant all on public.sos_settings to service_role;

-- active=false keeps notified_at, so switching a contact off and on again does
-- not message them each time.
alter table public.sos_trusted_contacts
  add column if not exists active boolean not null default true,
  add column if not exists notified_at timestamptz;
create index if not exists sos_trusted_contacts_contact_idx
  on public.sos_trusted_contacts (contact_id);
drop policy if exists stc_self on public.sos_trusted_contacts;
drop policy if exists stc_select_own on public.sos_trusted_contacts;
create policy stc_select_own on public.sos_trusted_contacts
  for select to authenticated using (user_id = (select auth.uid()));
-- Writes go through sos_contact_set, which checks the friendship.
revoke insert, update, delete on public.sos_trusted_contacts from anon, authenticated;

create table if not exists public.sos_alert_recipients (
  alert_id uuid not null references public.sos_alerts(id) on delete cascade,
  user_id  uuid not null references auth.users(id) on delete cascade,
  primary key (alert_id, user_id)
);
create index if not exists sos_alert_recipients_user_idx on public.sos_alert_recipients (user_id);
alter table public.sos_alert_recipients enable row level security;
drop policy if exists sos_alert_recipients_select_own on public.sos_alert_recipients;
create policy sos_alert_recipients_select_own on public.sos_alert_recipients
  for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.sos_alert_recipients from anon, authenticated;
grant select on public.sos_alert_recipients to authenticated;
grant all on public.sos_alert_recipients to service_role;

-- Alerts already sent keep the people who actually received them.
insert into public.sos_alert_recipients (alert_id, user_id)
select distinct a.id, n.user_id
  from public.notifications n
  join public.sos_alerts a on a.id::text = n.related_id::text
 where n.type = 'sos'
on conflict do nothing;

update public.notifications
   set metadata = metadata - 'lat' - 'lng', action_url = '/sos/' || related_id::text
 where type = 'sos' and related_id is not null
   and exists (select 1 from public.sos_alerts a where a.id = related_id);

drop policy if exists sos_alerts_select on public.sos_alerts;
create policy sos_alerts_select on public.sos_alerts
  for select to authenticated using (
    sender_id = (select auth.uid())
    or (
      exists (select 1 from public.sos_alert_recipients r
               where r.alert_id = sos_alerts.id and r.user_id = (select auth.uid()))
      and public.are_friends((select auth.uid()), sender_id)
      and not public.is_blocked((select auth.uid()), sender_id)
    )
  );

-- Extend the live type list instead of restating it, so a type added since the
-- last migration that listed them all cannot be dropped here.
do $types$
declare v_def text;
begin
  select pg_get_constraintdef(oid) into v_def from pg_constraint
   where conrelid = 'public.notifications'::regclass and conname = 'notifications_type_check';
  if v_def is not null and position('''sos_contact''' in v_def) = 0 then
    if position('''sos''::text' in v_def) = 0 then
      raise exception 'notifications_type_check has an unexpected shape: %', v_def;
    end if;
    v_def := replace(v_def, '''sos''::text', '''sos''::text, ''sos_contact''::text');
    execute 'alter table public.notifications drop constraint notifications_type_check';
    execute 'alter table public.notifications add constraint notifications_type_check ' || v_def;
  end if;
end $types$;

create or replace function api_private.sos_recipients(p_user uuid)
returns setof uuid
language sql stable security definer set search_path to ''
as $$
  with friends as (
    select case when r.user_id = p_user then r.target_user_id else r.user_id end as friend_id
      from public.user_relationships r
     where r.relationship_type = 'friend' and r.status = 'accepted'
       and p_user in (r.user_id, r.target_user_id)
  )
  select distinct f.friend_id
    from friends f
   where not public.is_blocked(p_user, f.friend_id)
     and (
       coalesce((select s.audience from public.sos_settings s where s.user_id = p_user), 'all') = 'all'
       or exists (select 1 from public.sos_trusted_contacts c
                   where c.user_id = p_user and c.contact_id = f.friend_id and c.active)
     )
$$;

-- Tell a chosen contact, once. Does nothing until the friendship is accepted.
create or replace function api_private.sos_notify_contact(p_user uuid, p_contact uuid)
returns void
language plpgsql security definer set search_path to ''
as $$
declare v_name text;
begin
  if not public.are_friends(p_user, p_contact) or public.is_blocked(p_user, p_contact) then
    return;
  end if;
  update public.sos_trusted_contacts set notified_at = now()
   where user_id = p_user and contact_id = p_contact and active and notified_at is null;
  if not found then return; end if;
  select display_name into v_name from public.profiles where user_id = p_user;
  insert into public.notifications (user_id, type, title, content, action_url, related_id, read)
  values (p_contact, 'sos_contact',
          coalesce(v_name, 'Someone') || ' chose you as an SOS contact',
          'Read what this means and how to be reachable.',
          '/sos?for=contact', p_user, false);
end $$;

create or replace function api_private.sos_contact_set(p_contact uuid, p_on boolean)
returns void
language plpgsql security definer set search_path to ''
as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'authentication required'; end if;
  if p_contact is null or p_on is null then raise exception 'invalid argument'; end if;

  if not p_on then
    update public.sos_trusted_contacts set active = false
     where user_id = v_uid and contact_id = p_contact;
    -- They have not seen the message yet: take it back, and allow a new one.
    delete from public.notifications
     where type = 'sos_contact' and user_id = p_contact and related_id = v_uid and not read;
    if found then
      update public.sos_trusted_contacts set notified_at = null
       where user_id = v_uid and contact_id = p_contact;
    end if;
    return;
  end if;

  -- A friend, or someone I sent a request to. The status of my own request is
  -- not checked: an error here would reveal that it was declined.
  if public.is_blocked(v_uid, p_contact)
     or not (public.are_friends(v_uid, p_contact)
             or exists (select 1 from public.user_relationships r
                         where r.user_id = v_uid and r.target_user_id = p_contact
                           and r.relationship_type = 'friend')) then
    raise exception 'sos_not_a_friend';
  end if;

  insert into public.sos_trusted_contacts (user_id, contact_id) values (v_uid, p_contact)
  on conflict (user_id, contact_id) do update set active = true;

  -- Choosing a friend narrows the SOS to the chosen people. Marking an open
  -- request does not: until it is accepted, that could leave nobody.
  if public.are_friends(v_uid, p_contact) then
    insert into public.sos_settings (user_id, audience) values (v_uid, 'chosen')
    on conflict (user_id) do update set audience = 'chosen', updated_at = now();
    perform api_private.sos_notify_contact(v_uid, p_contact);
  end if;
end $$;

create or replace function api_private.sos_audience_set(p_audience text)
returns void
language plpgsql security definer set search_path to ''
as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'authentication required'; end if;
  if p_audience is null or p_audience not in ('all', 'chosen') then
    raise exception 'invalid audience';
  end if;
  insert into public.sos_settings (user_id, audience) values (v_uid, p_audience)
  on conflict (user_id) do update set audience = excluded.audience, updated_at = now();
end $$;

create or replace function public.sos_contact_set(p_contact uuid, p_on boolean)
returns void language sql security invoker set search_path to ''
as $$ select api_private.sos_contact_set(p_contact, p_on) $$;
create or replace function public.sos_audience_set(p_audience text)
returns void language sql security invoker set search_path to ''
as $$ select api_private.sos_audience_set(p_audience) $$;

revoke all on function
  api_private.sos_recipients(uuid), api_private.sos_notify_contact(uuid, uuid),
  api_private.sos_contact_set(uuid, boolean), api_private.sos_audience_set(text),
  public.sos_contact_set(uuid, boolean), public.sos_audience_set(text)
  from public, anon, authenticated;
grant execute on function
  api_private.sos_contact_set(uuid, boolean), api_private.sos_audience_set(text),
  public.sos_contact_set(uuid, boolean), public.sos_audience_set(text)
  to authenticated, service_role;

-- One runtime job per alert. push-dispatcher reads the recipients itself, so no
-- personal data sits in the job. Retried, unlike other pushes: a repeated SOS
-- push replaces the first one on the device (same tag), a lost one is worse.
create or replace function public.job_enqueue_sos_push(p_alert uuid)
returns bigint
language plpgsql security definer set search_path to ''
as $$
declare v_id bigint;
begin
  insert into public.runtime_jobs (kind, dedupe_key, payload, max_attempts, lease_seconds, priority)
  values ('invoke_function', 'sos_push:' || p_alert::text,
          jsonb_build_object('function', 'push-dispatcher',
                             'body', jsonb_build_object('kind', 'sos', 'alert_id', p_alert),
                             'timeout_ms', 30000),
          3, 150, 1)
  on conflict (dedupe_key) where status in ('queued', 'running') and dedupe_key is not null
  do nothing
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.job_enqueue_sos_push(uuid) from public, anon, authenticated;
grant execute on function public.job_enqueue_sos_push(uuid) to service_role;

-- Same signature and privileges as before (CREATE OR REPLACE keeps the grants);
-- recipients come from sos_recipients and are recorded.
create or replace function api_private.send_sos(
  p_lat double precision default null,
  p_lng double precision default null,
  p_accuracy double precision default null,
  p_message text default null
) returns table(alert_id uuid, recipients int)
language plpgsql security definer set search_path to 'public', 'pg_temp'
as $$
declare
  v_uid uuid := auth.uid();
  v_name text;
  v_alert uuid;
  v_recipients uuid[];
begin
  if v_uid is null then raise exception 'authentication required'; end if;

  -- Server-enforced cooldown (5 min), not bypassable from the client.
  if exists (select 1 from public.sos_alerts
             where sender_id = v_uid and created_at > now() - interval '5 minutes') then
    raise exception 'sos_cooldown';
  end if;

  select array_agg(r) into v_recipients from api_private.sos_recipients(v_uid) r;
  if v_recipients is null then raise exception 'sos_no_recipients'; end if;

  select display_name into v_name from public.profiles where user_id = v_uid;

  insert into public.sos_alerts (sender_id, lat, lng, accuracy, message)
  values (v_uid, p_lat, p_lng, p_accuracy, p_message)
  returning id into v_alert;

  insert into public.sos_alert_recipients (alert_id, user_id)
  select v_alert, r from unnest(v_recipients) r;

  insert into public.notifications (user_id, type, title, content, action_url, related_id, read, metadata)
  select r, 'sos',
         coalesce(v_name, 'Someone') || ' needs help',
         case when p_lat is not null then 'Sent an SOS with their location.' else 'Sent an SOS.' end,
         '/sos/' || v_alert::text, v_alert, false,
         jsonb_build_object('sos', true, 'sender_id', v_uid, 'alert_id', v_alert)
  from unnest(v_recipients) r;

  -- The inbox alert must stand even if the push cannot be queued.
  begin
    perform public.job_enqueue_sos_push(v_alert);
  exception when others then
    raise warning 'sos push not queued for %: %', v_alert, sqlerrm;
  end;

  return query select v_alert, array_length(v_recipients, 1);
end $$;

-- The friendship decides whether a contact row still means anything.
create or replace function public.on_relationship_sos_contacts()
returns trigger
language plpgsql security definer set search_path to ''
as $$
declare v_a uuid; v_b uuid;
begin
  if tg_op = 'UPDATE' then
    -- Accepted: a contact marked while the request was open is told now.
    if new.relationship_type = 'friend' and new.status = 'accepted'
       and old.status is distinct from 'accepted' then
      perform api_private.sos_notify_contact(new.user_id, new.target_user_id);
    end if;
    return null;
  end if;

  if tg_op = 'INSERT' then v_a := new.user_id; v_b := new.target_user_id;
  else v_a := old.user_id; v_b := old.target_user_id; end if;

  if (tg_op = 'INSERT' and new.relationship_type = 'block')
     or (tg_op = 'DELETE' and old.relationship_type = 'friend'
         and not public.are_friends(v_a, v_b)) then
    delete from public.sos_trusted_contacts
     where (user_id = v_a and contact_id = v_b) or (user_id = v_b and contact_id = v_a);
    delete from public.notifications
     where type = 'sos_contact'
       and ((user_id = v_a and related_id = v_b) or (user_id = v_b and related_id = v_a));
  end if;
  return null;
end $$;
revoke all on function public.on_relationship_sos_contacts() from public, anon, authenticated;

drop trigger if exists user_relationships_sos_contacts on public.user_relationships;
create trigger user_relationships_sos_contacts
  after insert or update or delete on public.user_relationships
  for each row execute function public.on_relationship_sos_contacts();

alter table public.sos_alerts add column if not exists location_deleted_at timestamptz;

create or replace function api_private.run_sos_location_purge()
returns jsonb
language plpgsql security definer set search_path to ''
as $$
declare v_purged integer;
begin
  update public.sos_alerts
     set lat = null, lng = null, accuracy = null, location_deleted_at = now()
   where created_at < now() - interval '7 days'
     and (lat is not null or lng is not null or accuracy is not null);
  get diagnostics v_purged = row_count;
  return jsonb_build_object('purged', v_purged);
end $$;
revoke all on function api_private.run_sos_location_purge() from public, anon, authenticated;

insert into public.admin_automations (slug, name, description, managed_by, enabled, trigger, schedule, action, lifecycle_state)
values ('sos_location_purge', 'SOS location retention',
  'Deletes the coordinates of an SOS 7 days after it was sent. The /sos guide promises this to members.',
  'system', true, '{"type":"schedule"}', '41 * * * *',
  '{"type":"cron","jobname":"sos_location_purge","fn":"api_private.run_sos_location_purge","command":"select api_private.run_sos_location_purge();"}',
  'active')
on conflict (slug) do nothing;
select cron.schedule(slug, schedule, public.admin_automation_effective_command(slug, action->>'command'))
  from public.admin_automations where slug = 'sos_location_purge';

do $verify$
begin
  if has_table_privilege('authenticated', 'public.sos_trusted_contacts', 'INSERT')
     or has_table_privilege('authenticated', 'public.sos_settings', 'UPDATE')
     or has_table_privilege('anon', 'public.sos_alert_recipients', 'SELECT') then
    raise exception 'SOS tables are writable or readable by a browser role';
  end if;
  if not has_function_privilege('authenticated', 'public.sos_contact_set(uuid, boolean)', 'EXECUTE')
     or not has_function_privilege('authenticated',
       'api_private.send_sos(double precision, double precision, double precision, text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'api_private.sos_recipients(uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'api_private.run_sos_location_purge()', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.job_enqueue_sos_push(uuid)', 'EXECUTE')
     or has_function_privilege('anon', 'public.sos_contact_set(uuid, boolean)', 'EXECUTE') then
    raise exception 'SOS function privileges are wrong';
  end if;
end $verify$;
