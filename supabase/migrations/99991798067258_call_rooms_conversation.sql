-- 1:1 video calls in direct and match conversations. The call-join edge
-- function checks that the caller is one of the two participants and that
-- neither has blocked the other before it writes a 'conversation' room.

alter table public.call_rooms drop constraint if exists call_rooms_context_type_check;
alter table public.call_rooms
  add constraint call_rooms_context_type_check
  check (context_type in ('group', 'trip', 'conversation'));
