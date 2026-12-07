-- Disappearing messages.
--
-- A conversation can carry a message timer (24 hours, 7 days or 90 days).
-- Every message sent while the timer is on gets expires_at = created_at + timer,
-- stamped by the server so a client cannot opt out. Expired messages stop being
-- readable at once (the SELECT policy hides them) and a purge cron hard-deletes
-- them every five minutes, ciphertext included.
--
-- Who may change the timer: any participant of a direct or match thread, only
-- admins of a group, nobody in a system thread. The change goes through
-- set_conversation_message_ttl(), which also posts a system notice so every
-- participant sees who changed it. A direct UPDATE of the column is refused,
-- because the conversations UPDATE policy lets any participant write the row.
--
-- What it does not reach: a message a member chose to report keeps its
-- evidence in the report (the reporter shared it on purpose), and copies a
-- participant made outside the app.

alter table public.conversations
  add column if not exists message_ttl_seconds integer
    check (message_ttl_seconds is null or message_ttl_seconds in (86400, 604800, 7776000));

alter table public.messages
  add column if not exists expires_at timestamptz;

create index if not exists messages_expires_at_idx
  on public.messages (expires_at) where expires_at is not null;

-- A purged message may be the target of a reply; the reply stays and shows
-- the original as gone.
alter table public.messages drop constraint if exists messages_reply_to_id_fkey;
alter table public.messages
  add constraint messages_reply_to_id_fkey
  foreign key (reply_to_id) references public.messages(id) on delete set null;

-- ---------------------------------------------------------------------------
-- Stamp expires_at on insert from the conversation's timer.
-- ---------------------------------------------------------------------------
create or replace function public.messages_stamp_expiry()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ttl integer;
begin
  select message_ttl_seconds into v_ttl
    from public.conversations where id = NEW.conversation_id;
  NEW.expires_at := case
    when v_ttl is null then null
    else coalesce(NEW.created_at, now()) + make_interval(secs => v_ttl)
  end;
  return NEW;
end;
$$;

drop trigger if exists trg_messages_stamp_expiry on public.messages;
create trigger trg_messages_stamp_expiry
  before insert on public.messages
  for each row execute function public.messages_stamp_expiry();

-- An edit cannot move expires_at.
create or replace function public.messages_guard_update()
returns trigger
language plpgsql
set search_path to 'public'
as $function$
BEGIN
  NEW.sender_id := OLD.sender_id;
  NEW.conversation_id := OLD.conversation_id;
  NEW.created_at := OLD.created_at;
  NEW.expires_at := OLD.expires_at;
  NEW.updated_at := now();
  RETURN NEW;
END $function$;

-- ---------------------------------------------------------------------------
-- Expired messages are unreadable before the purge reaches them.
-- ---------------------------------------------------------------------------
drop policy if exists "Enhanced message privacy" on public.messages;
create policy "Enhanced message privacy" on public.messages
  for select
  using (
    (expires_at is null or expires_at > now())
    and exists (
      select 1 from public.conversation_participants cp
       where cp.conversation_id = messages.conversation_id
         and cp.user_id = (select auth.uid())
    )
  );

-- ---------------------------------------------------------------------------
-- The timer changes only through the RPC.
-- ---------------------------------------------------------------------------
create or replace function public.conversations_guard_message_ttl()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if NEW.message_ttl_seconds is distinct from OLD.message_ttl_seconds
     and coalesce(current_setting('app.message_ttl_rpc', true), '') <> 'on' then
    raise exception 'message_ttl_rpc_only' using errcode = '42501',
      hint = 'Use set_conversation_message_ttl().';
  end if;
  return NEW;
end;
$$;

drop trigger if exists trg_conversations_guard_message_ttl on public.conversations;
create trigger trg_conversations_guard_message_ttl
  before update of message_ttl_seconds on public.conversations
  for each row execute function public.conversations_guard_message_ttl();

create or replace function public.set_conversation_message_ttl(p_conversation uuid, p_seconds integer)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_type text;
  v_old integer;
  v_admin boolean;
begin
  if v_uid is null then raise exception 'not authenticated' using errcode = '42501'; end if;
  if p_seconds is not null and p_seconds not in (86400, 604800, 7776000) then
    raise exception 'message_ttl_invalid' using errcode = '22023';
  end if;

  select c.conversation_type, c.message_ttl_seconds into v_type, v_old
    from public.conversations c where c.id = p_conversation;
  select cp.is_admin into v_admin
    from public.conversation_participants cp
   where cp.conversation_id = p_conversation and cp.user_id = v_uid;

  if not found or v_type is null then
    raise exception 'not a participant' using errcode = '42501';
  end if;
  if v_type = 'system' then
    raise exception 'message_ttl_not_allowed' using errcode = '42501';
  end if;
  if v_type = 'group' and not coalesce(v_admin, false) then
    raise exception 'message_ttl_admin_only' using errcode = '42501';
  end if;
  if v_old is not distinct from p_seconds then return; end if;

  perform set_config('app.message_ttl_rpc', 'on', true);
  update public.conversations set message_ttl_seconds = p_seconds where id = p_conversation;
  perform set_config('app.message_ttl_rpc', '', true);

  insert into public.messages (conversation_id, sender_id, content, message_type, metadata)
  values (p_conversation, v_uid, '', 'system',
          jsonb_build_object('kind', 'message_ttl', 'seconds', p_seconds));
