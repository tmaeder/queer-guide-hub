-- 99991798108974_call_presence_and_rings
--
-- Live call state for group, trip and 1:1 calls (Cloudflare RealtimeKit).
--
-- call_participants: who is in each call right now. Written only by the
--   call-webhook edge function from RealtimeKit's participantJoined /
--   participantLeft / meeting.ended events (service role). It drives the
--   "2 in call" indicator, the 8-person cap, the block check for group calls
--   and whether a 1:1 call should ring.
-- call_rooms.session_started_at: when the current session began, for the
--   "Call ended · 12 min" chat line.
-- call_rings: an incoming 1:1 call for one callee. Inserted by call-join
--   when the first person joins a conversation call; the callee reads and
--   deletes (declines) their own rows, and gets each insert on their private
--   broadcast topic.
-- call_room_status(): member-only count of people in a call.

create table if not exists public.call_participants (
  meeting_id text not null,
  user_id uuid not null,
  joined_at timestamptz not null default now(),
  primary key (meeting_id, user_id)
);
alter table public.call_participants enable row level security;
revoke all on table public.call_participants from public, anon, authenticated;
grant select, insert, update, delete on table public.call_participants to service_role;

alter table public.call_rooms add column if not exists session_started_at timestamptz;
create unique index if not exists call_rooms_meeting_id_key on public.call_rooms (meeting_id);
grant update on table public.call_rooms to service_role;

create table if not exists public.call_rings (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null,
  caller_id uuid not null,
  callee_id uuid not null,
  caller_name text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '45 seconds'
);
create index if not exists call_rings_callee_idx on public.call_rings (callee_id);
alter table public.call_rings enable row level security;
revoke all on table public.call_rings from public, anon, authenticated;
grant select, delete on table public.call_rings to authenticated;
grant select, insert, delete on table public.call_rings to service_role;

drop policy if exists call_rings_callee_select on public.call_rings;
create policy call_rings_callee_select on public.call_rings
  for select to authenticated using (callee_id = (select auth.uid()));
drop policy if exists call_rings_callee_delete on public.call_rings;
create policy call_rings_callee_delete on public.call_rings
  for delete to authenticated using (callee_id = (select auth.uid()));

-- Delivered to the callee on their private `user:<id>` topic (the app's
-- broadcast pattern; postgres_changes is not used), event name 'call_rings'.
drop trigger if exists trg_broadcast_user on public.call_rings;
create trigger trg_broadcast_user after insert on public.call_rings
  for each row execute function api_private.broadcast_row('user', 'callee_id');

-- Number of people in a group, trip or conversation call, or NULL when the
-- caller is not a member (same answer as "no such call", so ids cannot be probed).
create or replace function public.call_room_status(p_context_type text, p_context_id uuid)
returns integer
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_member boolean;
begin
  if v_uid is null then
    return null;
  end if;

  if p_context_type = 'group' then
    v_member := exists (
      select 1 from group_memberships where group_id = p_context_id and user_id = v_uid
    );
  elsif p_context_type = 'trip' then
    v_member := exists (select 1 from trips where id = p_context_id and owner_id = v_uid)
      or public.is_trip_member(p_context_id, v_uid);
  elsif p_context_type = 'conversation' then
    v_member := exists (
      select 1 from conversation_participants where conversation_id = p_context_id and user_id = v_uid
    );
  else
    return null;
  end if;

  if not v_member then
    return null;
  end if;

  return (
    select count(*)::int
    from call_participants cp
    join call_rooms r on r.meeting_id = cp.meeting_id
    where r.context_type = p_context_type and r.context_id = p_context_id
  );
end;
$$;

revoke all on function public.call_room_status(text, uuid) from public, anon;
grant execute on function public.call_room_status(text, uuid) to authenticated;
