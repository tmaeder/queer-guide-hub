-- Friend-request notifications: point at the Friends page, never pile up,
-- and disappear once the request is answered or withdrawn.
--
-- Measured before this migration:
--   * action_url was '/hub/contacts', which the router redirects to /messages,
--     so tapping "X sent you a friend request" opened the inbox, not the
--     request (the one live friend_request notification pointed there).
--   * a withdrawn request left its "sent you a friend request" notification
--     behind, unread and pointing at nothing; withdraw + resend stacked a new
--     one each time (a cheap notification-spam loop against one person).
--   * accepting or declining left the request notification unread, so the
--     badge kept counting a request that no longer existed.

create or replace function public.on_user_relationship_changed()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_name text;
begin
  -- A request stops being open when it is withdrawn/unfriended (DELETE) or
  -- answered (status moves off 'pending'): its notification goes with it.
  if (tg_op = 'DELETE' and old.relationship_type = 'friend')
     or (tg_op = 'UPDATE' and new.relationship_type = 'friend'
         and old.status = 'pending' and new.status <> 'pending') then
    delete from public.notifications
     where type = 'friend_request'
       and user_id = old.target_user_id
       and related_id = old.user_id;
  end if;

  if tg_op = 'DELETE' then return old; end if;
  if new.relationship_type <> 'friend' then return new; end if;

  if tg_op = 'INSERT' and new.status = 'pending' then
    -- Never more than one open request notification per sender.
    delete from public.notifications
     where type = 'friend_request'
       and user_id = new.target_user_id
       and related_id = new.user_id;
    select display_name into v_name from public.profiles where user_id = new.user_id;
    insert into public.notifications (user_id, type, title, content, action_url, related_id, read)
    values (new.target_user_id, 'friend_request',
            coalesce(v_name, 'Someone') || ' sent you a friend request', '',
            '/hub/friends?tab=requests', new.user_id, false);

  elsif tg_op = 'UPDATE' and new.status = 'accepted' and coalesce(old.status, '') <> 'accepted' then
    select display_name into v_name from public.profiles where user_id = new.target_user_id;
    insert into public.notifications (user_id, type, title, content, action_url, related_id, read)
    values (new.user_id, 'friend_accepted',
            coalesce(v_name, 'Someone') || ' accepted your friend request', '',
            '/user/' || new.target_user_id::text, new.target_user_id, false);
    -- Land both users in a chat, exactly like a match.
    perform public.ensure_conversation_between(new.user_id, new.target_user_id, 'direct');
  end if;

  return new;
end
$$;

drop trigger if exists user_relationships_notify on public.user_relationships;
create trigger user_relationships_notify
  after insert or update or delete on public.user_relationships
  for each row execute function public.on_user_relationship_changed();

-- Repoint notifications already delivered.
update public.notifications set action_url = '/hub/friends?tab=requests'
 where type = 'friend_request' and action_url = '/hub/contacts';
update public.notifications set action_url = '/user/' || related_id::text
 where type = 'friend_accepted' and action_url = '/hub/contacts' and related_id is not null;

-- Drop request notifications whose request is no longer open.
delete from public.notifications n
 where n.type = 'friend_request'
   and not exists (
     select 1 from public.user_relationships r
      where r.relationship_type = 'friend' and r.status = 'pending'
        and r.user_id = n.related_id and r.target_user_id = n.user_id);

do $verify$
begin
  if exists (select 1 from public.notifications
              where type in ('friend_request', 'friend_accepted') and action_url = '/hub/contacts') then
    raise exception 'friend notifications still point at /hub/contacts';
  end if;
  if not exists (select 1 from pg_trigger
                  where tgname = 'user_relationships_notify'
                    and tgtype & 8 = 8) then  -- TRIGGER_TYPE_DELETE
    raise exception 'user_relationships_notify does not fire on DELETE';
  end if;
end $verify$;
