-- conversations.participants_count was written once, at INSERT, and never
-- maintained. A group chat is created by tg_group_create_chat_conversation()
-- with participants_count = 0 and its members are added afterwards by
-- tg_group_membership_sync_conversation(), so every group created since
-- 20260711100000 showed "0 members" in the chat header (measured
-- 2026-12-10: "Gleis 9 3/4" stored 0 with 2 participants, "LimoncelloBoys"
-- 0 with 3). The seeded July groups drifted the other way (stored 13-23,
-- actual 0-1), and three direct chats store 2 with 1 participant left.
-- 13 of 28 conversations disagreed with their own participant rows.
--
-- Fix: keep the column in step with conversation_participants via an AFTER
-- INSERT OR DELETE trigger, and backfill it once from the real rows.

create or replace function public.tg_conversation_participants_count()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_conv uuid := coalesce(new.conversation_id, old.conversation_id);
begin
  update public.conversations c
     set participants_count = (
           select count(*)::int
             from public.conversation_participants cp
            where cp.conversation_id = v_conv
         )
   where c.id = v_conv;
  return null;
end
$$;

revoke execute on function public.tg_conversation_participants_count() from public, anon, authenticated;

drop trigger if exists trg_conversation_participants_count on public.conversation_participants;
create trigger trg_conversation_participants_count
  after insert or delete on public.conversation_participants
  for each row execute function public.tg_conversation_participants_count();

-- One-shot backfill from the real participant rows.
update public.conversations c
   set participants_count = p.n
  from (
    select c2.id, (select count(*)::int from public.conversation_participants cp where cp.conversation_id = c2.id) as n
      from public.conversations c2
  ) p
 where p.id = c.id
   and c.participants_count is distinct from p.n;

-- Postcondition: no conversation disagrees with its own participant rows,
-- and the trigger is attached.
do $verify$
declare
  v_bad int;
  v_total int;
begin
  select count(*) into v_total from public.conversations;
  select count(*) into v_bad
    from public.conversations c
   where c.participants_count is distinct from
         (select count(*)::int from public.conversation_participants cp where cp.conversation_id = c.id);
  if v_bad <> 0 then
    raise exception 'participants_count backfill failed: % of % conversations still disagree', v_bad, v_total;
  end if;
  if not exists (
    select 1 from pg_trigger
     where tgname = 'trg_conversation_participants_count'
       and tgrelid = 'public.conversation_participants'::regclass
       and not tgisinternal
  ) then
    raise exception 'trg_conversation_participants_count is not attached';
  end if;
end
$verify$;
