-- Realtime: direct messages move from postgres_changes to private Broadcast
-- (third family, after 99991797972375 user rows and 99991797977963 trips).
--
-- Each row is fanned out to the conversation's CURRENT participants on
-- 'secure:<user_id>'. Joining 'secure:<uid>' requires being that user AND
-- api_private.mfa_ok(), the restrictive policy on messages,
-- conversations, conversation_participants and message_reactions. So a user
-- receives exactly the rows table RLS returns to them, and a removed
-- participant stops receiving at once (postgres_changes re-checked RLS per row;
-- a per-conversation topic would only re-check on rejoin). The payload carries
-- only columns `authenticated` may SELECT; expired messages are not sent.
-- The E2EE key tables ride the same topic: their RLS is participant-only, so
-- the extra mfa_ok() gate is stricter, never wider.

create or replace function api_private.broadcast_conversation_row()
returns trigger
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  v_row  jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  v_conv uuid;
  v_cols text[];
  v_new  jsonb;
  v_old  jsonb;
  v_user uuid;
begin
  if tg_table_name = 'conversations' then
    v_conv := (v_row ->> 'id')::uuid;
  elsif tg_table_name = 'message_reactions' then
    select m.conversation_id into v_conv from public.messages m where m.id = (v_row ->> 'message_id')::uuid;
  else
    v_conv := (v_row ->> 'conversation_id')::uuid;
  end if;
  if v_conv is null then
    return null;
  end if;
  if tg_table_name = 'messages' and (v_row ->> 'expires_at')::timestamptz <= now() then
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

  for v_user in
    select cp.user_id from public.conversation_participants cp where cp.conversation_id = v_conv
  loop
    begin
      perform realtime.send(
        jsonb_build_object('type', tg_op, 'new', v_new, 'old', v_old),
        tg_table_name,
        'secure:' || v_user::text,
        true
      );
    exception when others then
      -- Live refresh is a hint; it must never fail the write it describes.
      raise warning 'broadcast_conversation_row % failed: %', tg_table_name, sqlerrm;
    end;
  end loop;
  return null;
end
$fn$;

revoke all on function api_private.broadcast_conversation_row() from public, anon, authenticated;

drop trigger if exists trg_broadcast_dm on public.messages;
create trigger trg_broadcast_dm after insert or update on public.messages
  for each row execute function api_private.broadcast_conversation_row();

drop trigger if exists trg_broadcast_dm on public.conversation_participants;
create trigger trg_broadcast_dm after insert or update on public.conversation_participants
  for each row execute function api_private.broadcast_conversation_row();

drop trigger if exists trg_broadcast_dm on public.conversations;
create trigger trg_broadcast_dm after update on public.conversations
  for each row execute function api_private.broadcast_conversation_row();

drop trigger if exists trg_broadcast_dm on public.message_reactions;
create trigger trg_broadcast_dm after insert or delete on public.message_reactions
  for each row execute function api_private.broadcast_conversation_row();

drop trigger if exists trg_broadcast_dm on public.e2ee_conversation_epochs;
create trigger trg_broadcast_dm after insert on public.e2ee_conversation_epochs
  for each row execute function api_private.broadcast_conversation_row();

drop trigger if exists trg_broadcast_dm on public.e2ee_key_wraps;
create trigger trg_broadcast_dm after insert on public.e2ee_key_wraps
  for each row execute function api_private.broadcast_conversation_row();

drop policy if exists "secure topic: owner receives" on realtime.messages;
create policy "secure topic: owner receives"
  on realtime.messages
  for select
  to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and realtime.topic() = 'secure:' || (select auth.uid())::text
    and (select api_private.mfa_ok())
  );

do $verify$
declare
  v_n int;
begin
  select count(*) into v_n from pg_trigger where tgname = 'trg_broadcast_dm' and not tgisinternal;
  if v_n <> 6 then
    raise exception 'P1 failed: expected 6 trg_broadcast_dm triggers, found %', v_n;
  end if;
  if not exists (select 1 from pg_policy where polrelid = 'realtime.messages'::regclass
                  and polname = 'secure topic: owner receives') then
    raise exception 'P2 failed: dm topic policy missing';
  end if;
  if has_function_privilege('authenticated', 'api_private.broadcast_conversation_row()', 'EXECUTE') then
    raise exception 'P3 failed: authenticated can execute broadcast_conversation_row';
  end if;
end
$verify$;
