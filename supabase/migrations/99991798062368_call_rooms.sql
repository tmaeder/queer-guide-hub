-- 99991798062368_call_rooms
--
-- Video calls for groups and trips run on Cloudflare RealtimeKit. Each group
-- or trip gets one long-lived RealtimeKit meeting; this table maps the group
-- or trip to that meeting's id. Only the `call-join` edge function reads or
-- writes it (service role), after checking that the caller is a member, so no
-- client role gets any privilege.

create table if not exists public.call_rooms (
  context_type text not null check (context_type in ('group', 'trip')),
  context_id uuid not null,
  meeting_id text not null,
  created_at timestamptz not null default now(),
  primary key (context_type, context_id)
);

alter table public.call_rooms enable row level security;

revoke all on table public.call_rooms from public, anon, authenticated;
grant select, insert on table public.call_rooms to service_role;

comment on table public.call_rooms is
  'Maps a group or trip to its Cloudflare RealtimeKit meeting. Written only by the call-join edge function after a membership check.';
