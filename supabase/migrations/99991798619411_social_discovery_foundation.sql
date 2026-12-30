-- Queer social discovery: shared safety foundation + Pass the Playlist.
-- Additive by design. Existing conversations/media remain readable and no
-- feature can write until its server-side flag is enabled.

create table if not exists public.social_feature_flags (
  feature_key text primary key,
  enabled boolean not null default false,
  kill_switch boolean not null default false,
  audience text not null default 'off' check (audience in ('off','staff','beta','public')),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);

insert into public.social_feature_flags (feature_key) values
  ('playlist'), ('couple_links'), ('wing_queer'), ('patch_vest'), ('mixers'), ('travel_shield')
on conflict (feature_key) do nothing;

alter table public.social_feature_flags enable row level security;
drop policy if exists social_feature_flags_read on public.social_feature_flags;
create policy social_feature_flags_read on public.social_feature_flags
  for select to authenticated using (true);
revoke all on public.social_feature_flags from anon, authenticated;
grant select on public.social_feature_flags to authenticated;
grant all on public.social_feature_flags to service_role;

create or replace function public.social_feature_enabled(p_feature text)
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$
  select coalesce((select enabled and not kill_switch and case audience
    when 'public' then true when 'beta' then auth.uid() is not null
    when 'staff' then public.has_role_jwt('admin'::public.app_role)
                       or public.has_role_jwt('moderator'::public.app_role)
                       or public.has_role_jwt('editor'::public.app_role)
    else false end
    from public.social_feature_flags where feature_key = p_feature), false)
$$;
revoke all on function public.social_feature_enabled(text) from public, anon;
grant execute on function public.social_feature_enabled(text) to authenticated, service_role;
create or replace function public.social_feature_snapshot()
returns table(feature_key text,enabled boolean) language sql stable security definer set search_path=public,pg_temp as $$
  select f.feature_key,public.social_feature_enabled(f.feature_key) from public.social_feature_flags f order by f.feature_key
$$;
revoke all on function public.social_feature_snapshot() from public,anon;
grant execute on function public.social_feature_snapshot() to authenticated;

-- One canonical bridge between auth/public ids and intimate profile ids.
create or replace function public.profile_id_for_uid(p_user_id uuid)
returns uuid language sql stable security definer set search_path = public, pg_temp
as $$ select id from public.profiles where user_id = p_user_id limit 1 $$;

create or replace function public.profile_uid_for_id(p_profile_id uuid)
returns uuid language sql stable security definer set search_path = public, pg_temp
as $$ select user_id from public.profiles where id = p_profile_id limit 1 $$;

create or replace function public.is_intimate_eligible_uid(p_user_id uuid)
returns boolean language sql stable security definer set search_path = public, pg_temp
as $$ select dating_private.discoverable(p_user_id) $$;

revoke all on function public.profile_id_for_uid(uuid) from public, anon;
revoke all on function public.profile_uid_for_id(uuid) from public, anon;
revoke all on function public.is_intimate_eligible_uid(uuid) from public, anon;
grant execute on function public.profile_id_for_uid(uuid) to authenticated, service_role;
grant execute on function public.profile_uid_for_id(uuid) to authenticated, service_role;
grant execute on function public.is_intimate_eligible_uid(uuid) to authenticated, service_role;

revoke insert,delete on public.intimate_likes,public.intimate_passes from authenticated;

