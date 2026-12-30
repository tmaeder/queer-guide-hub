-- Consent-aware couple and wing graph, 48-hour mixers, and Patch Vest ledger.

create table if not exists public.couple_links (
  id uuid primary key default gen_random_uuid(),
  user_a_id uuid not null references auth.users(id) on delete cascade,
  user_b_id uuid not null references auth.users(id) on delete cascade,
  requester_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check(status in('pending','accepted','declined','revoked')),
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(user_a_id,user_b_id),
  check(user_a_id<user_b_id),
  check(requester_id in(user_a_id,user_b_id))
);

create table if not exists public.couple_link_members (
  couple_link_id uuid not null references public.couple_links(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  joint_discovery_enabled boolean not null default false,
  discovery_mode text not null default 'solo_only' check(discovery_mode in('solo_only','joint_only','both')),
  updated_at timestamptz not null default now(),
  primary key(couple_link_id,user_id)
);

create table if not exists public.dating_discovery_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  accept_couple_profiles boolean not null default false,
  updated_at timestamptz not null default now()
);

create table if not exists public.wing_pairs (
  id uuid primary key default gen_random_uuid(),
  principal_id uuid not null references auth.users(id) on delete cascade,
  wing_id uuid not null references auth.users(id) on delete cascade,
  requester_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check(status in('pending','accepted','declined','revoked')),
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(principal_id,wing_id),
  check(principal_id<>wing_id),
  check(requester_id in(principal_id,wing_id))
);

create table if not exists public.wing_recommendations (
  id uuid primary key default gen_random_uuid(),
  wing_pair_id uuid not null references public.wing_pairs(id) on delete cascade,
  wing_id uuid not null references auth.users(id) on delete cascade,
  principal_id uuid not null references auth.users(id) on delete cascade,
  candidate_id uuid not null references auth.users(id) on delete cascade,
  note text check(note is null or char_length(note)<=500),
  status text not null default 'pending' check(status in('pending','viewed','dismissed','expired')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check(principal_id<>candidate_id)
);
create unique index if not exists wing_recommendations_active_unique
  on public.wing_recommendations(wing_pair_id,candidate_id) where status in('pending','viewed');

alter table public.couple_links enable row level security;
alter table public.couple_link_members enable row level security;
alter table public.dating_discovery_preferences enable row level security;
alter table public.wing_pairs enable row level security;
alter table public.wing_recommendations enable row level security;
create policy couple_links_members_read on public.couple_links for select to authenticated
  using((select auth.uid()) in(user_a_id,user_b_id));
create policy couple_members_members_read on public.couple_link_members for select to authenticated
  using(exists(select 1 from public.couple_links cl where cl.id=couple_link_members.couple_link_id and (select auth.uid()) in(cl.user_a_id,cl.user_b_id)));
create policy dating_preferences_self on public.dating_discovery_preferences for all to authenticated
  using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));
create policy wing_pairs_members_read on public.wing_pairs for select to authenticated
  using((select auth.uid()) in(principal_id,wing_id));
create policy wing_recommendations_members_read on public.wing_recommendations for select to authenticated
  using((select auth.uid()) in(principal_id,wing_id));
revoke all on public.couple_links,public.couple_link_members,public.wing_pairs,public.wing_recommendations from anon,authenticated;
grant select on public.couple_links,public.couple_link_members,public.wing_pairs,public.wing_recommendations to authenticated;
grant select,insert,update on public.dating_discovery_preferences to authenticated;
grant all on public.couple_links,public.couple_link_members,public.dating_discovery_preferences,public.wing_pairs,public.wing_recommendations to service_role;

