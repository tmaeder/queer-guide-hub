-- Typing indicators move to a PRIVATE Realtime channel `typing:<conversation_id>`.
--
-- Before: the public broadcast channel `typing-<conversation_id>` could be
-- joined by anyone who knew the conversation id, to watch when two people are
-- typing to each other or to fake a "typing…" bubble. Its payload also carried
-- the sender's email whenever the profile had no display name.
--
-- After: joining, receiving and sending require being a participant of that
-- conversation (Realtime Authorization, policies on realtime.messages). The
-- payload carries only user_id; names come from the participant list.

create or replace function public.realtime_typing_topic_allowed(p_topic text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  -- CASE, not AND: AND does not guarantee evaluation order, and a malformed
  -- topic must not reach the uuid cast.
  select case
    when p_topic ~ '^typing:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then public.is_conversation_participant(substr(p_topic, 8)::uuid, (select auth.uid()))
    else false
  end
$$;

revoke all on function public.realtime_typing_topic_allowed(text) from public, anon;
grant execute on function public.realtime_typing_topic_allowed(text) to authenticated;

drop policy if exists "typing topic: participants receive" on realtime.messages;
create policy "typing topic: participants receive"
  on realtime.messages
  for select
  to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and public.realtime_typing_topic_allowed(realtime.topic())
  );

drop policy if exists "typing topic: participants send" on realtime.messages;
create policy "typing topic: participants send"
  on realtime.messages
  for insert
  to authenticated
  with check (
    realtime.messages.extension = 'broadcast'
    and public.realtime_typing_topic_allowed(realtime.topic())
  );

do $verify$
declare v_conv uuid; v_member uuid; v_outsider uuid;
begin
  if (select count(*) from pg_policy where polrelid = 'realtime.messages'::regclass
       and polname in ('typing topic: participants receive', 'typing topic: participants send')) <> 2 then
    raise exception 'P1 failed: typing topic policies missing';
  end if;
  if has_function_privilege('anon', 'public.realtime_typing_topic_allowed(text)', 'EXECUTE') then
    raise exception 'P2 failed: anon can execute realtime_typing_topic_allowed';
  end if;
  -- malformed topics are refused, never a cast error
  if public.realtime_typing_topic_allowed('typing:not-a-uuid')
     or public.realtime_typing_topic_allowed('inbox:x')
     or public.realtime_typing_topic_allowed(null) is true then
    raise exception 'P3 failed: malformed topic allowed';
  end if;
  -- a participant is allowed, an outsider is not (skipped on an empty schema)
  select cp.conversation_id, cp.user_id into v_conv, v_member from public.conversation_participants cp limit 1;
  if v_conv is not null then
    select u.id into v_outsider from auth.users u
     where not public.is_conversation_participant(v_conv, u.id) limit 1;
    perform set_config('request.jwt.claims', json_build_object('sub', v_member)::text, true);
    if not public.realtime_typing_topic_allowed('typing:' || v_conv) then
      raise exception 'P4 failed: participant refused';
    end if;
    if v_outsider is not null then
      perform set_config('request.jwt.claims', json_build_object('sub', v_outsider)::text, true);
      if public.realtime_typing_topic_allowed('typing:' || v_conv) then
        raise exception 'P5 failed: outsider allowed';
      end if;
    end if;
    perform set_config('request.jwt.claims', '{}', true);
  end if;
end
$verify$;