create or replace function public.intimate_report(p_target_user_id uuid,p_reason text,p_details text,p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_reporter uuid:=public.profile_id_for_uid(auth.uid()); v_target uuid:=public.profile_id_for_uid(p_target_user_id); v_id uuid; v_cached jsonb; v_result jsonb;
begin
  v_cached:=public.social_receipt_get('intimate_report',p_idempotency_key); if v_cached is not null then return v_cached; end if;
  if v_reporter is null or v_target is null or v_reporter=v_target or coalesce(btrim(p_reason),'')='' then
    return public.social_result_error('CONSENT_REQUIRED','A target and reason are required'); end if;
  insert into public.intimate_reports(reporter_id,target_id,reason,details)
  values(v_reporter,v_target,btrim(p_reason),nullif(btrim(p_details),'')) returning id into v_id;
  v_result:=public.social_result_ok(jsonb_build_object('report_id',v_id));
  return public.social_receipt_put('intimate_report',p_idempotency_key,v_result);
end $$;
revoke all on function public.intimate_report(uuid,text,text,text) from public,anon;
grant execute on function public.intimate_report(uuid,text,text,text) to authenticated;

create table if not exists public.social_mutation_receipts (
  actor_id uuid not null references auth.users(id) on delete cascade,
  operation text not null,
  idempotency_key text not null,
  response jsonb not null,
  created_at timestamptz not null default now(),
  primary key (actor_id, operation, idempotency_key),
  check (char_length(idempotency_key) between 8 and 200)
);
alter table public.social_mutation_receipts enable row level security;
drop policy if exists social_mutation_receipts_self on public.social_mutation_receipts;
create policy social_mutation_receipts_self on public.social_mutation_receipts
  for select to authenticated using (actor_id = (select auth.uid()));
revoke all on public.social_mutation_receipts from anon, authenticated;
grant select on public.social_mutation_receipts to authenticated;
grant all on public.social_mutation_receipts to service_role;

create or replace function public.social_result_ok(p_data jsonb default '{}'::jsonb)
returns jsonb language sql immutable
as $$ select jsonb_build_object('ok', true, 'data', coalesce(p_data, '{}'::jsonb), 'error', null) $$;

create or replace function public.social_result_error(p_code text, p_message text, p_retryable boolean default false)
returns jsonb language sql immutable
as $$
  select jsonb_build_object('ok', false, 'data', null,
    'error', jsonb_build_object('code', p_code, 'message', p_message, 'retryable', p_retryable))
$$;

create or replace function public.social_receipt_get(p_operation text, p_key text)
returns jsonb language plpgsql volatile security definer set search_path = public, pg_temp
as $$
declare v_response jsonb;
begin
  if auth.uid() is null then return public.social_result_error('UNAUTHENTICATED','Sign in required'); end if;
  if p_key is null or char_length(p_key) not between 8 and 200 then
    return public.social_result_error('INVALID_IDEMPOTENCY_KEY','Idempotency key must be 8-200 characters');
  end if;
  perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||':'||p_operation||':'||p_key,0));
  select response into v_response from public.social_mutation_receipts
  where actor_id=auth.uid() and operation=p_operation and idempotency_key=p_key;
  return v_response;
end
$$;

create or replace function public.social_receipt_put(p_operation text, p_key text, p_response jsonb)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then return public.social_result_error('UNAUTHENTICATED','Sign in required'); end if;
  if p_key is null or char_length(p_key) not between 8 and 200 then
    return public.social_result_error('INVALID_IDEMPOTENCY_KEY','Idempotency key must be 8-200 characters');
  end if;
  insert into public.social_mutation_receipts(actor_id, operation, idempotency_key, response)
  values (auth.uid(), p_operation, p_key, p_response)
  on conflict (actor_id, operation, idempotency_key) do nothing;
  return (select response from public.social_mutation_receipts
          where actor_id = auth.uid() and operation = p_operation and idempotency_key = p_key);
end $$;

revoke all on function public.social_result_ok(jsonb) from public, anon;
revoke all on function public.social_result_error(text,text,boolean) from public, anon;
revoke all on function public.social_receipt_get(text,text) from public, anon;
revoke all on function public.social_receipt_put(text,text,jsonb) from public, anon;
grant execute on function public.social_result_ok(jsonb) to authenticated, service_role;
grant execute on function public.social_result_error(text,text,boolean) to authenticated, service_role;
grant execute on function public.social_receipt_get(text,text) to authenticated, service_role;
grant execute on function public.social_receipt_put(text,text,jsonb) to authenticated, service_role;

-- Central write authorization. Mixer state is discovered dynamically so this
-- migration can precede the mixer slice without a hard dependency.
create or replace function public.can_message(p_conversation_id uuid, p_user_id uuid)
returns boolean language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
  v_other uuid;
  v_mixer_open boolean := true;
begin
  if p_conversation_id is null or p_user_id is null then return false; end if;
  if not exists (select 1 from public.conversation_participants
                 where conversation_id = p_conversation_id and user_id = p_user_id) then return false; end if;
  if coalesce((select moderation_status = 'approved' from public.profiles where user_id = p_user_id), false) is false then
    return false;
  end if;
  if exists (select 1 from public.intimate_thread_consent
             where conversation_id = p_conversation_id and ended_at is not null) then return false; end if;
  if exists (
    select 1 from public.conversation_participants cp
    where cp.conversation_id = p_conversation_id and cp.user_id <> p_user_id
      and public.is_blocked(p_user_id, cp.user_id)
  ) then return false; end if;
  if to_regclass('public.mixer_rooms') is not null then
    execute 'select not exists (select 1 from public.mixer_rooms where conversation_id = $1 and (status <> ''open'' or ends_at <= now()))'
      into v_mixer_open using p_conversation_id;
  end if;
  return coalesce(v_mixer_open, true);
