-- Presence moves to PRIVATE Realtime channels.
--
-- Before, three presence topics were public broadcast channels, joinable with
-- the anon key by anyone who knew (or guessed) the topic:
--   presence:global                 opted-in members' online dots, readable by
--                                   signed-out visitors
--   presence:conversation:<id>      whether either person is in a chat right now
--   trip-presence:<trip_id>         name + avatar of everyone viewing a trip
--
-- Now (Realtime Authorization, extension = 'presence', select = see others,
-- insert = appear):
--   presence:global                 any signed-in member
--   presence:conversation:<id>      participants of that conversation
--   trip-presence:<trip_id>         the trip owner and accepted members
--
-- Unused scopes (presence:group:*, presence:discovery:*) get no policy, so a
-- future caller fails closed until it adds one deliberately.

create or replace function public.realtime_presence_topic_allowed(p_topic text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  -- CASE, not AND/OR: evaluation order is guaranteed, so a malformed topic
  -- never reaches a uuid cast.
  select case
    when (select auth.uid()) is null then false
    when p_topic = 'presence:global' then true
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

revoke all on function public.realtime_presence_topic_allowed(text) from public, anon;
grant execute on function public.realtime_presence_topic_allowed(text) to authenticated;

drop policy if exists "presence topics: allowed members see" on realtime.messages;
create policy "presence topics: allowed members see"
  on realtime.messages
  for select
  to authenticated
  using (
    realtime.messages.extension = 'presence'
    and public.realtime_presence_topic_allowed(realtime.topic())
  );

drop policy if exists "presence topics: allowed members appear" on realtime.messages;
create policy "presence topics: allowed members appear"
  on realtime.messages
  for insert
  to authenticated
  with check (
    realtime.messages.extension = 'presence'
    and public.realtime_presence_topic_allowed(realtime.topic())
  );

do $verify$
declare v_conv uuid; v_member uuid; v_outsider uuid; v_trip uuid; v_owner uuid; v_stranger uuid;
begin
  if (select count(*) from pg_policy where polrelid = 'realtime.messages'::regclass
       and polname in ('presence topics: allowed members see', 'presence topics: allowed members appear')) <> 2 then
    raise exception 'P1 failed: presence policies missing';
  end if;
  if has_function_privilege('anon', 'public.realtime_presence_topic_allowed(text)', 'EXECUTE') then
    raise exception 'P2 failed: anon can execute realtime_presence_topic_allowed';
  end if;

  -- signed out: nothing
  perform set_config('request.jwt.claims', '{}', true);
  if public.realtime_presence_topic_allowed('presence:global') then
    raise exception 'P3 failed: signed-out caller allowed on presence:global';
  end if;

  select cp.conversation_id, cp.user_id into v_conv, v_member from public.conversation_participants cp limit 1;
  if v_conv is not null then
    select u.id into v_outsider from auth.users u
     where not public.is_conversation_participant(v_conv, u.id) limit 1;
    perform set_config('request.jwt.claims', json_build_object('sub', v_member)::text, true);
    if not public.realtime_presence_topic_allowed('presence:global')
       or not public.realtime_presence_topic_allowed('presence:conversation:' || v_conv) then
      raise exception 'P4 failed: participant refused';
    end if;
    if public.realtime_presence_topic_allowed('presence:conversation:not-a-uuid')
       or public.realtime_presence_topic_allowed('presence:group:x')
       or public.realtime_presence_topic_allowed('typing:' || v_conv) then
      raise exception 'P5 failed: malformed or unscoped topic allowed';
    end if;
    if v_outsider is not null then
      perform set_config('request.jwt.claims', json_build_object('sub', v_outsider)::text, true);
      if public.realtime_presence_topic_allowed('presence:conversation:' || v_conv) then
        raise exception 'P6 failed: outsider allowed on conversation presence';
      end if;
    end if;
  end if;

  select t.id, t.owner_id into v_trip, v_owner from public.trips t limit 1;
  if v_trip is not null then
    select u.id into v_stranger from auth.users u
     where u.id <> v_owner and not public.is_trip_member(v_trip, u.id) limit 1;
    perform set_config('request.jwt.claims', json_build_object('sub', v_owner)::text, true);
    if not public.realtime_presence_topic_allowed('trip-presence:' || v_trip) then
      raise exception 'P7 failed: trip owner refused';
    end if;
    if v_stranger is not null then
      perform set_config('request.jwt.claims', json_build_object('sub', v_stranger)::text, true);
      if public.realtime_presence_topic_allowed('trip-presence:' || v_trip) then
        raise exception 'P8 failed: non-member allowed on trip presence';
      end if;
    end if;
  end if;
  perform set_config('request.jwt.claims', '{}', true);
end
$verify$;
