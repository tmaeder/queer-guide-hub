-- All clear for an SOS: the sender says they are okay, and someone who was
-- alerted confirms that the two have spoken. Only that confirmation ends it.
--
--   * sos_report_ok: the sender says they are okay. The SOS stays open and the
--     location stays visible: someone may have forced them to say so.
--   * sos_take_contact: an alerted friend says they are getting in touch, so the
--     others know. Someone else can take over.
--   * sos_confirm_talk: an alerted friend has spoken with the sender. "All good"
--     ends the SOS and deletes the location; "still needs help" keeps it open and
--     alerts the others again.
--   * sos_status: what the SOS page shows. Alerted people see the name of the
--     person who takes care of it, never the list of everyone who was alerted.
--   * after about 15 minutes without a conversation everyone is reminded once.
--
-- Each person keeps one inbox entry per SOS; it always shows the latest state.
-- The sender never gets a push: their phone may be in someone else's hands.
set local lock_timeout = '5s';

alter table public.sos_alerts
  add column if not exists ok_at timestamptz,
  add column if not exists contact_id uuid references auth.users(id) on delete set null,
  add column if not exists contact_at timestamptz,
  add column if not exists spoke_by uuid references auth.users(id) on delete set null,
  add column if not exists spoke_at timestamptz,
  add column if not exists spoke_ok boolean,
  add column if not exists reminded_at timestamptz;
create index if not exists sos_alerts_open_idx on public.sos_alerts (created_at) where resolved_at is null;

-- The sender could write every column directly, including ending the SOS alone.
drop policy if exists sos_alerts_resolve on public.sos_alerts;
revoke insert, update, delete on public.sos_alerts from anon, authenticated;

-- People this SOS was sent to who may still see it.
create or replace function api_private.sos_alert_people(p_alert uuid)
returns setof uuid
language sql stable security definer set search_path to ''
as $$
  select r.user_id
    from public.sos_alert_recipients r
    join public.sos_alerts a on a.id = r.alert_id
   where a.id = p_alert
     and public.are_friends(r.user_id, a.sender_id)
     and not public.is_blocked(r.user_id, a.sender_id)
$$;

-- A name as the viewer may see it; null when one of them blocked the other.
create or replace function api_private.sos_name(p_viewer uuid, p_person uuid)
returns text
language sql stable security definer set search_path to ''
as $$
  select nullif(btrim(p.display_name), '') from public.profiles p
   where p.user_id = p_person
     and (p_viewer = p_person or not public.is_blocked(p_viewer, p_person))
$$;

-- Puts the latest state into the inbox entry for this SOS and marks it unread.
create or replace function api_private.sos_notice(p_user uuid, p_alert uuid, p_sender uuid, p_title text, p_content text)
returns void
language plpgsql security definer set search_path to ''
as $$
begin
  update public.notifications
     set title = p_title, content = p_content, read = false, created_at = now()
   where user_id = p_user and type = 'sos' and related_id = p_alert;
  if not found then
    insert into public.notifications (user_id, type, title, content, action_url, related_id, read, metadata)
    values (p_user, 'sos', p_title, p_content, '/sos/' || p_alert::text, p_alert, false,
            jsonb_build_object('sos', true, 'sender_id', p_sender, 'alert_id', p_alert));
  end if;
end $$;

create or replace function api_private.sos_push_event(p_alert uuid, p_event text)
returns void
language plpgsql security definer set search_path to ''
as $$
begin
  insert into public.runtime_jobs (kind, dedupe_key, payload, max_attempts, lease_seconds, priority)
  values ('invoke_function', 'sos_push:' || p_alert::text || ':' || p_event,
          jsonb_build_object('function', 'push-dispatcher',
                             'body', jsonb_build_object('kind', 'sos', 'alert_id', p_alert, 'event', p_event),
                             'timeout_ms', 30000),
          3, 150, 1)
  on conflict (dedupe_key) where status in ('queued', 'running') and dedupe_key is not null
  do nothing;
exception when others then
  -- The inbox entry must stand even if the push cannot be queued.
  raise warning 'sos push % not queued for %: %', p_event, p_alert, sqlerrm;
end $$;

