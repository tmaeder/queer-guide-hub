-- Match (dating) chats start with disappearing messages on: 7 days.
--
-- Dating threads hold the most outing-sensitive text on the platform (who
-- someone is meeting, where, what they are into), and a member whose phone is
-- seized or whose account is taken over exposes every match they ever had. A
-- timer that is off by default protects nobody who did not already know to
-- look for it. Either participant can change or turn it off at any time
-- (set_conversation_message_ttl), and the chat says so on first open.
--
-- Only NEW match threads, and only when the creator did not choose a value:
-- an existing thread's timer is the participants' decision and is not moved.
-- Direct, group and system threads are unchanged.
--
-- A BEFORE INSERT trigger rather than a column default because the default
-- depends on conversation_type, and because every creation path
-- (ensure_conversation_between, the intimate dating engine) inserts the row
-- itself. The update guard (trg_conversations_guard_message_ttl) is BEFORE
-- UPDATE only, so this does not trip it.

create or replace function public.conversations_default_match_ttl()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if NEW.conversation_type = 'match' and NEW.message_ttl_seconds is null then
    NEW.message_ttl_seconds := 604800;
  end if;
  return NEW;
end;
$$;

drop trigger if exists trg_conversations_default_match_ttl on public.conversations;
create trigger trg_conversations_default_match_ttl
  before insert on public.conversations
  for each row execute function public.conversations_default_match_ttl();

do $verify$
begin
  if not exists (select 1 from pg_trigger
                  where tgname = 'trg_conversations_default_match_ttl'
                    and tgrelid = 'public.conversations'::regclass
                    and not tgisinternal) then
    raise exception 'P1 failed: default-timer trigger not attached';
  end if;
  -- 604800 must stay one of the values the column accepts.
  if not exists (select 1 from pg_constraint
                  where conrelid = 'public.conversations'::regclass and contype = 'c'
                    and pg_get_constraintdef(oid) like '%604800%') then
    raise exception 'P2 failed: 604800 is not an accepted message_ttl_seconds value';
  end if;
end
$verify$;