end $$;
revoke all on function public.can_message(uuid,uuid) from public, anon;
grant execute on function public.can_message(uuid,uuid) to authenticated, service_role;

drop policy if exists "Only conversation participants can send messages" on public.messages;
create policy "Only authorized participants can send messages" on public.messages
  for insert to authenticated with check (
    sender_id = (select auth.uid()) and public.can_message(conversation_id, (select auth.uid()))
  );

create or replace function public.ensure_conversation_between(a_uid uuid, b_uid uuid, p_type text default 'direct')
returns uuid language plpgsql security definer set search_path = public, pg_temp
as $$
declare v_conv uuid;
begin
  if a_uid is null or b_uid is null or a_uid = b_uid then return null; end if;
  if public.is_blocked(a_uid, b_uid) then raise exception using errcode='P0001', message='BLOCKED_PAIR'; end if;
  if not coalesce((select moderation_status='approved' from public.profiles where user_id=a_uid),false)
     or not coalesce((select moderation_status='approved' from public.profiles where user_id=b_uid),false) then
    raise exception using errcode='P0001', message='CONSENT_REQUIRED';
  end if;
  select c.id into v_conv from public.conversations c
  join public.conversation_participants p1 on p1.conversation_id=c.id and p1.user_id=a_uid
  join public.conversation_participants p2 on p2.conversation_id=c.id and p2.user_id=b_uid
  where coalesce(c.conversation_type,'direct')=p_type limit 1;
  if v_conv is not null then return v_conv; end if;
  insert into public.conversations(conversation_type,participants_count,title)
  values(p_type,2,null) returning id into v_conv;
  insert into public.conversation_participants(conversation_id,user_id,joined_at,is_admin)
  values(v_conv,a_uid,now(),false),(v_conv,b_uid,now(),false);
  return v_conv;
end $$;

create or replace function public.get_or_create_direct_conversation(user1_id uuid, user2_id uuid)
returns uuid language plpgsql security definer set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null or (auth.uid() <> user1_id and auth.uid() <> user2_id) then
    raise exception 'cannot create a conversation on behalf of other users';
  end if;
  if public.is_blocked(user1_id,user2_id) then raise exception using errcode='P0001', message='BLOCKED_PAIR'; end if;
  return public.ensure_conversation_between(user1_id,user2_id,'direct');
