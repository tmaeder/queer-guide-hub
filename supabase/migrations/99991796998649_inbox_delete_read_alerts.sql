-- Members can delete alerts they have read: one at a time, or all read alerts
-- at once.
--
-- The alerts lens of get_inbox_feed has four sources, and "delete" means a
-- different thing for each:
--   notif_<id>    public.notifications row       -> DELETE the row
--   group_<id>    public.group_notifications row -> DELETE the row
--   like_<id>     derived from post_likes         -> hide it (inbox_dismissed_items)
--   comment_<id>  derived from post_comments      -> hide it (inbox_dismissed_items)
-- Likes and comments are not stored as notifications; deleting the like or the
-- comment itself would delete someone else's content, so they are hidden
-- per member instead.
--
-- Only READ alerts can be deleted, and the rule lives here, not in the client:
--   notifications       read = true
--   group_notifications read_at is not null
--   likes / comments    created_at <= profiles.post_engagement_seen_at
-- An unread alert raises 22023, so a stale client cannot delete something the
-- member has not seen.
--
-- `sos` is never deleted, singly or in bulk. It is the safety-class alert
-- (see 20260911150000_mark_all_alerts_read_spares_safety): it cannot be swept
-- by "mark all read", and the same holds for "delete read".
--
-- Side effect worth knowing: email_comment_sources.community_notification_id
-- and .group_notification_id cascade on delete, so deleting a read comment
-- notification also drops its email source row. A read notification has been
-- seen in the app, so a pending email about it is redundant.
--
-- Unread counts are not patched: only read items can be hidden, and the counts
-- only count unread ones.

create table if not exists public.inbox_dismissed_items (
  user_id uuid not null references auth.users(id) on delete cascade,
  item_id text not null check (item_id ~ '^(like|comment)_[0-9a-f-]{36}$'),
  created_at timestamptz not null default now(),
  primary key (user_id, item_id)
);

alter table public.inbox_dismissed_items enable row level security;

drop policy if exists "Members read their dismissed inbox items" on public.inbox_dismissed_items;
create policy "Members read their dismissed inbox items" on public.inbox_dismissed_items
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "Members delete their dismissed inbox items" on public.inbox_dismissed_items;
create policy "Members delete their dismissed inbox items" on public.inbox_dismissed_items
  for delete to authenticated using (user_id = (select auth.uid()));

-- Writes go through the RPCs below, which check that the item is read.
revoke all on public.inbox_dismissed_items from public, anon, authenticated;
grant select, delete on public.inbox_dismissed_items to authenticated;

create or replace function public.delete_inbox_alert(p_item text)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
  v_seen timestamptz;
  v_n int := 0;
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  begin
    if p_item like 'notif\_%' escape '\' or p_item like 'group\_%' escape '\' then
      v_id := substring(p_item from 7)::uuid;
    elsif p_item like 'like\_%' escape '\' then
      v_id := substring(p_item from 6)::uuid;
    elsif p_item like 'comment\_%' escape '\' then
      v_id := substring(p_item from 9)::uuid;
    else
      raise exception 'unsupported inbox alert id' using errcode = '22023';
    end if;
  exception when invalid_text_representation then
    raise exception 'invalid inbox alert id' using errcode = '22023';
  end;

  if p_item like 'notif\_%' escape '\' then
    delete from public.notifications
     where id = v_id and user_id = v_uid and read and type <> 'sos';
    get diagnostics v_n = row_count;
  elsif p_item like 'group\_%' escape '\' then
    delete from public.group_notifications
     where id = v_id and user_id = v_uid and read_at is not null;
    get diagnostics v_n = row_count;
  else
    select post_engagement_seen_at into v_seen from public.profiles where user_id = v_uid;
    if p_item like 'like\_%' escape '\' then
      insert into public.inbox_dismissed_items (user_id, item_id)
      select v_uid, p_item
        from public.post_likes pl
        join public.community_posts cp on cp.id = pl.post_id
       where pl.id = v_id and cp.user_id = v_uid and pl.created_at <= v_seen
      on conflict do nothing;
    else
      insert into public.inbox_dismissed_items (user_id, item_id)
      select v_uid, p_item
        from public.post_comments pco
        join public.community_posts cp on cp.id = pco.post_id
       where pco.id = v_id and cp.user_id = v_uid and pco.created_at <= v_seen
      on conflict do nothing;
    end if;
    get diagnostics v_n = row_count;
    if v_n = 0 and exists (
      select 1 from public.inbox_dismissed_items where user_id = v_uid and item_id = p_item
    ) then
      v_n := 1; -- already hidden: idempotent
    end if;
  end if;

  if v_n = 0 then
    raise exception 'alert not found or not read' using errcode = '22023';
  end if;
end
$function$;

create or replace function public.delete_read_alerts()
returns integer
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_uid uuid := auth.uid();
  v_seen timestamptz;
  v_n int;
  v_total int := 0;
