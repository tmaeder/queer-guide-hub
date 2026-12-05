-- Friends-only online status.
--
-- Until now the only way to show you are online was presence_visibility.global_dot,
-- which broadcasts on the open Realtime channel `presence:global`: every signed-in
-- member can subscribe to it and see everyone on it. So "show me to my friends"
-- had no honest answer — filtering in the browser would still leave the data on a
-- channel anyone can read, which on this platform is an outing risk.
--
-- This adds a server-checked path instead:
--   * user_online_heartbeat: one row per user, last_seen_at. RLS on, NO policies
--     and no table grants, so it is unreadable except through the two functions.
--   * touch_online_heartbeat(): the signed-in client calls it about once a minute
--     while a tab is visible. It writes only when the caller has opted in
--     (presence_visibility.to_friends), and removes the row when they have not,
--     so switching the setting off takes effect on the next beat.
--   * get_online_friends(): user ids of the caller's ACCEPTED friends who opted in
--     and beat within the last 2 minutes. Never returns timestamps, never anyone
--     who is not a friend; unfriending takes effect on the next call because the
--     friendship is checked on every read.
--
-- presence_visibility is jsonb, so the new key `to_friends` needs no column change
-- and defaults to absent = false: nobody becomes visible without opting in.
-- One row per user (upsert), so the table is bounded and needs no prune job.

create table if not exists public.user_online_heartbeat (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  last_seen_at timestamptz not null default now()
);

alter table public.user_online_heartbeat enable row level security;
revoke all on table public.user_online_heartbeat from public, anon, authenticated;

comment on table public.user_online_heartbeat is
  'Last heartbeat per user for the friends-only online status. Read only via '
  'get_online_friends(); written only via touch_online_heartbeat().';

create or replace function public.touch_online_heartbeat()
returns void
language plpgsql
volatile
security definer
set search_path to ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    return;
  end if;

  if coalesce(
       (select (p.presence_visibility ->> 'to_friends')::boolean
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

revoke all on function public.touch_online_heartbeat() from public, anon;
grant execute on function public.touch_online_heartbeat() to authenticated;

create or replace function public.get_online_friends()
returns table (user_id uuid)
language sql
stable
security definer
set search_path to ''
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
     and coalesce((p.presence_visibility ->> 'to_friends')::boolean, false)
$$;

revoke all on function public.get_online_friends() from public, anon;
grant execute on function public.get_online_friends() to authenticated;

do $verify$
declare
  v_bad int;
begin
  -- P1: the heartbeat table is closed: RLS on, no policies, no client grants.
  select count(*) into v_bad
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relname = 'user_online_heartbeat'
     and c.relrowsecurity;
  if v_bad <> 1 then
    raise exception 'P1 failed: user_online_heartbeat missing or RLS off';
  end if;

  select count(*) into v_bad
    from pg_policies
   where schemaname = 'public' and tablename = 'user_online_heartbeat';
  if v_bad <> 0 then
    raise exception 'P1 failed: user_online_heartbeat must have no policies (found %)', v_bad;
  end if;

  if has_table_privilege('anon', 'public.user_online_heartbeat', 'select')
     or has_table_privilege('authenticated', 'public.user_online_heartbeat', 'select')
     or has_table_privilege('authenticated', 'public.user_online_heartbeat', 'insert') then
    raise exception 'P1 failed: a client role can reach user_online_heartbeat directly';
  end if;

  -- P2: both functions are callable by signed-in users only.
  if has_function_privilege('anon', 'public.touch_online_heartbeat()', 'execute')
     or has_function_privilege('anon', 'public.get_online_friends()', 'execute') then
    raise exception 'P2 failed: anon can execute a friends-online function';
  end if;
  if not has_function_privilege('authenticated', 'public.touch_online_heartbeat()', 'execute')
     or not has_function_privilege('authenticated', 'public.get_online_friends()', 'execute') then
    raise exception 'P2 failed: authenticated cannot execute a friends-online function';
  end if;
end
$verify$;
