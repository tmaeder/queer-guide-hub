-- Messages: delete a whole conversation, or a single message, for yourself.
--
-- Deleting here never removes a row someone else can see. The other person
-- keeps their copy, and a reported conversation keeps its evidence. Deleting
-- a message for everyone already exists (messages.deleted_at, own messages
-- only, set by the client) and is unchanged.
--
-- 1. conversation_participants.cleared_at: a per-member watermark. Messages
--    created at or before it are not loaded for that member, and the
--    conversation leaves their inbox until a newer message arrives. The client
--    sets it together with last_read_at, so a cleared conversation is not
--    unread and the badge counts need no change.
-- 2. message_hidden: one row per member per message they deleted for
--    themselves. Readable and writable by that member only, and only for a
--    message in a conversation they take part in.
-- 3. get_inbox_feed: drop a conversation whose newest message is not newer
--    than the caller's cleared_at. Patched from the live definition with an
--    exactly-once anchor (same pattern as 99991796998649), not restated.

alter table public.conversation_participants
  add column if not exists cleared_at timestamptz;

comment on column public.conversation_participants.cleared_at is
  'Per-member "delete conversation" watermark. Messages created at or before it are hidden for this member only.';

create table if not exists public.message_hidden (
  user_id uuid not null references auth.users(id) on delete cascade,
  message_id uuid not null references public.messages(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  hidden_at timestamptz not null default now(),
  primary key (user_id, message_id)
);

create index if not exists message_hidden_user_conversation_idx
  on public.message_hidden (user_id, conversation_id);

comment on table public.message_hidden is
  'Messages a member deleted for themselves. Other participants still see them.';

alter table public.message_hidden enable row level security;

drop policy if exists "Members read their hidden messages" on public.message_hidden;
create policy "Members read their hidden messages" on public.message_hidden
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists "Members hide messages in their conversations" on public.message_hidden;
create policy "Members hide messages in their conversations" on public.message_hidden
  for insert to authenticated with check (
    user_id = (select auth.uid())
    and exists (
      select 1
        from public.messages m
        join public.conversation_participants cp
          on cp.conversation_id = m.conversation_id
       where m.id = message_hidden.message_id
         and m.conversation_id = message_hidden.conversation_id
         and cp.user_id = (select auth.uid())
    )
  );

drop policy if exists "Members unhide their messages" on public.message_hidden;
create policy "Members unhide their messages" on public.message_hidden
  for delete to authenticated using (user_id = (select auth.uid()));

revoke all on public.message_hidden from public, anon, authenticated;
grant select, insert, delete on public.message_hidden to authenticated;

-- Hide cleared conversations in the inbox feed. The anchor is matched as a
-- regex with flexible whitespace, so a reformatted body still patches, and it
-- must match exactly once.
do $patch$
declare
  v_fn text := 'api_private.get_inbox_feed(uuid,timestamptz,text,text,integer)';
  v_re text := 'WHERE cp\.user_id = p_user(\s+)AND COALESCE\(cp\.is_archived, false\) = false';
  v_marker text := 'cp.cleared_at IS NULL OR c.last_message_at > cp.cleared_at';
  v_src text := pg_get_functiondef(v_fn::regprocedure);
  -- Decisions read the body without comments, so a comment quoting the marker
  -- or the anchor cannot fake "already patched" or a second match.
  v_code text := regexp_replace(pg_get_functiondef(v_fn::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
  v_n int;
begin
  if position(v_marker in v_code) > 0 then
    raise notice '%: already patched', v_fn;
    return;
  end if;
  v_n := regexp_count(v_code, v_re);
  if v_n <> 1 then
    raise exception '%: chat anchor matched % times, expected 1', v_fn, v_n;
  end if;
  -- The replace runs on the full body; make sure no comment carries the anchor too.
  if regexp_count(v_src, v_re) <> 1 then
    raise exception '%: chat anchor also appears in a comment', v_fn;
  end if;
  execute regexp_replace(
    v_src,
    v_re,
    'WHERE cp.user_id = p_user\1AND COALESCE(cp.is_archived, false) = false\1AND (' || v_marker || ')'
  );
end
$patch$;

do $verify$
declare
  v_feed text := regexp_replace(
    pg_get_functiondef('api_private.get_inbox_feed(uuid,timestamptz,text,text,integer)'::regprocedure),
    '--[^' || chr(10) || ']*', '', 'g');
begin
  if not exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'conversation_participants'
       and column_name = 'cleared_at'
  ) then
    raise exception 'conversation_participants.cleared_at missing';
  end if;
  if position('cp.cleared_at IS NULL OR c.last_message_at > cp.cleared_at' in v_feed) = 0 then
    raise exception 'get_inbox_feed does not hide cleared conversations';
  end if;
  if has_table_privilege('anon', 'public.message_hidden', 'select')
     or has_table_privilege('anon', 'public.message_hidden', 'insert') then
    raise exception 'anon can reach message_hidden';
  end if;
  if has_table_privilege('authenticated', 'public.message_hidden', 'update') then
    raise exception 'authenticated can update message_hidden';
  end if;
  if (select count(*) from pg_policies
       where schemaname = 'public' and tablename = 'message_hidden') <> 3 then
    raise exception 'message_hidden must carry exactly 3 policies';
  end if;
end
$verify$;