-- Who gets the push for an event. Empty once the event is outdated, so a late
-- retry cannot call for help after the all clear.
create or replace function public.sos_push_audience(p_alert uuid, p_event text)
returns setof uuid
language sql stable security definer set search_path to ''
as $$
  select p.id
    from public.sos_alerts a
    cross join lateral api_private.sos_alert_people(a.id) as p(id)
   where a.id = p_alert
     and case p_event
           when 'ok' then a.resolved_at is null and a.ok_at > now() - interval '1 hour'
           when 'help' then a.resolved_at is null and a.spoke_ok is false
                            and a.spoke_at > now() - interval '1 hour' and p.id is distinct from a.spoke_by
           when 'reminder' then a.resolved_at is null and a.spoke_at is null
                                and a.reminded_at > now() - interval '1 hour'
           when 'resolved' then a.resolved_at > now() - interval '1 hour' and p.id is distinct from a.spoke_by
           else false
         end
$$;

-- The alert, locked, if it is still open and the caller has this role in it.
create or replace function api_private.sos_open_alert(p_alert uuid, p_as_sender boolean)
returns public.sos_alerts
language plpgsql security definer set search_path to ''
as $$
declare v_uid uuid := auth.uid(); v public.sos_alerts;
begin
  if v_uid is null then raise exception 'authentication required'; end if;
  select * into v from public.sos_alerts where id = p_alert for update;
  if v.id is null
     or (p_as_sender and v.sender_id <> v_uid)
     or (not p_as_sender and not exists (
           select 1 from api_private.sos_alert_people(p_alert) as p(id) where p.id = v_uid)) then
    raise exception 'sos_not_available';
  end if;
  if v.resolved_at is not null or v.created_at < now() - interval '7 days' then
    raise exception 'sos_closed';
  end if;
  return v;
end $$;

create or replace function api_private.sos_report_ok(p_alert uuid)
returns void
language plpgsql security definer set search_path to ''
as $$
declare v public.sos_alerts := api_private.sos_open_alert(p_alert, true);
begin
  if v.ok_at is not null then return; end if;
  update public.sos_alerts set ok_at = now() where id = p_alert;
  perform api_private.sos_notice(p.id, p_alert, v.sender_id,
            coalesce(api_private.sos_name(p.id, v.sender_id), 'Someone') || ' says they are okay',
            'Please speak with each other. The SOS stays open until then.')
     from api_private.sos_alert_people(p_alert) as p(id);
  perform api_private.sos_push_event(p_alert, 'ok');
end $$;

create or replace function api_private.sos_take_contact(p_alert uuid)
returns void
language plpgsql security definer set search_path to ''
as $$
declare v_uid uuid := auth.uid(); v public.sos_alerts := api_private.sos_open_alert(p_alert, false);
begin
  if v.contact_id = v_uid then return; end if;
  update public.sos_alerts set contact_id = v_uid, contact_at = now() where id = p_alert;
  perform api_private.sos_notice(v.sender_id, p_alert, v.sender_id,
            coalesce(api_private.sos_name(v.sender_id, v_uid), 'Someone') || ' is getting in touch with you',
            'Please answer.');
end $$;

