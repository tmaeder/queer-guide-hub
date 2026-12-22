-- Realtime: trip collaboration rows move from postgres_changes to private
-- Broadcast on 'trip:<trip_id>' (second family, after 99991797972375).
--
-- Joining 'trip:<id>' requires accepted trip membership AND api_private.mfa_ok(),
-- the restrictive policy on trip_messages. That is at least as strict as the
-- table RLS the postgres_changes subscribers relied on: trip_places/trip_days
-- also admit non-members of public trips; those viewers lose live refresh
-- (a reload still shows changes).

create or replace function public.realtime_trip_topic_allowed(p_topic text)
returns boolean
language sql
stable
security definer
set search_path to ''
as $fn$
  -- CASE, not AND: a malformed topic must not reach the uuid cast.
  select case
    when p_topic ~ '^trip:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      then api_private.is_trip_member(substr(p_topic, 6)::uuid, (select auth.uid()))
           and api_private.mfa_ok()
    else false
  end
$fn$;

revoke all on function public.realtime_trip_topic_allowed(text) from public, anon;
grant execute on function public.realtime_trip_topic_allowed(text) to authenticated;

do $triggers$
declare
  t text;
begin
  foreach t in array array['trip_places', 'trip_days', 'trip_notes', 'trip_messages', 'trip_polls'] loop
    execute format('drop trigger if exists trg_broadcast_trip on public.%I', t);
    execute format(
      'create trigger trg_broadcast_trip after insert or update or delete on public.%I '
      || 'for each row execute function api_private.broadcast_row(''trip'', ''trip_id'')', t);
  end loop;
end
$triggers$;

drop policy if exists "trip topic: members receive" on realtime.messages;
create policy "trip topic: members receive"
  on realtime.messages
  for select
  to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and public.realtime_trip_topic_allowed(realtime.topic())
  );

do $verify$
declare
  v_n int;
begin
  select count(*) into v_n from pg_trigger where tgname = 'trg_broadcast_trip' and not tgisinternal;
  if v_n <> 5 then
    raise exception 'P1 failed: expected 5 trg_broadcast_trip triggers, found %', v_n;
  end if;
  if not exists (select 1 from pg_policy where polrelid = 'realtime.messages'::regclass
                  and polname = 'trip topic: members receive') then
    raise exception 'P2 failed: trip topic policy missing';
  end if;
  if public.realtime_trip_topic_allowed('trip:not-a-uuid') then
    raise exception 'P3 failed: malformed topic allowed';
  end if;
  if has_function_privilege('anon', 'public.realtime_trip_topic_allowed(text)', 'EXECUTE') then
    raise exception 'P4 failed: anon can execute realtime_trip_topic_allowed';
  end if;
end
$verify$;
