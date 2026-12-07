-- The global online dot moves from the Realtime channel `presence:global` to the
-- server-checked heartbeat the friends-only status already uses.
--
-- On a presence channel the presence KEY is chosen by the client, so any
-- signed-in member could appear online under someone else's id
-- (99991796667029_private_presence_channels, "Known limit"). The heartbeat row
-- is written for auth.uid() only, so a member can only ever mark themselves.
--
--   touch_online_heartbeat()          now writes if to_friends OR global_dot
--   get_online_friends()              friends online with either opt-in
--   get_online_members(uuid[])        NEW: which of these users show the global
--                                     dot now (signed-in callers only, max 500)
--   realtime_presence_topic_allowed   presence:global no longer allowed

create or replace function public.touch_online_heartbeat()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    return;
  end if;

  if coalesce(
       (select coalesce((p.presence_visibility ->> 'to_friends')::boolean, false)
            or coalesce((p.presence_visibility ->> 'global_dot')::boolean, false)
          from public.profiles p
         where p.user_id = v_uid),
       false) then
    insert into public.user_online_heartbeat as h (user_id, last_seen_at)
    values (v_uid, now())
    on conflict (user_id) do update
      set last_seen_at = excluded.last_seen_at
      -- At most one write per 30s per user, however many tabs are open.
      where h.last_seen_at < now() - interval '30 seconds';
  else
    delete from public.user_online_heartbeat where user_id = v_uid;
  end if;
end;
$$;

create or replace function public.get_online_friends()
returns table (user_id uuid)
language sql
stable
security definer
set search_path = public
as $$
  with friends as (
    select case when ur.user_id = auth.uid() then ur.target_user_id
                else ur.user_id end as friend_id
      from public.user_relationships ur
     where ur.relationship_type = 'friend'
       and ur.status = 'accepted'
       and (ur.user_id = auth.uid() or ur.target_user_id = auth.uid())
  )
  select f.friend_id
    from friends f
    join public.user_online_heartbeat h on h.user_id = f.friend_id
    join public.profiles p on p.user_id = f.friend_id
   where auth.uid() is not null
     and h.last_seen_at > now() - interval '2 minutes'
     and (coalesce((p.presence_visibility ->> 'to_friends')::boolean, false)
          or coalesce((p.presence_visibility ->> 'global_dot')::boolean, false))
$$;

create or replace function public.get_online_members(p_user_ids uuid[])
returns table (user_id uuid)
language sql
stable
security definer
set search_path = public
as $$
  select h.user_id
    from public.user_online_heartbeat h
    join public.profiles p on p.user_id = h.user_id
   where auth.uid() is not null
     and cardinality(p_user_ids) <= 500
     and h.user_id = any (p_user_ids)
     and h.last_seen_at > now() - interval '2 minutes'
     and coalesce((p.presence_visibility ->> 'global_dot')::boolean, false)
$$;

revoke all on function public.get_online_members(uuid[]) from public, anon;
grant execute on function public.get_online_members(uuid[]) to authenticated;

create or replace function public.realtime_presence_topic_allowed(p_topic text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  -- CASE, not AND/OR: evaluation order is guaranteed, so a malformed topic
  -- never reaches a uuid cast. presence:global is gone: the global dot is the
  -- heartbeat now, and an unlisted topic fails closed.
  select case
    when (select auth.uid()) is null then false
    when p_topic ~ '^presence:conversation:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then public.is_conversation_participant(substr(p_topic, 23)::uuid, (select auth.uid()))
    when p_topic ~ '^trip-presence:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then exists (select 1 from public.trips t
                    where t.id = substr(p_topic, 15)::uuid
                      and (t.owner_id = (select auth.uid())
                           or public.is_trip_member(t.id, (select auth.uid()))))
    else false
  end
$$;

do $verify$
declare v_uid uuid; v_other uuid;
begin
  if has_function_privilege('anon', 'public.get_online_members(uuid[])', 'EXECUTE') then
    raise exception 'P1 failed: anon can execute get_online_members';
  end if;

  select user_id into v_uid from public.profiles limit 1;
  select user_id into v_other from public.profiles where user_id <> v_uid limit 1;
  if v_uid is null or v_other is null then return; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_uid)::text, true);
  if public.realtime_presence_topic_allowed('presence:global') then
    raise exception 'P2 failed: presence:global still allowed';
  end if;

  -- an opted-in member who beats shows up; turning the dot off hides them
  update public.profiles set presence_visibility =
    coalesce(presence_visibility, '{}'::jsonb) || '{"global_dot": true, "to_friends": false}'::jsonb
   where user_id = v_uid;
  perform public.touch_online_heartbeat();
  perform set_config('request.jwt.claims', json_build_object('sub', v_other)::text, true);
  if not exists (select 1 from public.get_online_members(array[v_uid])) then
    raise exception 'P3 failed: opted-in member not online after heartbeat';
  end if;
  perform set_config('request.jwt.claims', '{}', true);
  if exists (select 1 from public.get_online_members(array[v_uid])) then
    raise exception 'P4 failed: signed-out caller can read online members';
  end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_uid)::text, true);
  update public.profiles set presence_visibility = presence_visibility || '{"global_dot": false}'::jsonb
   where user_id = v_uid;
  perform public.touch_online_heartbeat();
  perform set_config('request.jwt.claims', json_build_object('sub', v_other)::text, true);
  if exists (select 1 from public.get_online_members(array[v_uid])) then
    raise exception 'P5 failed: member still online after turning the dot off';
  end if;
  perform set_config('request.jwt.claims', '{}', true);
  -- leave no trace of the probe
  raise exception using errcode = 'QGOK0', message = 'probe done';
exception when sqlstate 'QGOK0' then
  null;
end
$verify$;
