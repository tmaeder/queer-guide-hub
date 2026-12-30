-- Travel Shield, community safe-space attestations, consent-aware discovery,
-- notification vocabulary, and durable event contracts.

create table if not exists public.user_discovery_safety_state (
  user_id uuid primary key references auth.users(id) on delete cascade,
  country_id uuid references public.countries(id) on delete set null,
  city_id uuid references public.cities(id) on delete set null,
  shield_status text not null default 'inactive' check(shield_status in('inactive','active','panic_cleared')),
  source text not null default 'presence' check(source in('presence','travel_arrival','manual','panic_clear')),
  activation_reason text,
  activated_at timestamptz,
  last_evaluated_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists user_discovery_safety_active_idx on public.user_discovery_safety_state(user_id)
  where shield_status='active';
alter table public.user_discovery_safety_state enable row level security;
create policy discovery_safety_self_read on public.user_discovery_safety_state for select to authenticated
  using(user_id=(select auth.uid()));
revoke all on public.user_discovery_safety_state from anon,authenticated;
grant select on public.user_discovery_safety_state to authenticated;
grant all on public.user_discovery_safety_state to service_role;

create table if not exists public.safe_space_attestations (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references public.venues(id) on delete cascade,
  attester_id uuid not null references auth.users(id) on delete cascade,
  trust_class text not null check(trust_class in('community','trusted_user','moderator','verified_organization')),
  verdict text not null check(verdict in('safe','unsafe','disputed')),
  evidence jsonb not null default '{}'::jsonb,
  attested_at timestamptz not null default now(),
  expires_at timestamptz not null,
  disputed_at timestamptz,
  dispute_reason text,
  revoked_at timestamptz,
  revoked_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check(expires_at<=attested_at+interval '180 days')
);
create unique index if not exists safe_space_attestations_active_user_unique
  on public.safe_space_attestations(venue_id,attester_id) where revoked_at is null;
create index if not exists safe_space_attestations_active_idx on public.safe_space_attestations(venue_id,expires_at)
  where revoked_at is null;
alter table public.safe_space_attestations enable row level security;
create policy safe_space_attestations_read on public.safe_space_attestations for select to authenticated
  using(attester_id=(select auth.uid()) or public.has_role_jwt('admin'::public.app_role) or public.has_role_jwt('moderator'::public.app_role));
revoke all on public.safe_space_attestations from anon,authenticated;
grant select on public.safe_space_attestations to authenticated;
grant all on public.safe_space_attestations to service_role;

create or replace function public.safe_space_is_qualified(p_venue_id uuid)
returns boolean language sql stable security definer set search_path=public,pg_temp as $$
  select
    exists(select 1 from public.venues v where v.id=p_venue_id and v.closed_at is null and v.duplicate_of_id is null
      and coalesce(v.sensitivity_flags->>'safe_space_suppressed','false')<>'true')
    and not exists(select 1 from public.safe_space_attestations a where a.venue_id=p_venue_id and a.revoked_at is null
                   and a.expires_at>now() and (a.verdict in('unsafe','disputed') or a.disputed_at is not null))
    and (
      exists(select 1 from public.safe_space_attestations a where a.venue_id=p_venue_id and a.revoked_at is null
             and a.expires_at>now() and a.verdict='safe' and a.disputed_at is null
             and a.trust_class in('moderator','verified_organization'))
      or (select count(distinct a.attester_id) from public.safe_space_attestations a
          where a.venue_id=p_venue_id and a.revoked_at is null and a.expires_at>now()
            and a.attested_at>=now()-interval '180 days' and a.verdict='safe' and a.disputed_at is null
            and a.trust_class in('trusted_user','moderator','verified_organization'))>=2
    )
$$;
revoke all on function public.safe_space_is_qualified(uuid) from public,anon;
grant execute on function public.safe_space_is_qualified(uuid) to authenticated,service_role;

create or replace function public.safe_space_attest(p_venue_id uuid,p_verdict text,p_evidence jsonb,p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_uid uuid:=auth.uid(); v_class text:='community'; v_att public.safe_space_attestations; v_cached jsonb; v_result jsonb;
begin
  v_cached:=public.social_receipt_get('safe_space_attest',p_idempotency_key); if v_cached is not null then return v_cached; end if;
  if not public.social_feature_enabled('travel_shield') then return public.social_result_error('FEATURE_DISABLED','Safe-space attestations are unavailable'); end if;
  if p_verdict not in('safe','unsafe','disputed') then return public.social_result_error('CONSENT_REQUIRED','Unknown attestation verdict'); end if;
  if not exists(select 1 from public.venues where id=p_venue_id and closed_at is null and duplicate_of_id is null) then return public.social_result_error('CONSENT_REQUIRED','Venue is unavailable'); end if;
  if public.has_role_jwt('admin'::public.app_role) or public.has_role_jwt('moderator'::public.app_role) then v_class:='moderator';
  elsif exists(select 1 from public.user_trust_tiers where user_id=v_uid and tier in('scout','steward','guardian')) then v_class:='trusted_user'; end if;
  update public.safe_space_attestations set revoked_at=now(),revoked_by=v_uid,updated_at=now()
    where venue_id=p_venue_id and attester_id=v_uid and revoked_at is null;
  insert into public.safe_space_attestations(venue_id,attester_id,trust_class,verdict,evidence,expires_at,disputed_at)
  values(p_venue_id,v_uid,v_class,p_verdict,coalesce(p_evidence,'{}'::jsonb),now()+interval '180 days',case when p_verdict='disputed' then now() end)
  returning * into v_att;
  v_result:=public.social_result_ok(to_jsonb(v_att)||jsonb_build_object('venue_qualified',public.safe_space_is_qualified(p_venue_id)));
  return public.social_receipt_put('safe_space_attest',p_idempotency_key,v_result);
end $$;

create or replace function public.safe_space_recommendations(p_city_id uuid default null,p_limit int default 20)
returns table(venue_id uuid,name text,city_id uuid,latitude numeric,longitude numeric,attestation_count bigint,moderator_verified boolean)
language sql stable security definer set search_path=public,pg_temp as $$
  select v.id,v.name,v.city_id,v.latitude,v.longitude,
    count(distinct a.attester_id) filter(where a.verdict='safe' and a.revoked_at is null and a.expires_at>now()) as attestation_count,
    bool_or(a.verdict='safe' and a.revoked_at is null and a.expires_at>now() and a.trust_class in('moderator','verified_organization')) as moderator_verified
  from public.venues v join public.safe_space_attestations a on a.venue_id=v.id
  where (p_city_id is null or v.city_id=p_city_id) and v.closed_at is null and v.duplicate_of_id is null
    and public.safe_space_is_qualified(v.id)
  group by v.id,v.name,v.city_id,v.latitude,v.longitude
  order by moderator_verified desc,attestation_count desc,v.name
  limit greatest(1,least(coalesce(p_limit,20),100))
$$;

create or replace function public.travel_shield_trip_advisory(p_trip_id uuid)
returns jsonb language plpgsql stable security definer set search_path=public,pg_temp as $$
declare v_uid uuid:=auth.uid(); v_city uuid; v_country uuid; v_high_risk boolean;
begin
  select primary_city_id,primary_country_id into v_city,v_country from public.trips where id=p_trip_id and owner_id=v_uid;
  if not found then return public.social_result_error('NOT_PARTICIPANT','Trip access required'); end if;
  v_high_risk:=public.location_is_high_risk(v_country,v_city);
  return public.social_result_ok(jsonb_build_object(
    'trip_id',p_trip_id,'high_risk',v_high_risk,'shield_will_activate_on_arrival',v_high_risk,
    'shield_active',false,
    'safe_spaces',case when public.social_feature_enabled('travel_shield') then
      coalesce((select jsonb_agg(to_jsonb(s)) from public.safe_space_recommendations(v_city,10) s),'[]'::jsonb)
      else '[]'::jsonb end
  ));
end $$;

-- New presence contract keeps the old function available internally and makes
-- the returned shield state authoritative for new clients.
create or replace function public.presence_upsert_v2(
  p_lat double precision,p_lng double precision,p_source text default 'go_live',
  p_visibility text default 'discovery',p_idempotency_key text default null
) returns jsonb language plpgsql security definer set search_path=public,extensions,pg_temp as $$
declare v_uid uuid:=auth.uid(); v_presence record; v_state public.user_discovery_safety_state; v_result jsonb; v_cached jsonb;
  v_shield_enabled boolean:=public.social_feature_enabled('travel_shield');
begin
  if p_idempotency_key is not null then
    v_cached:=public.social_receipt_get('presence_upsert_v2',p_idempotency_key); if v_cached is not null then return v_cached; end if;
  end if;
  select * into v_presence from public.presence_upsert(p_lat,p_lng,p_source,p_visibility) limit 1;
  insert into public.user_discovery_safety_state(user_id,country_id,city_id,shield_status,source,activation_reason,activated_at,last_evaluated_at,updated_at)
  select v_uid,upl.country_id,v_presence.city_id,
    case when v_shield_enabled and v_presence.is_high_risk and v_presence.written and p_source='go_live' then 'active' else 'inactive' end,
    case when p_source='go_live' then 'presence' else 'travel_arrival' end,
    case when v_shield_enabled and v_presence.is_high_risk then 'high_risk_jurisdiction' else null end,
    case when v_shield_enabled and v_presence.is_high_risk and v_presence.written then now() else null end,now(),now()
  from public.user_presence_location upl where upl.user_id=v_uid
  on conflict(user_id) do update set country_id=excluded.country_id,city_id=excluded.city_id,shield_status=excluded.shield_status,
    source=excluded.source,activation_reason=excluded.activation_reason,
    activated_at=case when excluded.shield_status='active' then coalesce(user_discovery_safety_state.activated_at,now()) else null end,
    last_evaluated_at=now(),updated_at=now()
  returning * into v_state;
  if v_state.shield_status='active' then
    update public.user_presence_location set visibility='off' where user_id=v_uid;
  end if;
  v_result:=public.social_result_ok(jsonb_build_object(
    'city_id',v_presence.city_id,'precision_m',v_presence.precision_m,'is_high_risk',v_presence.is_high_risk,
    'expires_at',v_presence.expires_at,'written',v_presence.written,'shield_status',coalesce(v_state.shield_status,'inactive'),
    'safe_spaces',case when v_shield_enabled then coalesce((select jsonb_agg(to_jsonb(s)) from public.safe_space_recommendations(v_presence.city_id,5) s),'[]'::jsonb) else '[]'::jsonb end
  ));
  if p_idempotency_key is null then return v_result; end if;
  return public.social_receipt_put('presence_upsert_v2',p_idempotency_key,v_result);
end $$;

create or replace function public.presence_clear()
returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
  delete from public.user_presence_location where user_id=auth.uid();
  insert into public.user_discovery_safety_state(user_id,shield_status,source,activation_reason,activated_at,last_evaluated_at,updated_at)
  values(auth.uid(),'panic_cleared','panic_clear',null,null,now(),now())
  on conflict(user_id) do update set country_id=null,city_id=null,shield_status='panic_cleared',source='panic_clear',activation_reason=null,
    activated_at=null,last_evaluated_at=now(),updated_at=now();
end $$;

-- Interpose a shield-aware scalar function without changing the established
-- return shape. The former implementation remains private as *_core.
alter function public.people_discovery(uuid,text,uuid,uuid,uuid,integer,integer) rename to people_discovery_core;
revoke all on function public.people_discovery_core(uuid,text,uuid,uuid,uuid,integer,integer) from public,anon,authenticated;
grant execute on function public.people_discovery_core(uuid,text,uuid,uuid,uuid,integer,integer) to service_role;

create or replace function public.people_discovery(
  p_viewer uuid,p_mode text,p_city_id uuid default null,p_event_id uuid default null,
  p_trip_id uuid default null,p_limit int default 60,p_radius_m int default 5000
) returns table(user_id uuid,score int,shared jsonb)
language sql stable security definer set search_path=public,extensions,pg_temp as $$
  with combined as(
    select d.* from public.people_discovery_core(p_viewer,p_mode,p_city_id,p_event_id,p_trip_id,p_limit,p_radius_m)
      with ordinality as d(user_id,score,shared,ordering)
    where p_viewer=auth.uid()
  )
  select c.user_id,c.score,
    case when exists(select 1 from public.user_discovery_safety_state s where s.user_id=c.user_id and s.shield_status='active')
      then c.shared-'chemistry_band'-'queer_tags'-'into_tags' else c.shared end
  from combined c
  where (p_mode not in('travel','nearby') or not exists(
    select 1 from public.user_discovery_safety_state s where s.user_id=c.user_id and s.shield_status='active'))
    and (p_mode<>'dating' or not exists(
      select 1 from public.couple_link_members m join public.couple_links l on l.id=m.couple_link_id
      where m.user_id=c.user_id and m.discovery_mode='joint_only' and m.joint_discovery_enabled
        and l.status='accepted' and l.revoked_at is null))
  order by c.ordering limit greatest(1,p_limit)
$$;
revoke all on function public.people_discovery(uuid,text,uuid,uuid,uuid,integer,integer) from public,anon;
grant execute on function public.people_discovery(uuid,text,uuid,uuid,uuid,integer,integer) to authenticated,service_role;

create or replace function public.people_discovery_cards(p_limit int default 60)
returns table(result_kind text,user_id uuid,partner_user_id uuid,score int,shared jsonb)
language sql stable security definer set search_path=public,pg_temp as $$
  with viewer as(select auth.uid() uid), viewer_members as(
    select auth.uid() uid
    union
    select other.user_id from public.couple_link_members self
    join public.couple_links link on link.id=self.couple_link_id and link.status='accepted' and link.revoked_at is null
    join public.couple_link_members other on other.couple_link_id=self.couple_link_id and other.user_id<>self.user_id
      and other.joint_discovery_enabled and other.discovery_mode in('joint_only','both')
    where self.user_id=auth.uid() and self.discovery_mode='joint_only' and self.joint_discovery_enabled
  ),
  singles as(
    select 'person'::text,d.user_id,null::uuid,d.score,d.shared
    from viewer v cross join lateral public.people_discovery(v.uid,'dating',null,null,null,p_limit,5000) d
  ),
  pairs as(
    select 'couple'::text,l.user_a_id,l.user_b_id,
      ((public.compute_compatibility(v.uid,l.user_a_id)+public.compute_compatibility(v.uid,l.user_b_id))/2)::int,
      jsonb_build_object('consent_verified',true,'couple_link_id',l.id)
    from viewer v join public.dating_discovery_preferences pref on pref.user_id=v.uid and pref.accept_couple_profiles
    join public.couple_links l on l.status='accepted' and l.revoked_at is null and v.uid not in(l.user_a_id,l.user_b_id)
    join public.couple_link_members ma on ma.couple_link_id=l.id and ma.user_id=l.user_a_id and ma.joint_discovery_enabled and ma.discovery_mode in('joint_only','both')
    join public.couple_link_members mb on mb.couple_link_id=l.id and mb.user_id=l.user_b_id and mb.joint_discovery_enabled and mb.discovery_mode in('joint_only','both')
    where public.is_intimate_eligible_uid(l.user_a_id) and public.is_intimate_eligible_uid(l.user_b_id)
      and public.social_feature_enabled('couple_links')
      and not exists(select 1 from viewer_members vm where not dating_private.pair_ok(vm.uid,l.user_a_id) or not dating_private.pair_ok(vm.uid,l.user_b_id)
        or not exists(select 1 from public.dating_discovery_preferences pref where pref.user_id=vm.uid and pref.accept_couple_profiles))
      and ((select count(*) from viewer_members)=1 or not exists(
        select 1 from unnest(array[l.user_a_id,l.user_b_id]) uid where not exists(
          select 1 from public.dating_discovery_preferences pref where pref.user_id=uid and pref.accept_couple_profiles)))
      and not public.is_blocked(v.uid,l.user_a_id) and not public.is_blocked(v.uid,l.user_b_id)
      and not public.is_blocked(l.user_a_id,l.user_b_id)
      and not exists(select 1 from public.user_discovery_safety_state s where s.user_id in(l.user_a_id,l.user_b_id) and s.shield_status='active')
      and coalesce((select moderation_status='approved' from public.profiles where user_id=l.user_a_id),false)
      and coalesce((select moderation_status='approved' from public.profiles where user_id=l.user_b_id),false)
  )
  select * from(select * from singles union all select * from pairs) cards
  order by score desc,user_id limit greatest(1,least(coalesce(p_limit,60),100))
$$;
revoke all on function public.people_discovery_cards(int) from public,anon;
grant execute on function public.people_discovery_cards(int) to authenticated;

create or replace function public.wing_candidate_cards(p_pair_id uuid,p_limit int default 40)
returns table(candidate_id uuid,display_name text,avatar_url text,age_range text)
language sql stable security definer set search_path=public,pg_temp as $$
  with delegation as(
    select principal_id,wing_id from public.wing_pairs
    where id=p_pair_id and wing_id=auth.uid() and status='accepted' and revoked_at is null
  )
  select p.user_id,p.display_name,p.avatar_url,p.age_range
  from delegation d cross join public.profiles p
  where p.user_id not in(d.principal_id,d.wing_id) and p.moderation_status='approved'
    and public.social_feature_enabled('wing_queer') and dating_private.solo_ok(d.principal_id,p.user_id)
    and public.is_intimate_eligible_uid(p.user_id)
    and not public.is_blocked(d.principal_id,p.user_id)
    and not public.is_blocked(d.wing_id,p.user_id)
    and not exists(select 1 from public.user_discovery_safety_state s where s.user_id=p.user_id and s.shield_status='active')
  order by p.last_active_at desc nulls last,p.user_id
  limit greatest(1,least(coalesce(p_limit,40),100))
$$;
revoke all on function public.wing_candidate_cards(uuid,int) from public,anon;
grant execute on function public.wing_candidate_cards(uuid,int) to authenticated;

alter table public.notifications add column if not exists dedupe_key text;
create unique index if not exists notifications_user_dedupe_unique on public.notifications(user_id,dedupe_key) where dedupe_key is not null;
alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check check(type=any(array[
  'message','event','system','trip_nudge','event_reminder','watch_import','dm','friend_request','friend_accepted',
  'new_match','wave','someone_nearby','traveler_incoming','sos','sos_contact','submission_update','playlist_invitation',
  'playlist_complete','couple_request','wing_recommendation','mixer_open','mixer_closed','travel_shield_activated'
]));

create table if not exists public.social_realtime_events (
  event_id uuid primary key default gen_random_uuid(),
  type text not null,
  version smallint not null default 1 check(version=1),
  occurred_at timestamptz not null default now(),
  actor_id uuid references auth.users(id) on delete set null,
  resource_id uuid not null,
  recipient_ids uuid[] not null,
  payload jsonb not null default '{}'::jsonb
);
create index if not exists social_realtime_events_recipient_idx on public.social_realtime_events using gin(recipient_ids);
create index if not exists social_realtime_events_occurred_idx on public.social_realtime_events(occurred_at desc);
alter table public.social_realtime_events enable row level security;
create policy social_realtime_events_recipient_read on public.social_realtime_events for select to authenticated
  using((select auth.uid())=any(recipient_ids));
revoke all on public.social_realtime_events from anon,authenticated;
grant select on public.social_realtime_events to authenticated;
grant all on public.social_realtime_events to service_role;

create or replace function public.emit_social_resource_event()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare v_type text; v_resource uuid; v_recipients uuid[]; v_payload jsonb; v_status text; v_old_status text;
begin
  if tg_table_name='playlist_sessions' then
    v_resource:=new.id; v_status:=new.status; v_old_status:=case when tg_op='UPDATE' then old.status end;
    v_type:=case when tg_op='INSERT' then 'playlist.invited' when new.status='completed' and old.status is distinct from new.status then 'playlist.completed' else 'playlist.updated' end;
    select array_agg(user_id) into v_recipients from public.conversation_participants where conversation_id=new.conversation_id;
    v_payload:=jsonb_build_object('status',new.status,'version',new.version,'current_turn_id',new.current_turn_id,'current_position',new.current_position);
  elsif tg_table_name='couple_links' then
    v_resource:=new.id; v_status:=new.status; v_old_status:=case when tg_op='UPDATE' then old.status end;
    v_type:='couple_link.'||new.status; v_recipients:=array[new.user_a_id,new.user_b_id];
    v_payload:=jsonb_build_object('status',new.status);
  elsif tg_table_name='wing_recommendations' then
    v_resource:=new.id; v_type:='wing.recommended'; v_recipients:=array[new.principal_id,new.wing_id];
    v_payload:=jsonb_build_object('candidate_id',new.candidate_id,'status',new.status);
  elsif tg_table_name='mixer_rooms' then
    v_resource:=new.id; v_status:=new.status; v_old_status:=case when tg_op='UPDATE' then old.status end;
    v_type:='mixer.'||new.status;
    select array_agg(user_id) into v_recipients from public.mixer_memberships where mixer_room_id=new.id and left_at is null;
    v_recipients:=coalesce(v_recipients,array[new.created_by]);
    v_payload:=jsonb_build_object('status',new.status,'conversation_id',new.conversation_id,'ends_at',new.ends_at);
  elsif tg_table_name='user_patch_awards' then
    v_resource:=new.id; v_type:=case when new.revoked_at is null then 'patch.awarded' else 'patch.revoked' end;
    v_recipients:=array[new.user_id]; v_payload:=jsonb_build_object('patch_id',new.patch_id,'revoked_at',new.revoked_at);
  elsif tg_table_name='user_discovery_safety_state' then
    v_resource:=new.user_id; v_status:=new.shield_status; v_old_status:=case when tg_op='UPDATE' then old.shield_status end;
    v_type:='travel_shield.'||new.shield_status; v_recipients:=array[new.user_id];
    v_payload:=jsonb_build_object('shield_status',new.shield_status,'city_id',new.city_id,'country_id',new.country_id);
  else return new; end if;

  if tg_op='UPDATE' and v_status is not null and v_status is not distinct from v_old_status and tg_table_name<>'playlist_sessions' then return new; end if;
  insert into public.social_realtime_events(type,actor_id,resource_id,recipient_ids,payload)
  values(v_type,auth.uid(),v_resource,array(select distinct unnest(v_recipients)),v_payload);

  if tg_table_name='playlist_sessions' and tg_op='INSERT' then
    insert into public.notifications(user_id,type,title,content,action_url,related_id,dedupe_key)
    values(new.invited_user_id,'playlist_invitation','Playlist invitation','Someone invited you to pass a playlist.','/messages?conversation='||new.conversation_id,new.conversation_id,'playlist_invitation:'||new.id);
  elsif tg_table_name='playlist_sessions' and new.status='completed' and old.status is distinct from new.status then
    insert into public.notifications(user_id,type,title,content,action_url,related_id,dedupe_key)
    select u,'playlist_complete','Playlist complete','Your shared playlist is ready.','/messages?conversation='||new.conversation_id,new.conversation_id,'playlist_complete:'||new.id||':'||u
    from unnest(array[new.inviter_id,new.invited_user_id]) u on conflict(user_id,dedupe_key) where dedupe_key is not null do nothing;
  elsif tg_table_name='couple_links' and (tg_op='INSERT' or old.status is distinct from new.status) and new.status='pending' then
    insert into public.notifications(user_id,type,title,content,action_url,related_id,dedupe_key)
    values(case when new.requester_id=new.user_a_id then new.user_b_id else new.user_a_id end,'couple_request','Couple link request','Review a consent request.','/profile/settings',new.id,'couple_request:'||new.id)
    on conflict(user_id,dedupe_key) where dedupe_key is not null do nothing;
  elsif tg_table_name='wing_recommendations' and tg_op='INSERT' then
    insert into public.notifications(user_id,type,title,content,action_url,related_id,dedupe_key)
    values(new.principal_id,'wing_recommendation','A private recommendation','Your wing sent a candidate card.','/dating',new.id,'wing_recommendation:'||new.id)
    on conflict(user_id,dedupe_key) where dedupe_key is not null do nothing;
  elsif tg_table_name='mixer_rooms' and new.status in('open','closed') and (tg_op='INSERT' or old.status is distinct from new.status) then
    insert into public.notifications(user_id,type,title,content,action_url,related_id,dedupe_key)
    select mm.user_id,case when new.status='open' then 'mixer_open' else 'mixer_closed' end,
      case when new.status='open' then 'Mixer open' else 'Mixer closed' end,
      case when new.status='open' then new.title||' is open for 48 hours.' else new.title||' has closed.' end,
      '/messages?conversation='||new.conversation_id,new.id,'mixer:'||new.id||':'||new.status||':'||mm.user_id
    from public.mixer_memberships mm where mm.mixer_room_id=new.id and mm.left_at is null
    on conflict(user_id,dedupe_key) where dedupe_key is not null do nothing;
  elsif tg_table_name='user_discovery_safety_state' and new.shield_status='active' and (tg_op='INSERT' or old.shield_status is distinct from new.shield_status) then
    insert into public.notifications(user_id,type,title,content,action_url,related_id,dedupe_key)
    values(new.user_id,'travel_shield_activated','Travel Shield active','Nearby and travel discovery are hidden while you are here.','/profile/settings',new.user_id,'travel_shield:'||new.user_id||':'||date_trunc('day',now())::text)
    on conflict(user_id,dedupe_key) where dedupe_key is not null do nothing;
  end if;
  return new;
end $$;

drop trigger if exists playlist_sessions_social_event on public.playlist_sessions;
create trigger playlist_sessions_social_event after insert or update on public.playlist_sessions for each row execute function public.emit_social_resource_event();
drop trigger if exists couple_links_social_event on public.couple_links;
create trigger couple_links_social_event after insert or update on public.couple_links for each row execute function public.emit_social_resource_event();
drop trigger if exists wing_recommendations_social_event on public.wing_recommendations;
create trigger wing_recommendations_social_event after insert on public.wing_recommendations for each row execute function public.emit_social_resource_event();
drop trigger if exists mixer_rooms_social_event on public.mixer_rooms;
create trigger mixer_rooms_social_event after insert or update on public.mixer_rooms for each row execute function public.emit_social_resource_event();
drop trigger if exists user_patch_awards_social_event on public.user_patch_awards;
create trigger user_patch_awards_social_event after insert or update on public.user_patch_awards for each row execute function public.emit_social_resource_event();
drop trigger if exists discovery_safety_social_event on public.user_discovery_safety_state;
create trigger discovery_safety_social_event after insert or update on public.user_discovery_safety_state for each row execute function public.emit_social_resource_event();

do $$ begin alter publication supabase_realtime add table public.user_discovery_safety_state; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.safe_space_attestations; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.social_realtime_events; exception when duplicate_object then null; end $$;

revoke all on function public.safe_space_attest(uuid,text,jsonb,text) from public,anon;
revoke all on function public.safe_space_recommendations(uuid,int) from public,anon;
revoke all on function public.travel_shield_trip_advisory(uuid) from public,anon;
revoke all on function public.presence_upsert_v2(double precision,double precision,text,text,text) from public,anon;
grant execute on function public.safe_space_attest(uuid,text,jsonb,text) to authenticated;
grant execute on function public.safe_space_recommendations(uuid,int) to authenticated;
grant execute on function public.travel_shield_trip_advisory(uuid) to authenticated;
grant execute on function public.presence_upsert_v2(double precision,double precision,text,text,text) to authenticated;