create or replace function api_private.sos_confirm_talk(p_alert uuid, p_ok boolean)
returns void
language plpgsql security definer set search_path to ''
as $$
declare v_uid uuid := auth.uid(); v public.sos_alerts;
begin
  if p_ok is null then raise exception 'invalid argument'; end if;
  v := api_private.sos_open_alert(p_alert, false);

  if p_ok then
    update public.sos_alerts
       set spoke_by = v_uid, spoke_at = now(), spoke_ok = true, resolved_at = now(),
           location_deleted_at = case when lat is not null or lng is not null then now() else location_deleted_at end,
           lat = null, lng = null, accuracy = null
     where id = p_alert;
    perform api_private.sos_notice(p.id, p_alert, v.sender_id,
              'All clear for ' || coalesce(api_private.sos_name(p.id, v.sender_id), 'someone'),
              coalesce(api_private.sos_name(p.id, v_uid), 'Someone') || ' spoke with them.')
       from api_private.sos_alert_people(p_alert) as p(id) where p.id <> v_uid;
    -- Nothing left to do for the person who confirmed it.
    update public.notifications set read = true
     where user_id = v_uid and type = 'sos' and related_id = p_alert;
    perform api_private.sos_notice(v.sender_id, p_alert, v.sender_id, 'Your SOS has ended',
              coalesce(api_private.sos_name(v.sender_id, v_uid), 'Someone') || ' confirmed that you spoke.');
    perform api_private.sos_push_event(p_alert, 'resolved');
    return;
  end if;

  -- "I am okay" no longer holds; the sender can say it again later.
  update public.sos_alerts
     set spoke_by = v_uid, spoke_at = now(), spoke_ok = false, ok_at = null,
         contact_id = v_uid, contact_at = case when contact_id = v_uid then contact_at else now() end
   where id = p_alert;
  -- Repeating it does not alert everyone again within 5 minutes.
  if v.spoke_ok is false and v.ok_at is null and v.spoke_at > now() - interval '5 minutes' then return; end if;
  perform api_private.sos_notice(p.id, p_alert, v.sender_id,
            coalesce(api_private.sos_name(p.id, v.sender_id), 'Someone') || ' still needs help',
            coalesce(api_private.sos_name(p.id, v_uid), 'Someone') || ' spoke with them.')
     from api_private.sos_alert_people(p_alert) as p(id) where p.id <> v_uid;
  perform api_private.sos_notice(v.sender_id, p_alert, v.sender_id, 'Your SOS stays open',
            coalesce(api_private.sos_name(v.sender_id, v_uid), 'Someone') || ' asked the others for help again.');
  perform api_private.sos_push_event(p_alert, 'help');
end $$;

-- Null when the SOS does not exist or is not for this member, without saying which.
create or replace function api_private.sos_status(p_alert uuid)
returns jsonb
language plpgsql stable security definer set search_path to ''
as $$
declare v_uid uuid := auth.uid(); v public.sos_alerts; v_mine boolean;
begin
  if v_uid is null then return null; end if;
  select * into v from public.sos_alerts where id = p_alert;
  v_mine := v.sender_id = v_uid;
  if v.id is null or not (v_mine or exists (
       select 1 from api_private.sos_alert_people(p_alert) as p(id) where p.id = v_uid)) then
    return null;
  end if;
  return jsonb_build_object(
    'can_act', v.resolved_at is null and v.created_at > now() - interval '7 days',
    'ok_at', v.ok_at,
    'contact_at', v.contact_at,
    'contact_me', coalesce(v.contact_id = v_uid, false),
    'contact_name', api_private.sos_name(v_uid, v.contact_id),
    'spoke_at', v.spoke_at,
    'spoke_ok', v.spoke_ok,
    'spoke_me', coalesce(v.spoke_by = v_uid, false),
    'spoke_name', api_private.sos_name(v_uid, v.spoke_by),
    'resolved_at', v.resolved_at,
    -- Only the sender sees who was alerted: the others may not know each other.
    'people', case when v_mine then
      (select coalesce(jsonb_agg(api_private.sos_name(v_uid, r.user_id) order by api_private.sos_name(v_uid, r.user_id)), '[]'::jsonb)
         from public.sos_alert_recipients r where r.alert_id = p_alert) end);
end $$;

create or replace function api_private.run_sos_reminders()
returns jsonb
language plpgsql security definer set search_path to ''
as $$
declare v record; v_n integer := 0;
begin
  for v in
    select id, sender_id from public.sos_alerts
     where resolved_at is null and spoke_at is null and reminded_at is null
       and created_at between now() - interval '60 minutes' and now() - interval '15 minutes'
     for update skip locked
  loop
    update public.sos_alerts set reminded_at = now() where id = v.id;
    perform api_private.sos_notice(p.id, v.id, v.sender_id,
              'Nobody has spoken with ' || coalesce(api_private.sos_name(p.id, v.sender_id), 'someone') || ' yet',
              'The SOS is still open. Please get in touch.')
       from api_private.sos_alert_people(v.id) as p(id);
    perform api_private.sos_push_event(v.id, 'reminder');
    v_n := v_n + 1;
  end loop;
  return jsonb_build_object('reminded', v_n);
end $$;

