-- Realtime: per-user rows move from postgres_changes to private Broadcast.
--
-- The wal2json poller behind postgres_changes (pg_stat_statements queryid
-- -1321020335445756206, ~8% of all DB time) decodes ALL WAL for as long as any
-- client holds a postgres_changes subscription. The achievement / level-up
-- toasts, the community score card, the trips badge and the activity feed held
-- one for every signed-in user. This moves them to database-sent Broadcast:
-- a trigger calls realtime.send() on the private topic 'user:<user_id>'.
--
-- Authorization: only the row's owner may join 'user:<uid>' (policy below),
-- and every subscriber only ever subscribed to user_id = auth.uid(), so no
-- user receives anything their table RLS did not already return. The payload
-- carries only columns `authenticated` may SELECT (user_community_score's
-- last_event_at is column-revoked and stays out).
--
-- api_private.broadcast_row(prefix, key_column) is generic so later families
-- (trips, conversations) reuse it with their own topic and policy.

create or replace function api_private.broadcast_row()
returns trigger
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  v_prefix text := tg_argv[0];
  v_key    text := tg_argv[1];
  v_row    jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  v_cols   text[];
  v_new    jsonb;
  v_old    jsonb;
begin
  if v_row ->> v_key is null then
    return null;
  end if;

  select array_agg(a.attname::text) into v_cols
    from pg_attribute a
   where a.attrelid = tg_relid and a.attnum > 0 and not a.attisdropped
     and has_column_privilege('authenticated', tg_relid, a.attnum, 'SELECT');

  -- TG_OP, not 'new is not null': a row IS NOT NULL only when every column is.
  if tg_op <> 'DELETE' then
    select jsonb_object_agg(k, v) into v_new from jsonb_each(to_jsonb(new)) as e(k, v) where k = any(v_cols);
  end if;
  if tg_op <> 'INSERT' then
    select jsonb_object_agg(k, v) into v_old from jsonb_each(to_jsonb(old)) as e(k, v) where k = any(v_cols);
  end if;

  begin
    perform realtime.send(
      jsonb_build_object('type', tg_op, 'new', v_new, 'old', v_old),
      tg_table_name,
      v_prefix || ':' || (v_row ->> v_key),
      true
    );
  exception when others then
    -- Live refresh is a hint; it must never fail the write it describes.
    raise warning 'broadcast_row % failed: %', tg_table_name, sqlerrm;
  end;
  return null;
end
$fn$;

revoke all on function api_private.broadcast_row() from public, anon, authenticated;

drop trigger if exists trg_broadcast_user on public.user_achievements;
create trigger trg_broadcast_user after insert on public.user_achievements
  for each row execute function api_private.broadcast_row('user', 'user_id');

drop trigger if exists trg_broadcast_user on public.user_community_score;
create trigger trg_broadcast_user after insert or update on public.user_community_score
  for each row execute function api_private.broadcast_row('user', 'user_id');

drop trigger if exists trg_broadcast_user on public.user_activity_events;
create trigger trg_broadcast_user after insert on public.user_activity_events
  for each row execute function api_private.broadcast_row('user', 'user_id');

drop trigger if exists trg_broadcast_user on public.reservations;
create trigger trg_broadcast_user after insert or update or delete on public.reservations
  for each row execute function api_private.broadcast_row('user', 'user_id');

drop policy if exists "user topic: owner receives" on realtime.messages;
create policy "user topic: owner receives"
  on realtime.messages
  for select
  to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and realtime.topic() = 'user:' || (select auth.uid())::text
  );

do $verify$
declare
  v_n int;
begin
  select count(*) into v_n from pg_trigger where tgname = 'trg_broadcast_user' and not tgisinternal;
  if v_n <> 4 then
    raise exception 'P1 failed: expected 4 trg_broadcast_user triggers, found %', v_n;
  end if;
  if not exists (select 1 from pg_policy where polrelid = 'realtime.messages'::regclass
                  and polname = 'user topic: owner receives') then
    raise exception 'P2 failed: user topic policy missing';
  end if;
  if has_function_privilege('authenticated', 'api_private.broadcast_row()', 'EXECUTE') then
    raise exception 'P3 failed: authenticated can execute broadcast_row';
  end if;
end
$verify$;