end;
$$;

revoke all on function public.set_conversation_message_ttl(uuid, integer) from public, anon;
grant execute on function public.set_conversation_message_ttl(uuid, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- Purge.
-- ---------------------------------------------------------------------------
create or replace function public.purge_expired_messages(p_limit integer default 1000)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_deleted integer;
  v_convs uuid[];
begin
  with gone as (
    delete from public.messages m
     where m.id in (
       select id from public.messages
        where expires_at <= now()
        order by expires_at
        limit greatest(1, least(coalesce(p_limit, 1000), 5000))
     )
    returning m.conversation_id
  )
  select count(*), array_agg(distinct conversation_id) into v_deleted, v_convs from gone;

  -- The FK set last_message_id to NULL at the end of the delete; point it at
  -- the newest surviving message. A separate statement, because a CTE beside
  -- the delete would still see the old value.
  if v_deleted > 0 then
    update public.conversations c
       set last_message_id = (
             select m.id from public.messages m
              where m.conversation_id = c.id
                and (m.expires_at is null or m.expires_at > now())
              order by m.created_at desc limit 1)
     where c.id = any(v_convs)
       and c.last_message_id is null;
  end if;

  return jsonb_build_object('deleted', v_deleted);
end;
$$;

revoke all on function public.purge_expired_messages(integer) from public, anon, authenticated;

insert into public.admin_automations
  (name, slug, action, enabled, trigger, schedule, conditions, managed_by, description, auto_pause_threshold)
values (
  'Disappearing messages purge', 'purge_expired_messages',
  jsonb_build_object('type', 'cron', 'command', 'SELECT public.purge_expired_messages(1000)', 'jobname', 'purge_expired_messages'),
  true, '{"type":"schedule"}'::jsonb, '*/5 * * * *', '[]'::jsonb, 'system',
  'Every 5 minutes: hard-deletes messages whose disappearing-message timer has run out (messages.expires_at), ciphertext and reactions included. Expired rows are already hidden by the SELECT policy; this removes them.',
  3
)
on conflict (slug) do nothing;

select cron.schedule('purge_expired_messages', '*/5 * * * *', 'SELECT public.purge_expired_messages(1000)');

-- ---------------------------------------------------------------------------
-- Postconditions.
-- ---------------------------------------------------------------------------
do $verify$
declare
  v_conv uuid;
  v_member uuid;
  v_msg uuid;
  v_exp timestamptz;
begin
  if has_function_privilege('anon', 'public.set_conversation_message_ttl(uuid,integer)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.purge_expired_messages(integer)', 'EXECUTE') then
    raise exception 'P1 failed: function grants too wide';
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'messages'
                  and policyname = 'Enhanced message privacy' and qual like '%expires_at%') then
    raise exception 'P2 failed: SELECT policy does not hide expired messages';
  end if;
  if not exists (select 1 from cron.job where jobname = 'purge_expired_messages') then
    raise exception 'P3 failed: purge cron missing';
  end if;

  -- Behaviour probe on a real direct thread, rolled back.
  select c.id, cp.user_id into v_conv, v_member
    from public.conversations c
    join public.conversation_participants cp on cp.conversation_id = c.id
   where c.conversation_type = 'direct'
   limit 1;
  if v_conv is null then return; end if;

  begin
    begin
      update public.conversations set message_ttl_seconds = 86400 where id = v_conv;
      raise exception 'P4 failed: direct UPDATE of the timer was allowed';
    exception when insufficient_privilege then null;
    end;

    perform set_config('request.jwt.claims', json_build_object('sub', v_member)::text, true);
    perform public.set_conversation_message_ttl(v_conv, 86400);

    select id, expires_at into v_msg, v_exp from public.messages
     where conversation_id = v_conv and message_type = 'system'
       and metadata->>'kind' = 'message_ttl'
     order by created_at desc limit 1;
    if v_exp is null or v_exp < now() + interval '23 hours' then
      raise exception 'P5 failed: system notice not stamped with the timer (%)', v_exp;
    end if;

    update public.messages set expires_at = now() - interval '1 second' where id = v_msg;
    if (select expires_at from public.messages where id = v_msg) <> v_exp then
      raise exception 'P6 failed: an edit moved expires_at';
    end if;

    if (public.purge_expired_messages(10)->>'deleted') is null then
      raise exception 'P7 failed: purge returned no count';
    end if;

    raise exception using errcode = 'QGOK0', message = 'probe done';
  exception when sqlstate 'QGOK0' then null;
  end;
  perform set_config('request.jwt.claims', '{}', true);
end
$verify$;