create or replace function public.sos_status(p_alert uuid)
returns jsonb language sql stable security invoker set search_path to ''
as $$ select api_private.sos_status(p_alert) $$;
create or replace function public.sos_report_ok(p_alert uuid)
returns void language sql security invoker set search_path to ''
as $$ select api_private.sos_report_ok(p_alert) $$;
create or replace function public.sos_take_contact(p_alert uuid)
returns void language sql security invoker set search_path to ''
as $$ select api_private.sos_take_contact(p_alert) $$;
create or replace function public.sos_confirm_talk(p_alert uuid, p_ok boolean)
returns void language sql security invoker set search_path to ''
as $$ select api_private.sos_confirm_talk(p_alert, p_ok) $$;

revoke all on function
  api_private.sos_alert_people(uuid), api_private.sos_name(uuid, uuid),
  api_private.sos_notice(uuid, uuid, uuid, text, text), api_private.sos_push_event(uuid, text),
  api_private.sos_open_alert(uuid, boolean), api_private.run_sos_reminders(),
  public.sos_push_audience(uuid, text),
  api_private.sos_status(uuid), public.sos_status(uuid),
  api_private.sos_report_ok(uuid), public.sos_report_ok(uuid),
  api_private.sos_take_contact(uuid), public.sos_take_contact(uuid),
  api_private.sos_confirm_talk(uuid, boolean), public.sos_confirm_talk(uuid, boolean)
  from public, anon, authenticated;
grant execute on function public.sos_push_audience(uuid, text) to service_role;
grant execute on function
  api_private.sos_status(uuid), public.sos_status(uuid),
  api_private.sos_report_ok(uuid), public.sos_report_ok(uuid),
  api_private.sos_take_contact(uuid), public.sos_take_contact(uuid),
  api_private.sos_confirm_talk(uuid, boolean), public.sos_confirm_talk(uuid, boolean)
  to authenticated, service_role;

insert into public.admin_automations (slug, name, description, managed_by, enabled, trigger, schedule, action, lifecycle_state)
values ('sos_reminders', 'SOS reminder',
  'Reminds everyone an SOS was sent to, once, when nobody has spoken with the sender after 15 minutes. The /sos guide promises this to members.',
  'system', true, '{"type":"schedule"}', '*/5 * * * *',
  '{"type":"cron","jobname":"sos_reminders","fn":"api_private.run_sos_reminders","command":"select api_private.run_sos_reminders();"}',
  'active')
on conflict (slug) do nothing;
select cron.schedule(slug, schedule, public.admin_automation_effective_command(slug, action->>'command'))
  from public.admin_automations where slug = 'sos_reminders';

-- The member's own data export lists the new fields of the SOS they sent.
-- functiondef-assert-ok: this rewrites the definition and runs it, so comments must
-- stay in. The anchor is a full line of code that has to occur exactly once.
do $export$
declare
  v_fn regprocedure := to_regprocedure('api_private.export_my_data(uuid)');
  v_def text;
  v_old text := $o$'location_deleted_at',x.location_deleted_at,'recipients',$o$;
  v_new text := $n$'location_deleted_at',x.location_deleted_at,'ok_at',x.ok_at,
                       'contact_id',x.contact_id,'contact_at',x.contact_at,
                       'spoke_by',x.spoke_by,'spoke_at',x.spoke_at,'spoke_ok',x.spoke_ok,
                       'reminded_at',x.reminded_at,'recipients',$n$;
begin
  v_def := pg_get_functiondef(v_fn);
  if position(v_new in v_def) > 0 then return; end if;
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'export_my_data: SOS projection not found exactly once';
  end if;
  execute replace(v_def, v_old, v_new);
end $export$;

do $verify$
begin
  if has_table_privilege('authenticated', 'public.sos_alerts', 'UPDATE')
     or has_function_privilege('anon', 'public.sos_status(uuid)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.sos_push_audience(uuid, text)', 'EXECUTE')
     or has_function_privilege('authenticated', 'api_private.sos_open_alert(uuid, boolean)', 'EXECUTE')
     or has_function_privilege('authenticated', 'api_private.run_sos_reminders()', 'EXECUTE')
     or not has_function_privilege('authenticated', 'public.sos_confirm_talk(uuid, boolean)', 'EXECUTE') then
    raise exception 'SOS privileges are wrong';
  end if;
end $verify$;
