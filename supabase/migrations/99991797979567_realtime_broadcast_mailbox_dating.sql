-- Realtime: mailbox and dating likes move from postgres_changes to private
-- Broadcast on 'secure:<user_id>' (fourth family; the topic and its
-- owner + mfa_ok() policy come from 99991797978765).
--
-- mailbox_emails and intimate_likes both carry the restrictive mfa_required
-- policy, so they go on the MFA-gated topic, not 'user:'. Subscribers only ever
-- listened for their own rows (owner_id / like target).
--
-- intimate_likes.target_id is a profiles.id, while the old postgres_changes
-- filter compared it with the auth user id, so the incoming-like listener never
-- matched a row (0 of 2 on prod). broadcast_row gains an optional third
-- argument 'profile' that resolves the key to profiles.user_id.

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
  v_target text;
  v_cols   text[];
  v_new    jsonb;
  v_old    jsonb;
begin
  v_target := v_row ->> v_key;
  -- tg_argv[2] = 'profile': the key column holds a profiles.id; deliver to
  -- that profile's user.
  if tg_argv[2] = 'profile' and v_target is not null then
    select p.user_id::text into v_target from public.profiles p where p.id = v_target::uuid;
  end if;
  if v_target is null then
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
      v_prefix || ':' || v_target,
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

drop trigger if exists trg_broadcast_secure on public.mailbox_emails;
create trigger trg_broadcast_secure after insert or update on public.mailbox_emails
  for each row execute function api_private.broadcast_row('secure', 'owner_id');

drop trigger if exists trg_broadcast_secure on public.intimate_likes;
create trigger trg_broadcast_secure after insert on public.intimate_likes
  for each row execute function api_private.broadcast_row('secure', 'target_id', 'profile');

do $verify$
declare
  v_n int;
begin
  select count(*) into v_n from pg_trigger where tgname = 'trg_broadcast_secure' and not tgisinternal;
  if v_n <> 2 then
    raise exception 'P1 failed: expected 2 trg_broadcast_secure triggers, found %', v_n;
  end if;
  if not exists (select 1 from pg_policy where polrelid = 'realtime.messages'::regclass
                  and polname = 'secure topic: owner receives') then
    raise exception 'P2 failed: secure topic policy missing';
  end if;
end
$verify$;
