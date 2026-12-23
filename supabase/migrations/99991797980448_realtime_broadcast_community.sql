-- Realtime: community feed and comments move from postgres_changes to
-- Broadcast (fifth family; topic 'user:' and broadcast_row come from
-- 99991797972375).
--
-- The subscribers only invalidate queries, so nothing here carries row data
-- except to the row's owner:
--  * 'community' (anon + authenticated may join, nobody may send): data-free
--    pings for public posts, comments (readable by everyone but the blocked)
--    and comment likes (public read).
--  * 'user:<author>': posts that are not public, and post_likes, which RLS
--    shows only to the liker. Followers of a followers-only post no longer get
--    a live refresh; that is narrower, never wider, than table RLS.

create or replace function api_private.broadcast_community_ping()
returns trigger
language plpgsql
security definer
set search_path to ''
as $fn$
declare
  v_row jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  v_topic text := 'community';
begin
  if tg_table_name = 'community_posts'
     and coalesce(v_row ->> 'visibility', '') <> 'public'
     and coalesce(case when tg_op = 'UPDATE' then to_jsonb(old) ->> 'visibility' end, '') <> 'public' then
    if v_row ->> 'user_id' is null then
      return null;
    end if;
    v_topic := 'user:' || (v_row ->> 'user_id');
  end if;
  begin
    perform realtime.send(jsonb_build_object('type', tg_op), tg_table_name, v_topic, true);
  exception when others then
    -- Live refresh is a hint; it must never fail the write it describes.
    raise warning 'broadcast_community_ping % failed: %', tg_table_name, sqlerrm;
  end;
  return null;
end
$fn$;

revoke all on function api_private.broadcast_community_ping() from public, anon, authenticated;

do $triggers$
declare
  t text;
begin
  foreach t in array array['community_posts', 'post_comments', 'comment_likes'] loop
    execute format('drop trigger if exists trg_broadcast_community on public.%I', t);
    execute format(
      'create trigger trg_broadcast_community after insert or update or delete on public.%I '
      || 'for each row execute function api_private.broadcast_community_ping()', t);
  end loop;
end
$triggers$;

drop trigger if exists trg_broadcast_user on public.post_likes;
create trigger trg_broadcast_user after insert or update or delete on public.post_likes
  for each row execute function api_private.broadcast_row('user', 'user_id');

-- Receive only. With no INSERT policy for this topic, clients cannot send on it.
drop policy if exists "community topic: everyone receives" on realtime.messages;
create policy "community topic: everyone receives"
  on realtime.messages
  for select
  to anon, authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and realtime.topic() = 'community'
  );

do $verify$
declare
  v_n int;
begin
  select count(*) into v_n from pg_trigger where tgname = 'trg_broadcast_community' and not tgisinternal;
  if v_n <> 3 then
    raise exception 'P1 failed: expected 3 trg_broadcast_community triggers, found %', v_n;
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'trg_broadcast_user'
                  and tgrelid = 'public.post_likes'::regclass) then
    raise exception 'P2 failed: post_likes trigger missing';
  end if;
  if not exists (select 1 from pg_policy where polrelid = 'realtime.messages'::regclass
                  and polname = 'community topic: everyone receives') then
    raise exception 'P3 failed: community topic policy missing';
  end if;
end
$verify$;