create or replace function public.couple_link_request(p_partner_id uuid,p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_uid uuid:=auth.uid(); v_a uuid; v_b uuid; v_link public.couple_links; v_cached jsonb; v_result jsonb;
begin
  v_cached:=public.social_receipt_get('couple_link_request',p_idempotency_key); if v_cached is not null then return v_cached; end if;
  if not public.social_feature_enabled('couple_links') then return public.social_result_error('FEATURE_DISABLED','Couple links are unavailable'); end if;
  if v_uid is null or p_partner_id is null or v_uid=p_partner_id then return public.social_result_error('CONSENT_REQUIRED','A different partner is required'); end if;
  if public.is_blocked(v_uid,p_partner_id) then return public.social_result_error('BLOCKED_PAIR','This pair cannot be linked'); end if;
  v_a:=least(v_uid,p_partner_id); v_b:=greatest(v_uid,p_partner_id);
  insert into public.couple_links(user_a_id,user_b_id,requester_id) values(v_a,v_b,v_uid)
  on conflict(user_a_id,user_b_id) do update set requester_id=v_uid,status='pending',accepted_at=null,revoked_at=null,updated_at=now()
  returning * into v_link;
  insert into public.couple_link_members(couple_link_id,user_id) values(v_link.id,v_a),(v_link.id,v_b)
  on conflict(couple_link_id,user_id) do nothing;
  v_result:=public.social_result_ok(to_jsonb(v_link)); return public.social_receipt_put('couple_link_request',p_idempotency_key,v_result);
end $$;

create or replace function public.couple_link_respond(p_link_id uuid,p_accept boolean,p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_uid uuid:=auth.uid(); v_link public.couple_links; v_cached jsonb; v_result jsonb;
begin
  v_cached:=public.social_receipt_get('couple_link_respond',p_idempotency_key); if v_cached is not null then return v_cached; end if;
  if not public.social_feature_enabled('couple_links') then return public.social_result_error('FEATURE_DISABLED','Couple links are unavailable'); end if;
  select * into v_link from public.couple_links where id=p_link_id for update;
  if not found or v_uid not in(v_link.user_a_id,v_link.user_b_id) or v_uid=v_link.requester_id then return public.social_result_error('CONSENT_REQUIRED','Only the invited partner may respond'); end if;
  if v_link.status<>'pending' then return public.social_result_error('STALE_VERSION','Request already resolved'); end if;
  if public.is_blocked(v_link.user_a_id,v_link.user_b_id) then return public.social_result_error('BLOCKED_PAIR','This pair cannot be linked'); end if;
  update public.couple_links set status=case when p_accept then 'accepted' else 'declined' end,
    accepted_at=case when p_accept then now() else null end,updated_at=now() where id=p_link_id returning * into v_link;
  v_result:=public.social_result_ok(to_jsonb(v_link)); return public.social_receipt_put('couple_link_respond',p_idempotency_key,v_result);
end $$;

create or replace function public.couple_link_revoke(p_link_id uuid,p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_uid uuid:=auth.uid(); v_link public.couple_links; v_cached jsonb; v_result jsonb;
begin
  v_cached:=public.social_receipt_get('couple_link_revoke',p_idempotency_key); if v_cached is not null then return v_cached; end if;
  update public.couple_links set status='revoked',revoked_at=now(),updated_at=now()
  where id=p_link_id and v_uid in(user_a_id,user_b_id) and status<>'revoked' returning * into v_link;
  if not found then return public.social_result_error('CONSENT_REQUIRED','Active link membership required'); end if;
  update public.couple_link_members set joint_discovery_enabled=false,updated_at=now() where couple_link_id=p_link_id;
  v_result:=public.social_result_ok(to_jsonb(v_link)); return public.social_receipt_put('couple_link_revoke',p_idempotency_key,v_result);
end $$;

create or replace function public.couple_set_discovery_mode(p_link_id uuid,p_mode text,p_joint_enabled boolean,p_accept_couples boolean,p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_uid uuid:=auth.uid(); v_cached jsonb; v_result jsonb;
begin
  v_cached:=public.social_receipt_get('couple_set_discovery_mode',p_idempotency_key); if v_cached is not null then return v_cached; end if;
  if not public.social_feature_enabled('couple_links') then return public.social_result_error('FEATURE_DISABLED','Couple links are unavailable'); end if;
  if p_mode not in('solo_only','joint_only','both') then return public.social_result_error('INVALID_MODE','Unknown discovery mode'); end if;
  if not exists(select 1 from public.couple_links where id=p_link_id and status='accepted' and revoked_at is null and v_uid in(user_a_id,user_b_id)) then
    return public.social_result_error('CONSENT_REQUIRED','Accepted couple link required'); end if;
  update public.couple_link_members set discovery_mode=p_mode,joint_discovery_enabled=p_joint_enabled,updated_at=now()
    where couple_link_id=p_link_id and user_id=v_uid;
  insert into public.dating_discovery_preferences(user_id,accept_couple_profiles,updated_at)
    values(v_uid,p_accept_couples,now()) on conflict(user_id) do update set accept_couple_profiles=excluded.accept_couple_profiles,updated_at=now();
  v_result:=public.social_result_ok(jsonb_build_object('link_id',p_link_id,'mode',p_mode,'joint_discovery_enabled',p_joint_enabled,'accept_couple_profiles',p_accept_couples));
  return public.social_receipt_put('couple_set_discovery_mode',p_idempotency_key,v_result);
end $$;

create or replace function public.wing_pair_request(p_principal_id uuid,p_wing_id uuid,p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_uid uuid:=auth.uid(); v_pair public.wing_pairs; v_cached jsonb; v_result jsonb;
begin
  v_cached:=public.social_receipt_get('wing_pair_request',p_idempotency_key); if v_cached is not null then return v_cached; end if;
  if not public.social_feature_enabled('wing_queer') then return public.social_result_error('FEATURE_DISABLED','Wing-Queer is unavailable'); end if;
  if v_uid is null or v_uid not in(p_principal_id,p_wing_id) or p_principal_id=p_wing_id then return public.social_result_error('CONSENT_REQUIRED','Both roles and direct participation are required'); end if;
  if public.is_blocked(p_principal_id,p_wing_id) then return public.social_result_error('BLOCKED_PAIR','This pair cannot be linked'); end if;
  insert into public.wing_pairs(principal_id,wing_id,requester_id) values(p_principal_id,p_wing_id,v_uid)
  on conflict(principal_id,wing_id) do update set requester_id=v_uid,status='pending',accepted_at=null,revoked_at=null,updated_at=now()
  returning * into v_pair;
  v_result:=public.social_result_ok(to_jsonb(v_pair)); return public.social_receipt_put('wing_pair_request',p_idempotency_key,v_result);
end $$;

create or replace function public.wing_pair_respond(p_pair_id uuid,p_accept boolean,p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_uid uuid:=auth.uid(); v_pair public.wing_pairs; v_cached jsonb; v_result jsonb;
begin
  v_cached:=public.social_receipt_get('wing_pair_respond',p_idempotency_key); if v_cached is not null then return v_cached; end if;
  if not public.social_feature_enabled('wing_queer') then return public.social_result_error('FEATURE_DISABLED','Wing-Queer is unavailable'); end if;
  select * into v_pair from public.wing_pairs where id=p_pair_id for update;
  if not found or v_uid not in(v_pair.principal_id,v_pair.wing_id) or v_uid=v_pair.requester_id then return public.social_result_error('CONSENT_REQUIRED','Only the invited person may respond'); end if;
  if v_pair.status<>'pending' then return public.social_result_error('STALE_VERSION','Request already resolved'); end if;
  update public.wing_pairs set status=case when p_accept then 'accepted' else 'declined' end,accepted_at=case when p_accept then now() else null end,updated_at=now()
    where id=p_pair_id returning * into v_pair;
  v_result:=public.social_result_ok(to_jsonb(v_pair)); return public.social_receipt_put('wing_pair_respond',p_idempotency_key,v_result);
end $$;

create or replace function public.wing_pair_revoke(p_pair_id uuid,p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_uid uuid:=auth.uid(); v_pair public.wing_pairs; v_cached jsonb; v_result jsonb;
begin
  v_cached:=public.social_receipt_get('wing_pair_revoke',p_idempotency_key); if v_cached is not null then return v_cached; end if;
  update public.wing_pairs set status='revoked',revoked_at=now(),updated_at=now()
    where id=p_pair_id and v_uid in(principal_id,wing_id) and status<>'revoked' returning * into v_pair;
  if not found then return public.social_result_error('CONSENT_REQUIRED','Active wing pair required'); end if;
  update public.wing_recommendations set status='expired',updated_at=now() where wing_pair_id=p_pair_id and status in('pending','viewed');
  v_result:=public.social_result_ok(to_jsonb(v_pair)); return public.social_receipt_put('wing_pair_revoke',p_idempotency_key,v_result);
end $$;

create or replace function public.wing_recommend_candidate(p_pair_id uuid,p_candidate_id uuid,p_note text,p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_uid uuid:=auth.uid(); v_pair public.wing_pairs; v_rec public.wing_recommendations; v_cached jsonb; v_result jsonb;
begin
  v_cached:=public.social_receipt_get('wing_recommend_candidate',p_idempotency_key); if v_cached is not null then return v_cached; end if;
  if not public.social_feature_enabled('wing_queer') then return public.social_result_error('FEATURE_DISABLED','Wing-Queer is unavailable'); end if;
  select * into v_pair from public.wing_pairs where id=p_pair_id and status='accepted' and revoked_at is null;
  if not found or v_pair.wing_id<>v_uid then return public.social_result_error('CONSENT_REQUIRED','Accepted wing delegation required'); end if;
  if public.is_blocked(v_pair.principal_id,p_candidate_id) or public.is_blocked(v_uid,p_candidate_id) then return public.social_result_error('BLOCKED_PAIR','Candidate is unavailable'); end if;
  if p_candidate_id=v_uid or not dating_private.solo_ok(v_pair.principal_id,p_candidate_id) or not public.is_intimate_eligible_uid(v_pair.principal_id) or not public.is_intimate_eligible_uid(p_candidate_id) then return public.social_result_error('CONSENT_REQUIRED','Candidate is unavailable'); end if;
  insert into public.wing_recommendations(wing_pair_id,wing_id,principal_id,candidate_id,note)
  values(p_pair_id,v_uid,v_pair.principal_id,p_candidate_id,nullif(btrim(p_note),'')) returning * into v_rec;
  v_result:=public.social_result_ok(to_jsonb(v_rec)); return public.social_receipt_put('wing_recommend_candidate',p_idempotency_key,v_result);
exception when unique_violation then return public.social_result_error('STALE_VERSION','Candidate already recommended');
end $$;

-- Mixers --------------------------------------------------------------------
create table if not exists public.mixer_rooms (
  id uuid primary key default gen_random_uuid(),
  city_id uuid references public.cities(id) on delete cascade,
  event_id uuid references public.events(id) on delete cascade,
  community_group_id uuid references public.community_groups(id) on delete cascade,
  conversation_id uuid not null unique references public.conversations(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  title text not null,
  status text not null default 'scheduled' check(status in('scheduled','open','closed','cancelled')),
  capacity int not null default 50 check(capacity between 2 and 500),
  minimum_age smallint check(minimum_age is null or minimum_age between 18 and 99),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  created_at timestamptz not null default now(),
  closed_at timestamptz,
  check(num_nonnulls(city_id,event_id,community_group_id)=1),
  check(ends_at=starts_at+interval '48 hours')
);
create index if not exists mixer_rooms_active_node_idx on public.mixer_rooms(status,ends_at,city_id,event_id,community_group_id);

create table if not exists public.mixer_memberships (
  mixer_room_id uuid not null references public.mixer_rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check(role in('member','moderator','host')),
  joined_at timestamptz not null default now(),
  left_at timestamptz,
  primary key(mixer_room_id,user_id)
);
create index if not exists mixer_memberships_active_idx on public.mixer_memberships(mixer_room_id) where left_at is null;

create table if not exists public.mixer_audit_events (
  id bigint generated always as identity primary key,
  mixer_room_id uuid not null references public.mixer_rooms(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  subject_id uuid references auth.users(id) on delete set null,
  event_type text not null check(event_type in('join','leave','dm_open','removal','report','close')),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists mixer_audit_events_room_idx on public.mixer_audit_events(mixer_room_id,created_at);
alter table public.mixer_rooms enable row level security;
alter table public.mixer_memberships enable row level security;
alter table public.mixer_audit_events enable row level security;
create or replace function public.is_active_mixer_member(p_room_id uuid,p_user_id uuid)
returns boolean language sql stable security definer set search_path=public,pg_temp as $$
  select exists(select 1 from public.mixer_memberships where mixer_room_id=p_room_id and user_id=p_user_id and left_at is null)
$$;
revoke all on function public.is_active_mixer_member(uuid,uuid) from public,anon;
grant execute on function public.is_active_mixer_member(uuid,uuid) to authenticated,service_role;
create policy mixer_rooms_member_read on public.mixer_rooms for select to authenticated using (
  status='scheduled' or public.is_active_mixer_member(id,(select auth.uid()))
);
create policy mixer_memberships_member_read on public.mixer_memberships for select to authenticated using (
  user_id=(select auth.uid()) or public.is_active_mixer_member(mixer_room_id,(select auth.uid()))
);
create policy mixer_audit_self_read on public.mixer_audit_events for select to authenticated using (actor_id=(select auth.uid()) or subject_id=(select auth.uid()));
revoke all on public.mixer_rooms,public.mixer_memberships,public.mixer_audit_events from anon,authenticated;
grant select on public.mixer_rooms,public.mixer_memberships,public.mixer_audit_events to authenticated;
grant all on public.mixer_rooms,public.mixer_memberships,public.mixer_audit_events to service_role;

create or replace function public.mixer_create(p_title text,p_city_id uuid,p_event_id uuid,p_group_id uuid,p_capacity int,p_minimum_age int,p_starts_at timestamptz,p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_uid uuid:=auth.uid(); v_conv uuid; v_room public.mixer_rooms; v_cached jsonb; v_result jsonb;
begin
  v_cached:=public.social_receipt_get('mixer_create',p_idempotency_key); if v_cached is not null then return v_cached; end if;
  if not public.social_feature_enabled('mixers') then return public.social_result_error('FEATURE_DISABLED','Mixers are unavailable'); end if;
  if num_nonnulls(p_city_id,p_event_id,p_group_id)<>1 then return public.social_result_error('CONSENT_REQUIRED','Choose exactly one mixer node'); end if;
  if p_group_id is not null and not exists(select 1 from public.group_memberships where group_id=p_group_id and user_id=v_uid and role in('admin','moderator')) then
    return public.social_result_error('CONSENT_REQUIRED','Group moderation role required'); end if;
  if p_event_id is not null and not exists(select 1 from public.events where id=p_event_id and created_by=v_uid) then
    return public.social_result_error('CONSENT_REQUIRED','Event ownership required'); end if;
  if p_city_id is not null and not public.has_role_jwt('admin'::public.app_role) then return public.social_result_error('CONSENT_REQUIRED','City mixers require moderation'); end if;
  insert into public.conversations(conversation_type,participants_count,title) values('group',1,btrim(p_title)) returning id into v_conv;
  insert into public.conversation_participants(conversation_id,user_id,is_admin) values(v_conv,v_uid,true);
  insert into public.mixer_rooms(city_id,event_id,community_group_id,conversation_id,created_by,title,status,capacity,minimum_age,starts_at,ends_at)
  values(p_city_id,p_event_id,p_group_id,v_conv,v_uid,btrim(p_title),case when p_starts_at<=now() then 'open' else 'scheduled' end,coalesce(p_capacity,50),p_minimum_age,p_starts_at,p_starts_at+interval '48 hours') returning * into v_room;
  insert into public.mixer_memberships(mixer_room_id,user_id,role) values(v_room.id,v_uid,'host');
  v_result:=public.social_result_ok(to_jsonb(v_room)); return public.social_receipt_put('mixer_create',p_idempotency_key,v_result);
end $$;

create or replace function public.mixer_join(p_room_id uuid,p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_uid uuid:=auth.uid(); v_room public.mixer_rooms; v_count int; v_dob date; v_cached jsonb; v_result jsonb;
begin
  v_cached:=public.social_receipt_get('mixer_join',p_idempotency_key); if v_cached is not null then return v_cached; end if;
  if not public.social_feature_enabled('mixers') then return public.social_result_error('FEATURE_DISABLED','Mixers are unavailable'); end if;
  update public.mixer_rooms set status='open'
    where id=p_room_id and status='scheduled' and starts_at<=now() and ends_at>now();
  select * into v_room from public.mixer_rooms where id=p_room_id for update;
  if not found or v_room.status<>'open' or v_room.starts_at>now() or v_room.ends_at<=now() then return public.social_result_error('ROOM_CLOSED','Mixer is not open'); end if;
  if not coalesce((select moderation_status='approved' from public.profiles where user_id=v_uid),false) then return public.social_result_error('CONSENT_REQUIRED','Account is not eligible'); end if;
  if exists(select 1 from public.mixer_memberships mm where mm.mixer_room_id=p_room_id and mm.left_at is null and public.is_blocked(v_uid,mm.user_id)) then return public.social_result_error('BLOCKED_PAIR','A block prevents joining this room'); end if;
  if v_room.event_id is not null and not exists(select 1 from public.event_attendees where event_id=v_room.event_id and user_id=v_uid) then return public.social_result_error('CONSENT_REQUIRED','Event RSVP required'); end if;
  if v_room.community_group_id is not null and not exists(select 1 from public.group_memberships where group_id=v_room.community_group_id and user_id=v_uid) then return public.social_result_error('CONSENT_REQUIRED','Group membership required'); end if;
  if v_room.city_id is not null and not exists(select 1 from public.user_presence_location where user_id=v_uid and city_id=v_room.city_id and expires_at>now()) then return public.social_result_error('CONSENT_REQUIRED','Current city presence required'); end if;
  select date_of_birth into v_dob from public.profiles where user_id=v_uid;
  if v_room.minimum_age is not null and (v_dob is null or extract(year from age(current_date,v_dob))<v_room.minimum_age) then return public.social_result_error('CONSENT_REQUIRED','Age requirement not met'); end if;
  select count(*) into v_count from public.mixer_memberships where mixer_room_id=p_room_id and left_at is null;
  if v_count>=v_room.capacity then return public.social_result_error('CAPACITY_REACHED','Mixer is full',true); end if;
  insert into public.mixer_memberships(mixer_room_id,user_id,role) values(p_room_id,v_uid,'member')
  on conflict(mixer_room_id,user_id) do update set left_at=null,joined_at=now();
  insert into public.conversation_participants(conversation_id,user_id,is_admin) values(v_room.conversation_id,v_uid,false)
  on conflict(conversation_id,user_id) do nothing;
  update public.conversations set participants_count=(select count(*) from public.mixer_memberships where mixer_room_id=p_room_id and left_at is null) where id=v_room.conversation_id;
  insert into public.mixer_audit_events(mixer_room_id,actor_id,event_type) values(p_room_id,v_uid,'join');
  v_result:=public.social_result_ok(jsonb_build_object('room_id',p_room_id,'conversation_id',v_room.conversation_id,'ends_at',v_room.ends_at));
  return public.social_receipt_put('mixer_join',p_idempotency_key,v_result);
end $$;

create or replace function public.mixer_leave(p_room_id uuid,p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_uid uuid:=auth.uid(); v_room public.mixer_rooms; v_cached jsonb; v_result jsonb;
begin
  v_cached:=public.social_receipt_get('mixer_leave',p_idempotency_key); if v_cached is not null then return v_cached; end if;
  select * into v_room from public.mixer_rooms where id=p_room_id;
  update public.mixer_memberships set left_at=now() where mixer_room_id=p_room_id and user_id=v_uid and left_at is null;
  if not found then return public.social_result_error('NOT_PARTICIPANT','Active mixer membership required'); end if;
  delete from public.conversation_participants where conversation_id=v_room.conversation_id and user_id=v_uid;
  insert into public.mixer_audit_events(mixer_room_id,actor_id,event_type) values(p_room_id,v_uid,'leave');
  v_result:=public.social_result_ok(jsonb_build_object('room_id',p_room_id,'left_at',now())); return public.social_receipt_put('mixer_leave',p_idempotency_key,v_result);
end $$;

create or replace function public.mixer_open_dm(p_room_id uuid,p_other_user_id uuid,p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_uid uuid:=auth.uid(); v_room public.mixer_rooms; v_conv uuid; v_cached jsonb; v_result jsonb;
begin
  v_cached:=public.social_receipt_get('mixer_open_dm',p_idempotency_key); if v_cached is not null then return v_cached; end if;
  if not public.social_feature_enabled('mixers') then return public.social_result_error('FEATURE_DISABLED','Mixers are unavailable'); end if;
  select * into v_room from public.mixer_rooms where id=p_room_id;
  if not found or v_room.status<>'open' or v_room.ends_at<=now() then return public.social_result_error('ROOM_CLOSED','Mixer is closed'); end if;
  if not exists(select 1 from public.mixer_memberships where mixer_room_id=p_room_id and user_id=v_uid and left_at is null)
     or not exists(select 1 from public.mixer_memberships where mixer_room_id=p_room_id and user_id=p_other_user_id and left_at is null) then
    return public.social_result_error('NOT_PARTICIPANT','Both people must be active mixer members'); end if;
  if public.is_blocked(v_uid,p_other_user_id) then return public.social_result_error('BLOCKED_PAIR','Direct message unavailable'); end if;
  if (select count(*) from public.mixer_audit_events where actor_id=v_uid and event_type='dm_open' and created_at>now()-interval '1 hour')>=5 then
    return public.social_result_error('RATE_LIMITED','Try again later',true); end if;
  v_conv:=public.ensure_conversation_between(v_uid,p_other_user_id,'direct');
  insert into public.mixer_audit_events(mixer_room_id,actor_id,subject_id,event_type,metadata)
    values(p_room_id,v_uid,p_other_user_id,'dm_open',jsonb_build_object('conversation_id',v_conv));
  v_result:=public.social_result_ok(jsonb_build_object('conversation_id',v_conv)); return public.social_receipt_put('mixer_open_dm',p_idempotency_key,v_result);
end $$;

create or replace function public.mixer_close(p_room_id uuid,p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_uid uuid:=auth.uid(); v_room public.mixer_rooms; v_cached jsonb; v_result jsonb;
begin
  v_cached:=public.social_receipt_get('mixer_close',p_idempotency_key); if v_cached is not null then return v_cached; end if;
  update public.mixer_rooms set status='closed',closed_at=now() where id=p_room_id and status in('scheduled','open')
    and (created_by=v_uid or exists(select 1 from public.mixer_memberships where mixer_room_id=p_room_id and user_id=v_uid and role in('host','moderator')))
    returning * into v_room;
  if not found then return public.social_result_error('CONSENT_REQUIRED','Host or moderator role required'); end if;
  update public.conversation_media set revoked_at=now(),delete_after=now()+interval '7 days' where conversation_id=v_room.conversation_id and revoked_at is null;
  insert into public.mixer_audit_events(mixer_room_id,actor_id,event_type) values(p_room_id,v_uid,'close');
  v_result:=public.social_result_ok(to_jsonb(v_room)); return public.social_receipt_put('mixer_close',p_idempotency_key,v_result);
end $$;

-- Patch Vest ----------------------------------------------------------------
create table if not exists public.patch_catalog (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  description text not null,
  artwork_ref text not null,
  verification_class text not null check(verification_class in('server_action','moderator','verified_org')),
  default_visibility text not null default 'private' check(default_visibility in('private','connections','public')),
  lifecycle text not null default 'active' check(lifecycle in('draft','active','retired')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.patch_award_rules (
  patch_id uuid not null references public.patch_catalog(id) on delete cascade,
  activity_type text not null,
  requires_verified_source boolean not null default true,
  primary key(patch_id,activity_type)
);
create table if not exists public.user_patch_awards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  patch_id uuid not null references public.patch_catalog(id) on delete cascade,
  source_activity_id bigint references public.user_activity_events(id) on delete set null,
  verifier_id uuid references auth.users(id) on delete set null,
  evidence jsonb not null default '{}'::jsonb,
  dedupe_key text not null,
  awarded_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid references auth.users(id) on delete set null,
  revocation_reason text,
  unique(user_id,patch_id,dedupe_key)
);
create table if not exists public.user_patch_layout (
  user_id uuid not null references auth.users(id) on delete cascade,
  patch_id uuid not null references public.patch_catalog(id) on delete cascade,
  position int not null default 0 check(position>=0),
  pinned boolean not null default false,
  visibility text not null default 'private' check(visibility in('private','connections','public')),
  updated_at timestamptz not null default now(),
  primary key(user_id,patch_id), unique(user_id,position)
);
insert into public.patch_catalog(slug,name,description,artwork_ref,verification_class,default_visibility) values
  ('verified-check-in','Been There','Awarded for a server-confirmed community check-in.','patches/verified-check-in.svg','server_action','connections'),
  ('mutual-aid','Mutual Aid','Awarded for an accepted mutual-aid contribution.','patches/mutual-aid.svg','server_action','connections'),
  ('community-builder','Community Builder','Awarded after a moderator attestation.','patches/community-builder.svg','moderator','connections'),
  ('verified-organization','Verified Organization','Awarded after a verified-organization workflow.','patches/verified-organization.svg','verified_org','public')
on conflict(slug) do nothing;
insert into public.patch_award_rules(patch_id,activity_type)
select id,'event.checkin_verified' from public.patch_catalog where slug='verified-check-in'
union all select id,'contribution.mutual_aid_accepted' from public.patch_catalog where slug='mutual-aid'
union all select id,'community.moderator_attested' from public.patch_catalog where slug='community-builder'
union all select id,'organization.workflow_completed' from public.patch_catalog where slug='verified-organization'
on conflict(patch_id,activity_type) do nothing;
alter table public.patch_catalog enable row level security;
alter table public.patch_award_rules enable row level security;
alter table public.user_patch_awards enable row level security;
alter table public.user_patch_layout enable row level security;
create policy patch_catalog_active_read on public.patch_catalog for select to authenticated using(lifecycle='active');
create policy patch_awards_visible on public.user_patch_awards for select to authenticated using(
  user_id=(select auth.uid()) or (revoked_at is null and exists(select 1 from public.user_patch_layout l where l.user_id=user_patch_awards.user_id and l.patch_id=user_patch_awards.patch_id and l.visibility='public'))
);
create policy patch_layout_visible on public.user_patch_layout for select to authenticated using(user_id=(select auth.uid()) or visibility='public');
create policy patch_layout_owner_write on public.user_patch_layout for all to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));
revoke all on public.patch_catalog,public.patch_award_rules,public.user_patch_awards,public.user_patch_layout from anon;
grant select on public.patch_catalog,public.user_patch_awards,public.user_patch_layout to authenticated;
grant all on public.patch_catalog,public.patch_award_rules,public.user_patch_awards,public.user_patch_layout to service_role;

create or replace function public.patch_layout_set(p_patch_id uuid,p_position int,p_pinned boolean,p_visibility text,p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_uid uuid:=auth.uid(); v_cached jsonb; v_result jsonb; v_layout public.user_patch_layout;
begin
  v_cached:=public.social_receipt_get('patch_layout_set',p_idempotency_key); if v_cached is not null then return v_cached; end if;
  if not public.social_feature_enabled('patch_vest') then return public.social_result_error('FEATURE_DISABLED','Patch Vest is unavailable'); end if;
  if p_position<0 or p_visibility not in('private','connections','public') then return public.social_result_error('CONSENT_REQUIRED','Invalid patch layout'); end if;
  if not exists(select 1 from public.user_patch_awards where user_id=v_uid and patch_id=p_patch_id and revoked_at is null) then
    return public.social_result_error('CONSENT_REQUIRED','An active patch award is required'); end if;
  update public.user_patch_layout set position=(select coalesce(max(position),0)+1 from public.user_patch_layout where user_id=v_uid),updated_at=now()
    where user_id=v_uid and position=p_position and patch_id<>p_patch_id;
  insert into public.user_patch_layout(user_id,patch_id,position,pinned,visibility)
  values(v_uid,p_patch_id,p_position,p_pinned,p_visibility)
  on conflict(user_id,patch_id) do update set position=excluded.position,pinned=excluded.pinned,visibility=excluded.visibility,updated_at=now()
  returning * into v_layout;
  v_result:=public.social_result_ok(to_jsonb(v_layout)); return public.social_receipt_put('patch_layout_set',p_idempotency_key,v_result);
end $$;
revoke all on function public.patch_layout_set(uuid,int,boolean,text,text) from public,anon;
grant execute on function public.patch_layout_set(uuid,int,boolean,text,text) to authenticated;

create or replace function public.award_patches_from_verified_activity()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if not public.social_feature_enabled('patch_vest') then return new; end if;
  if new.event_type not in('venue.checkin_verified','event.checkin_verified','contribution.submission_accepted','contribution.mutual_aid_accepted','community.moderator_attested','organization.workflow_completed') then return new; end if;
  if coalesce(new.metadata->>'verified','false')<>'true' and new.event_type not in('contribution.submission_accepted','community.moderator_attested') then return new; end if;
  insert into public.user_patch_awards(user_id,patch_id,source_activity_id,evidence,dedupe_key)
  select new.user_id,r.patch_id,new.id,new.metadata,'activity:'||new.id::text
  from public.patch_award_rules r join public.patch_catalog p on p.id=r.patch_id and p.lifecycle='active'
  where r.activity_type=new.event_type
  on conflict(user_id,patch_id,dedupe_key) do nothing;
  insert into public.user_patch_layout(user_id,patch_id,position,pinned,visibility)
  select new.user_id,a.patch_id,
    coalesce((select max(l.position)+1 from public.user_patch_layout l where l.user_id=new.user_id),0)
      + row_number() over(order by a.awarded_at,a.patch_id)::int-1,
    false,p.default_visibility
  from public.user_patch_awards a join public.patch_catalog p on p.id=a.patch_id
  where a.user_id=new.user_id and a.source_activity_id=new.id and a.revoked_at is null
  on conflict(user_id,patch_id) do nothing;
  return new;
end $$;
drop trigger if exists user_activity_award_patches on public.user_activity_events;
create trigger user_activity_award_patches after insert on public.user_activity_events
for each row execute function public.award_patches_from_verified_activity();

do $$ begin alter publication supabase_realtime add table public.couple_links; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.wing_recommendations; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.mixer_rooms; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.mixer_memberships; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.mixer_audit_events; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.user_patch_awards; exception when duplicate_object then null; end $$;

do $$
declare fn text;
begin
  foreach fn in array array[
    'couple_link_request(uuid,text)','couple_link_respond(uuid,boolean,text)','couple_link_revoke(uuid,text)',
    'couple_set_discovery_mode(uuid,text,boolean,boolean,text)','wing_pair_request(uuid,uuid,text)',
    'wing_pair_respond(uuid,boolean,text)','wing_pair_revoke(uuid,text)','wing_recommend_candidate(uuid,uuid,text,text)',
    'mixer_create(text,uuid,uuid,uuid,int,int,timestamptz,text)','mixer_join(uuid,text)','mixer_leave(uuid,text)',
    'mixer_open_dm(uuid,uuid,text)','mixer_close(uuid,text)'
  ] loop execute format('revoke all on function public.%s from public, anon',fn); execute format('grant execute on function public.%s to authenticated',fn); end loop;
end $$;