end $$;
revoke all on function public.ensure_conversation_between(uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.ensure_conversation_between(uuid,uuid,text) to service_role;
revoke all on function public.get_or_create_direct_conversation(uuid,uuid) from public, anon;
grant execute on function public.get_or_create_direct_conversation(uuid,uuid) to authenticated;

-- Private chat media. Existing public URLs are grandfathered and are not moved
-- or deleted by this migration.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('chat-private','chat-private',false,15728640,array['image/jpeg','image/png','image/webp','image/gif','video/mp4'])
on conflict(id) do update set public=false, file_size_limit=excluded.file_size_limit, allowed_mime_types=excluded.allowed_mime_types;

create table if not exists public.conversation_media (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  bucket_id text not null default 'chat-private' check (bucket_id='chat-private'),
  object_path text not null unique,
  media_type text not null default 'image',
  width int, height int,
  expires_at timestamptz,
  revoked_at timestamptz,
  moderation_hold boolean not null default false,
  delete_after timestamptz,
  created_at timestamptz not null default now(),
  check (object_path = owner_id::text || '/' || conversation_id::text || '/' || id::text)
);
create index if not exists conversation_media_cleanup_idx on public.conversation_media(delete_after)
  where delete_after is not null and moderation_hold=false;
alter table public.conversation_media enable row level security;
drop policy if exists conversation_media_participant_read on public.conversation_media;
create policy conversation_media_participant_read on public.conversation_media for select to authenticated using (
  revoked_at is null and (expires_at is null or expires_at > now()) and
  exists(select 1 from public.conversation_participants cp where cp.conversation_id=conversation_media.conversation_id and cp.user_id=(select auth.uid()))
);
drop policy if exists conversation_media_owner_insert on public.conversation_media;
create policy conversation_media_owner_insert on public.conversation_media for insert to authenticated with check (
  owner_id=(select auth.uid()) and public.can_message(conversation_id,(select auth.uid()))
);
revoke all on public.conversation_media from anon;
grant select,insert on public.conversation_media to authenticated;
grant all on public.conversation_media to service_role;

drop policy if exists chat_private_owner_insert on storage.objects;
create policy chat_private_owner_insert on storage.objects for insert to authenticated with check (
  bucket_id='chat-private' and (storage.foldername(name))[1]=(select auth.uid())::text and
  public.can_message(((storage.foldername(name))[2])::uuid,(select auth.uid()))
);
drop policy if exists chat_private_participant_read on storage.objects;
create policy chat_private_participant_read on storage.objects for select to authenticated using (
  bucket_id='chat-private' and exists(select 1 from public.conversation_media cm
    where cm.object_path=name and cm.revoked_at is null and (cm.expires_at is null or cm.expires_at>now())
      and exists(select 1 from public.conversation_participants cp where cp.conversation_id=cm.conversation_id and cp.user_id=(select auth.uid())))
);
drop policy if exists chat_private_owner_delete on storage.objects;
create policy chat_private_owner_delete on storage.objects for delete to authenticated using (
  bucket_id='chat-private' and (storage.foldername(name))[1]=(select auth.uid())::text
);
drop policy if exists block_new_public_chat_media on storage.objects;
create policy block_new_public_chat_media on storage.objects as restrictive for insert to authenticated
  with check(not(bucket_id='user-photos' and name like 'chat-media/%'));

create or replace function public.revoke_closed_conversation_media()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if new.ended_at is not null and old.ended_at is null then
    update public.conversation_media set revoked_at=now(),delete_after=now()+interval '7 days'
    where conversation_id=new.conversation_id and revoked_at is null;
  end if;
  return new;
end $$;
drop trigger if exists intimate_thread_revoke_media on public.intimate_thread_consent;
create trigger intimate_thread_revoke_media after update of ended_at on public.intimate_thread_consent
for each row execute function public.revoke_closed_conversation_media();

create or replace function public.run_social_media_cleanup()
returns void language plpgsql security definer set search_path=public,extensions,pg_temp as $$
declare v_enabled boolean;
begin
  select enabled into v_enabled from public.admin_automations where slug='social_media_cleanup';
  if coalesce(v_enabled,false) is false then return; end if;
  perform public.automation_http_post(
    url:='https://xqeacpakadqfxjxjcewc.supabase.co/functions/v1/social-media-cleanup',
    headers:=jsonb_build_object('Content-Type','application/json','x-internal-secret',(select decrypted_secret from vault.decrypted_secrets where name='internal_invoke_secret')),
    body:='{}'::jsonb,
    timeout_milliseconds:=120000
  );
end $$;
revoke all on function public.run_social_media_cleanup() from public,anon,authenticated;
grant execute on function public.run_social_media_cleanup() to service_role;
insert into public.admin_automation_tracked_callers(fn_name,note)
values('run_social_media_cleanup','Posts through automation_http_post; daily private chat retention cleanup.')
on conflict(fn_name) do update set note=excluded.note;

insert into public.admin_automations(slug,name,description,managed_by,enabled,trigger,conditions,action,schedule)
values('social_media_cleanup','Private chat media cleanup','Deletes revoked private chat objects after the seven-day retention window unless a moderation hold exists.','system',true,
  '{"type":"schedule"}'::jsonb,'[]'::jsonb,'{"type":"run_function","function":"run_social_media_cleanup"}'::jsonb,'17 4 * * *')
on conflict(slug) do update set description=excluded.description,trigger=excluded.trigger,conditions=excluded.conditions,action=excluded.action,schedule=excluded.schedule;
select cron.unschedule('social_media_cleanup') where exists(select 1 from cron.job where jobname='social_media_cleanup');
select cron.schedule('social_media_cleanup','17 4 * * *',$cron$select public.run_social_media_cleanup();$cron$);

-- Pass the Playlist ---------------------------------------------------------
create table if not exists public.playlist_sessions (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null unique references public.conversations(id) on delete cascade,
  inviter_id uuid not null references auth.users(id) on delete cascade,
  invited_user_id uuid not null references auth.users(id) on delete cascade,
  starter_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check(status in ('pending','active','declined','completed','forfeited','cancelled')),
  current_turn_id uuid references auth.users(id) on delete set null,
  current_position smallint not null default 1 check(current_position between 1 and 6),
  turn_deadline timestamptz,
  artifact jsonb,
  version int not null default 1,
  created_at timestamptz not null default now(),
  responded_at timestamptz,
  completed_at timestamptz,
  updated_at timestamptz not null default now(),
  check(inviter_id<>invited_user_id)
);

create table if not exists public.playlist_entries (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.playlist_sessions(id) on delete cascade,
  position smallint not null check(position between 1 and 5),
  submitter_id uuid not null references auth.users(id) on delete cascade,
  title text not null check(char_length(btrim(title)) between 1 and 300),
  artist text not null check(char_length(btrim(artist)) between 1 and 300),
  duration_ms int check(duration_ms is null or duration_ms between 1000 and 86400000),
  artwork_url text,
  provider_refs jsonb not null default '{}'::jsonb,
  provider_available boolean not null default true,
  created_at timestamptz not null default now(),
  unique(session_id,position)
);

create table if not exists public.playlist_actions (
  id bigint generated always as identity primary key,
  session_id uuid not null references public.playlist_sessions(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null check(action in ('invite','accept','decline','submit','skip','forfeit','cancel','complete')),
  position smallint,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists playlist_actions_session_idx on public.playlist_actions(session_id,created_at);

alter table public.playlist_sessions enable row level security;
alter table public.playlist_entries enable row level security;
alter table public.playlist_actions enable row level security;
create policy playlist_sessions_participant_read on public.playlist_sessions for select to authenticated using (
  exists(select 1 from public.conversation_participants cp where cp.conversation_id=playlist_sessions.conversation_id and cp.user_id=(select auth.uid()))
);
create policy playlist_entries_participant_read on public.playlist_entries for select to authenticated using (
  exists(select 1 from public.playlist_sessions ps join public.conversation_participants cp on cp.conversation_id=ps.conversation_id
         where ps.id=playlist_entries.session_id and cp.user_id=(select auth.uid()))
);
create policy playlist_actions_participant_read on public.playlist_actions for select to authenticated using (
  exists(select 1 from public.playlist_sessions ps join public.conversation_participants cp on cp.conversation_id=ps.conversation_id
         where ps.id=playlist_actions.session_id and cp.user_id=(select auth.uid()))
);
revoke all on public.playlist_sessions,public.playlist_entries,public.playlist_actions from anon,authenticated;
grant select on public.playlist_sessions,public.playlist_entries,public.playlist_actions to authenticated;
grant all on public.playlist_sessions,public.playlist_entries,public.playlist_actions to service_role;

create or replace function public.playlist_invite(p_conversation_id uuid,p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp
as $$
declare v_uid uuid:=auth.uid(); v_other uuid; v_session public.playlist_sessions; v_cached jsonb; v_result jsonb;
begin
  v_cached:=public.social_receipt_get('playlist_invite',p_idempotency_key); if v_cached is not null then return v_cached; end if;
  if not public.social_feature_enabled('playlist') then return public.social_result_error('FEATURE_DISABLED','Playlist is unavailable'); end if;
  if not public.can_message(p_conversation_id,v_uid) then return public.social_result_error('NOT_PARTICIPANT','Conversation access required'); end if;
  if not exists(select 1 from public.conversations where id=p_conversation_id and conversation_type in('direct','match') and participants_count=2) then
    return public.social_result_error('CONSENT_REQUIRED','Playlist requires a two-person conversation'); end if;
  select user_id into v_other from public.conversation_participants where conversation_id=p_conversation_id and user_id<>v_uid limit 1;
  insert into public.playlist_sessions(conversation_id,inviter_id,invited_user_id,starter_id,current_turn_id)
  values(p_conversation_id,v_uid,v_other,v_uid,v_uid)
  on conflict(conversation_id) do nothing
  returning * into v_session;
  if not found then return public.social_result_error('STALE_VERSION','A playlist already exists for this conversation'); end if;
  insert into public.playlist_actions(session_id,actor_id,action) values(v_session.id,v_uid,'invite');
  v_result:=public.social_result_ok(to_jsonb(v_session));
  return public.social_receipt_put('playlist_invite',p_idempotency_key,v_result);
end $$;

create or replace function public.playlist_respond(p_session_id uuid,p_accept boolean,p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp
as $$
declare v_uid uuid:=auth.uid(); v_session public.playlist_sessions; v_cached jsonb; v_result jsonb;
begin
  v_cached:=public.social_receipt_get('playlist_respond',p_idempotency_key); if v_cached is not null then return v_cached; end if;
  if not public.social_feature_enabled('playlist') then return public.social_result_error('FEATURE_DISABLED','Playlist is unavailable'); end if;
  select * into v_session from public.playlist_sessions where id=p_session_id for update;
  if not found or v_session.invited_user_id<>v_uid then return public.social_result_error('NOT_PARTICIPANT','Only the invited participant may respond'); end if;
  if v_session.status<>'pending' then return public.social_result_error('STALE_VERSION','Invitation already resolved'); end if;
  update public.playlist_sessions set status=case when p_accept then 'active' else 'declined' end,
    current_turn_id=case when p_accept then starter_id else null end,
    turn_deadline=case when p_accept then now()+interval '48 hours' else null end,
    responded_at=now(),updated_at=now(),version=version+1 where id=p_session_id returning * into v_session;
  insert into public.playlist_actions(session_id,actor_id,action) values(p_session_id,v_uid,case when p_accept then 'accept' else 'decline' end);
  v_result:=public.social_result_ok(to_jsonb(v_session));
  return public.social_receipt_put('playlist_respond',p_idempotency_key,v_result);
end $$;

create or replace function public.playlist_submit_track(
  p_session_id uuid,p_expected_version int,p_title text,p_artist text,p_duration_ms int,
  p_artwork_url text,p_provider_refs jsonb,p_idempotency_key text
) returns jsonb language plpgsql security definer set search_path=public,pg_temp
as $$
declare v_uid uuid:=auth.uid(); v_session public.playlist_sessions; v_next uuid; v_cached jsonb; v_result jsonb; v_complete boolean;
begin
  v_cached:=public.social_receipt_get('playlist_submit_track',p_idempotency_key); if v_cached is not null then return v_cached; end if;
  if not public.social_feature_enabled('playlist') then return public.social_result_error('FEATURE_DISABLED','Playlist is unavailable'); end if;
  select * into v_session from public.playlist_sessions where id=p_session_id for update;
  if not found or v_uid not in(v_session.inviter_id,v_session.invited_user_id) then return public.social_result_error('NOT_PARTICIPANT','Playlist access required'); end if;
  if v_session.status<>'active' then return public.social_result_error('CONSENT_REQUIRED','Playlist is not active'); end if;
  if v_session.version<>p_expected_version then return public.social_result_error('STALE_VERSION','Refetch the playlist state',true); end if;
  if v_session.current_turn_id<>v_uid then return public.social_result_error('WRONG_TURN','Wait for the other participant'); end if;
  insert into public.playlist_entries(session_id,position,submitter_id,title,artist,duration_ms,artwork_url,provider_refs)
  values(p_session_id,v_session.current_position,v_uid,btrim(p_title),btrim(p_artist),p_duration_ms,p_artwork_url,coalesce(p_provider_refs,'{}'::jsonb));
  insert into public.playlist_actions(session_id,actor_id,action,position) values(p_session_id,v_uid,'submit',v_session.current_position);
  v_complete:=v_session.current_position=5;
  v_next:=case when v_uid=v_session.inviter_id then v_session.invited_user_id else v_session.inviter_id end;
  update public.playlist_sessions set current_position=current_position+1,
    current_turn_id=case when v_complete then null else v_next end,
    turn_deadline=case when v_complete then null else now()+interval '48 hours' end,
    status=case when v_complete then 'completed' else status end,
    completed_at=case when v_complete then now() else completed_at end,
    artifact=case when v_complete then (select jsonb_build_object('tracks',jsonb_agg(to_jsonb(e) order by e.position)) from public.playlist_entries e where e.session_id=p_session_id) else artifact end,
    version=version+1,updated_at=now() where id=p_session_id returning * into v_session;
  if v_complete then
    insert into public.playlist_actions(session_id,actor_id,action) values(p_session_id,v_uid,'complete');
    perform public.emit_user_activity(v_session.inviter_id,'dating.playlist_completed','playlist',p_session_id,'{}'::jsonb,0,null);
    perform public.emit_user_activity(v_session.invited_user_id,'dating.playlist_completed','playlist',p_session_id,'{}'::jsonb,0,null);
  end if;
  v_result:=public.social_result_ok(to_jsonb(v_session));
  return public.social_receipt_put('playlist_submit_track',p_idempotency_key,v_result);
exception when unique_violation then
  return public.social_result_error('STALE_VERSION','Track position already filled',true);
end $$;

create or replace function public.playlist_skip_turn(p_session_id uuid,p_expected_version int,p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp
as $$
declare v_uid uuid:=auth.uid(); v_session public.playlist_sessions; v_next uuid; v_cached jsonb; v_result jsonb;
begin
  v_cached:=public.social_receipt_get('playlist_skip_turn',p_idempotency_key); if v_cached is not null then return v_cached; end if;
  if not public.social_feature_enabled('playlist') then return public.social_result_error('FEATURE_DISABLED','Playlist is unavailable'); end if;
  select * into v_session from public.playlist_sessions where id=p_session_id for update;
  if not found or v_uid not in(v_session.inviter_id,v_session.invited_user_id) then return public.social_result_error('NOT_PARTICIPANT','Playlist access required'); end if;
  if v_session.status<>'active' then return public.social_result_error('CONSENT_REQUIRED','Playlist is not active'); end if;
  if v_session.version<>p_expected_version then return public.social_result_error('STALE_VERSION','Refetch the playlist state',true); end if;
  if v_session.current_turn_id<>v_uid then return public.social_result_error('WRONG_TURN','Wait for the other participant'); end if;
  v_next:=case when v_uid=v_session.inviter_id then v_session.invited_user_id else v_session.inviter_id end;
  insert into public.playlist_actions(session_id,actor_id,action,position) values(p_session_id,v_uid,'skip',v_session.current_position);
  update public.playlist_sessions set current_turn_id=v_next,turn_deadline=now()+interval '48 hours',version=version+1,updated_at=now()
  where id=p_session_id returning * into v_session;
  v_result:=public.social_result_ok(to_jsonb(v_session));
  return public.social_receipt_put('playlist_skip_turn',p_idempotency_key,v_result);
end $$;

create or replace function public.playlist_forfeit(p_session_id uuid,p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp
as $$
declare v_uid uuid:=auth.uid(); v_session public.playlist_sessions; v_cached jsonb; v_result jsonb;
begin
  v_cached:=public.social_receipt_get('playlist_forfeit',p_idempotency_key); if v_cached is not null then return v_cached; end if;
  select * into v_session from public.playlist_sessions where id=p_session_id for update;
  if not found or v_uid not in(v_session.inviter_id,v_session.invited_user_id) then return public.social_result_error('NOT_PARTICIPANT','Playlist access required'); end if;
  if v_session.status not in('pending','active') then return public.social_result_error('STALE_VERSION','Playlist already closed'); end if;
  update public.playlist_sessions set status=case when v_uid=inviter_id and status='pending' then 'cancelled' else 'forfeited' end,
    current_turn_id=null,turn_deadline=null,version=version+1,updated_at=now() where id=p_session_id returning * into v_session;
  insert into public.playlist_actions(session_id,actor_id,action) values(p_session_id,v_uid,case when v_session.status='cancelled' then 'cancel' else 'forfeit' end);
  v_result:=public.social_result_ok(to_jsonb(v_session));
  return public.social_receipt_put('playlist_forfeit',p_idempotency_key,v_result);
end $$;

do $$ begin
  alter publication supabase_realtime add table public.messages;
exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.message_reactions;
exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.conversations;
exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.conversation_participants;
exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.playlist_sessions;
exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.playlist_entries;
exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.playlist_actions;
exception when duplicate_object then null; end $$;

revoke all on function public.playlist_invite(uuid,text) from public,anon;
revoke all on function public.playlist_respond(uuid,boolean,text) from public,anon;
revoke all on function public.playlist_submit_track(uuid,int,text,text,int,text,jsonb,text) from public,anon;
revoke all on function public.playlist_skip_turn(uuid,int,text) from public,anon;
revoke all on function public.playlist_forfeit(uuid,text) from public,anon;
grant execute on function public.playlist_invite(uuid,text) to authenticated;
grant execute on function public.playlist_respond(uuid,boolean,text) to authenticated;
grant execute on function public.playlist_submit_track(uuid,int,text,text,int,text,jsonb,text) to authenticated;
grant execute on function public.playlist_skip_turn(uuid,int,text) to authenticated;
grant execute on function public.playlist_forfeit(uuid,text) to authenticated;
