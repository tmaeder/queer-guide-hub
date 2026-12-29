-- One switch per friend decides who an SOS reaches.
--
-- Until now, leaving out one person meant switching the audience to 'chosen' and
-- picking everyone else. Now a contact row with active=false leaves out exactly
-- that person while the audience stays 'all'; 'chosen' keeps its meaning, so
-- nobody's SOS gets wider. sos_recipient_set is the only write the app uses.
-- sos_contact_set and sos_audience_set stay for app versions still open on a phone.
set local lock_timeout = '5s';

-- While the audience is 'all', active=false had no effect: such a friend does get
-- the SOS today. Remove those marks once, or this migration would silently leave
-- people out. The guard keeps a second run from deleting real choices.
do $once$
begin
  if to_regprocedure('public.sos_recipient_set(uuid,boolean)') is null then
    delete from public.sos_trusted_contacts c
     where not c.active
       and not exists (select 1 from public.sos_settings s
                        where s.user_id = c.user_id and s.audience = 'chosen');
  end if;
end $once$;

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
    left join public.sos_trusted_contacts c on c.user_id = p_user and c.contact_id = f.friend_id
   where not public.is_blocked(p_user, f.friend_id)
     -- Without a mark, the audience decides: 'all' includes, 'chosen' does not.
     and coalesce(c.active,
           coalesce((select s.audience from public.sos_settings s where s.user_id = p_user), 'all') = 'all')
$$;

create or replace function api_private.sos_recipient_set(p_contact uuid, p_on boolean)
returns void
language plpgsql security definer set search_path to ''
as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'authentication required'; end if;
  if p_contact is null or p_on is null or p_contact = v_uid then
    raise exception 'invalid argument';
  end if;

  if not p_on then
    -- Allowed before there is a friendship: "no" is saved before the request goes out.
    insert into public.sos_trusted_contacts (user_id, contact_id, active)
    values (v_uid, p_contact, false)
    on conflict (user_id, contact_id) do update set active = false;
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
  perform api_private.sos_notify_contact(v_uid, p_contact);
end $$;

-- "All friends" in an older app version means everyone, so it lifts the exclusions.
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
  if p_audience = 'all' then
    delete from public.sos_trusted_contacts where user_id = v_uid and not active;
  end if;
end $$;

create or replace function public.sos_recipient_set(p_contact uuid, p_on boolean)
returns void language sql security invoker set search_path to ''
as $$ select api_private.sos_recipient_set(p_contact, p_on) $$;

revoke all on function
  api_private.sos_recipient_set(uuid, boolean), public.sos_recipient_set(uuid, boolean)
  from public, anon, authenticated;
grant execute on function
  api_private.sos_recipient_set(uuid, boolean), public.sos_recipient_set(uuid, boolean)
  to authenticated, service_role;