begin
  if v_uid is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;

  -- dm/message rows are chats, not alerts; the alerts lens never shows them.
  delete from public.notifications
   where user_id = v_uid and read and type not in ('sos', 'dm', 'message');
  get diagnostics v_n = row_count;
  v_total := v_total + v_n;

  delete from public.group_notifications
   where user_id = v_uid and read_at is not null;
  get diagnostics v_n = row_count;
  v_total := v_total + v_n;

  select post_engagement_seen_at into v_seen from public.profiles where user_id = v_uid;
  if v_seen is not null then
    insert into public.inbox_dismissed_items (user_id, item_id)
    select v_uid, 'like_' || pl.id::text
      from public.post_likes pl
      join public.community_posts cp on cp.id = pl.post_id
     where cp.user_id = v_uid and pl.user_id <> v_uid and pl.created_at <= v_seen
    on conflict do nothing;
    get diagnostics v_n = row_count;
    v_total := v_total + v_n;

    insert into public.inbox_dismissed_items (user_id, item_id)
    select v_uid, 'comment_' || pco.id::text
      from public.post_comments pco
      join public.community_posts cp on cp.id = pco.post_id
     where cp.user_id = v_uid and pco.user_id <> v_uid and pco.created_at <= v_seen
    on conflict do nothing;
    get diagnostics v_n = row_count;
    v_total := v_total + v_n;
  end if;

  return v_total;
end
$function$;

revoke all on function public.delete_inbox_alert(text) from public, anon;
revoke all on function public.delete_read_alerts() from public, anon;
grant execute on function public.delete_inbox_alert(text) to authenticated;
grant execute on function public.delete_read_alerts() to authenticated;

-- Hide dismissed likes and comments in the feed. Same exactly-once anchor
-- patch as 99991795544154, whose patched text these anchors are.
do $patch$
declare
  r record;
  v_code text;
  v_src text;
  v_n int;
begin
  for r in
    select * from (values
      ('api_private.get_inbox_feed(uuid,timestamptz,text,text,integer)',
       E'AND pl.user_id <> p_user AND (SELECT likes FROM prefs)',
       E'AND pl.user_id <> p_user AND (SELECT likes FROM prefs)\n      AND NOT EXISTS (SELECT 1 FROM public.inbox_dismissed_items dis WHERE dis.user_id = p_user AND dis.item_id = ''like_'' || pl.id::text)'),
      ('api_private.get_inbox_feed(uuid,timestamptz,text,text,integer)',
       E'AND pco.user_id <> p_user AND (SELECT comments FROM prefs)',
       E'AND pco.user_id <> p_user AND (SELECT comments FROM prefs)\n      AND NOT EXISTS (SELECT 1 FROM public.inbox_dismissed_items dis WHERE dis.user_id = p_user AND dis.item_id = ''comment_'' || pco.id::text)')
    ) t(fn, v_from, v_to)
  loop
    v_code := regexp_replace(pg_get_functiondef(r.fn::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
    v_n := (length(v_code) - length(replace(v_code, r.v_from, ''))) / length(r.v_from);
    if v_n = 1 and position(r.v_to in v_code) > 0 then
      raise notice '%: already patched', r.fn;
      continue;
    end if;
    if v_n <> 1 then
      raise exception '%: expected 1 anchor, found %', r.fn, v_n;
    end if;

    v_src := pg_get_functiondef(r.fn::regprocedure);
    if (length(v_src) - length(replace(v_src, r.v_from, ''))) / length(r.v_from) <> 1 then
      raise exception '%: anchor also appears in a comment', r.fn;
    end if;
    execute replace(v_src, r.v_from, r.v_to);
  end loop;
end
$patch$;

do $verify$
declare
  v_feed text := regexp_replace(pg_get_functiondef('api_private.get_inbox_feed(uuid,timestamptz,text,text,integer)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
begin
  if position('dis.item_id = ''like_'' || pl.id::text' in v_feed) = 0 then
    raise exception 'get_inbox_feed does not hide dismissed likes';
  end if;
  if position('dis.item_id = ''comment_'' || pco.id::text' in v_feed) = 0 then
    raise exception 'get_inbox_feed does not hide dismissed comments';
  end if;
  if has_table_privilege('anon', 'public.inbox_dismissed_items', 'select') then
    raise exception 'anon can read inbox_dismissed_items';
  end if;
  if has_table_privilege('authenticated', 'public.inbox_dismissed_items', 'insert') then
    raise exception 'authenticated can insert into inbox_dismissed_items directly';
  end if;
  if has_function_privilege('anon', 'public.delete_inbox_alert(text)', 'execute')
     or has_function_privilege('anon', 'public.delete_read_alerts()', 'execute') then
    raise exception 'anon can call the delete-alert RPCs';
  end if;
end
$verify$;
