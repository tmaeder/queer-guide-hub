-- Trust & authenticity, phase 1: the authenticity ladder itself.
--
-- Phase 0 (99991796670989) stored the thresholds and gave admins suspicion
-- flags. This file makes the thresholds DO something:
--
--   1. Closes a hole that would make any activity-based trust meaningless:
--      emit_user_activity() was SECURITY DEFINER and granted to authenticated,
--      with a p_user_id and a p_points_override argument — any signed-in member
--      could mint unlimited activity points for ANY user. Every legitimate
--      caller is a SECURITY DEFINER trigger (measured: seven functions, all
--      definer) and no client or edge function calls it, so the grant goes.
--
--   2. Turns user_endorsements into a real vouch. It had no rules at all (any
--      member could vouch for any other, unlimited), and its trust event was
--      written with ref_id NULL, so the UNIQUE key never deduplicated — the
--      same endorsement could be counted over and over. Now:
--        - a BEFORE INSERT trigger refuses a vouch unless the two are accepted
--          friends for vouching.min_friendship_days, neither blocks the other,
--          the voucher is authenticity level >= 2, is not under a liability
--          lock, and has budget left this month;
--        - the trust event keys on the voucher, and revoking deletes it.
--
--   3. user_authenticity: one row per member, levels 0..3, computed from
--      trust_config by trust_compute_authenticity(). Separate from the
--      contribution tiers (visitor..guardian) on purpose: "helps the community"
--      and "is a real person" are different claims, and a spammer with many
--      accepted submissions must not read as authentic.
--
--   4. Liability: when a flag for fake_profile / scam / bot / ban_evasion /
--      impersonation is CONFIRMED, everyone who vouched for that account is
--      locked out of vouching for vouching.liability_lock_days, and their
--      existing vouches stop counting while locked. Reopening or dismissing the
--      flag lifts it.
--
--   5. Recompute: hourly batch over the stalest rows (cursor = computed_at),
--      plus immediate recompute on a vouch, a flag change, and a moderation
--      status change. Vouch quality depends on the voucher's stored level, so
--      the graph converges over successive passes — intended, and cheap.
--
-- What still does NOT happen: no member-facing gate reads a level yet (all
-- gates stay off), and no level is shown publicly. That is phase 2.
--
-- Bootstrap: nobody starts at level 2, so nobody could vouch. Admins set a
-- seed set with trust_set_manual_level(); a manual level overrides the
-- computed one until cleared.

-- ---------------------------------------------------------------------------
-- 1. Close the activity-points hole
-- ---------------------------------------------------------------------------
revoke all on function public.emit_user_activity(uuid, text, text, uuid, jsonb, integer, timestamptz)
  from public, anon, authenticated;
grant execute on function public.emit_user_activity(uuid, text, text, uuid, jsonb, integer, timestamptz)
  to service_role;

-- ---------------------------------------------------------------------------
-- 2. Config readers — fail loudly on a missing key
-- ---------------------------------------------------------------------------
create or replace function public.trust_cfg_num(p_key text)
returns numeric
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v numeric;
begin
  select num_value into v from public.trust_config where key = p_key and kind = 'number';
  if v is null then
    raise exception 'trust_config number % missing', p_key using errcode = '22023';
  end if;
  return v;
end;
$$;

create or replace function public.trust_cfg_mode(p_key text)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare v text;
begin
  select mode_value into v from public.trust_config where key = p_key and kind = 'mode';
  if v is null then
    raise exception 'trust_config mode % missing', p_key using errcode = '22023';
  end if;
  return v;
end;
$$;

revoke all on function public.trust_cfg_num(text)  from public, anon, authenticated;
revoke all on function public.trust_cfg_mode(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 3. Tables
-- ---------------------------------------------------------------------------
create table if not exists public.user_authenticity (
  user_id          uuid primary key references auth.users(id) on delete cascade,
  level            smallint not null default 0 check (level between 0 and 3),
  computed_level   smallint not null default 0 check (computed_level between 0 and 3),
  manual_level     smallint check (manual_level between 0 and 3),
  manual_note      text check (manual_note is null or length(manual_note) <= 1000),
  manual_set_by    uuid,
  manual_set_at    timestamptz,
  frozen           boolean not null default false,
  components       jsonb not null default '{}'::jsonb,
  level_since      timestamptz not null default now(),
  computed_at      timestamptz
);

create index if not exists user_authenticity_cursor_idx
  on public.user_authenticity (computed_at nulls first);
create index if not exists user_authenticity_level_idx
  on public.user_authenticity (level);

alter table public.user_authenticity enable row level security;
revoke all on public.user_authenticity from anon, authenticated;
-- A member may read their own row (phase 2 shows them their progress).
grant select on public.user_authenticity to authenticated;
drop policy if exists user_authenticity_owner_read on public.user_authenticity;
create policy user_authenticity_owner_read on public.user_authenticity
  for select to authenticated
  using ((select auth.uid()) = user_id);

comment on table public.user_authenticity is
  'Authenticity level 0..3 per member, computed from trust_config. Owner reads own row; admins via RPC. Never public in this phase.';

create table if not exists public.trust_vouch_liability (
  endorser_id   uuid not null,
  endorsee_id   uuid not null,
  flag_id       uuid not null references public.user_risk_flags(id) on delete cascade,
  locked_until  timestamptz not null,
  created_at    timestamptz not null default now(),
  primary key (endorser_id, flag_id)
);
create index if not exists trust_vouch_liability_active_idx
  on public.trust_vouch_liability (endorser_id, locked_until);

alter table public.trust_vouch_liability enable row level security;
revoke all on public.trust_vouch_liability from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Vouch eligibility — one implementation for the trigger and the UI
-- ---------------------------------------------------------------------------
-- Returns NULL when the vouch is allowed, else a reason code.
create or replace function public.trust_vouch_check(p_endorser uuid, p_endorsee uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_friend_since timestamptz;
  v_level smallint;
begin
  if p_endorser is null or p_endorsee is null then
    return 'missing_user';
  end if;
  if p_endorser = p_endorsee then
    return 'self';
  end if;

  if exists (select 1 from public.profiles
              where user_id = p_endorsee and moderation_status in ('suspended','banned')) then
    return 'endorsee_restricted';
  end if;

  if exists (select 1 from public.user_relationships
              where relationship_type = 'block'
                and ((user_id = p_endorser and target_user_id = p_endorsee)
                  or (user_id = p_endorsee and target_user_id = p_endorser))) then
    return 'blocked';
  end if;

  select min(updated_at) into v_friend_since
    from public.user_relationships
   where relationship_type = 'friend' and status = 'accepted'
     and ((user_id = p_endorser and target_user_id = p_endorsee)
       or (user_id = p_endorsee and target_user_id = p_endorser));
  if v_friend_since is null then
    return 'not_friends';
  end if;
  if v_friend_since > now() - make_interval(days => public.trust_cfg_num('vouching.min_friendship_days')::int) then
    return 'friendship_too_new';
  end if;

  select level into v_level from public.user_authenticity where user_id = p_endorser;
  if coalesce(v_level, 0) < 2 then
    return 'endorser_level_too_low';
  end if;

  if exists (select 1 from public.trust_vouch_liability
              where endorser_id = p_endorser and locked_until > now()) then
    return 'endorser_locked';
  end if;

  if (select count(*) from public.user_endorsements
       where endorser_id = p_endorser and created_at > now() - interval '30 days')
     >= public.trust_cfg_num('vouching.monthly_budget') then
    return 'budget_exhausted';
  end if;

  return null;
end;
$$;

revoke all on function public.trust_vouch_check(uuid, uuid) from public, anon, authenticated;

create or replace function public.tg_user_endorsements_enforce()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reason text;
begin
  v_reason := public.trust_vouch_check(new.endorser_id, new.endorsee_id);
  if v_reason is not null then
    raise exception 'vouch_rejected:%', v_reason using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists trg_user_endorsements_enforce on public.user_endorsements;
create trigger trg_user_endorsements_enforce
  before insert on public.user_endorsements
  for each row execute function public.tg_user_endorsements_enforce();

-- Endorser may revoke their own vouch.
grant delete on public.user_endorsements to authenticated;
drop policy if exists endorsements_delete_own on public.user_endorsements;
create policy endorsements_delete_own on public.user_endorsements
  for delete to authenticated
  using ((select auth.uid()) = endorser_id);

-- ---------------------------------------------------------------------------
-- 5. Fix the endorsement trust event (dedupe key + revoke)
-- ---------------------------------------------------------------------------
create or replace function public.tg_trust_on_endorsement()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    -- ref_id = the voucher, so the UNIQUE (user_id, kind, ref_table, ref_id)
    -- key actually dedupes. It used to be NULL, which never collides.
    insert into public.user_trust_events(user_id, kind, ref_table, ref_id)
      values (new.endorsee_id, 'endorsement_received', 'user_endorsements', new.endorser_id)
      on conflict do nothing;
    perform public.recompute_user_tier(new.endorsee_id);
    perform public.trust_recompute_user(new.endorsee_id);
    return new;
  else
    delete from public.user_trust_events
     where user_id = old.endorsee_id and kind = 'endorsement_received'
       and ref_table = 'user_endorsements' and ref_id = old.endorser_id;
    perform public.recompute_user_tier(old.endorsee_id);
    perform public.trust_recompute_user(old.endorsee_id);
    return old;
  end if;
end;
$$;

drop trigger if exists trust_endorsement_inserted on public.user_endorsements;
drop trigger if exists trust_endorsement_changed on public.user_endorsements;
create trigger trust_endorsement_changed
  after insert or delete on public.user_endorsements
  for each row execute function public.tg_trust_on_endorsement();

-- ---------------------------------------------------------------------------
-- 6. The computation
-- ---------------------------------------------------------------------------
create or replace function public.trust_compute_authenticity(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_created        timestamptz;
  v_confirmed      boolean;
  v_restricted     boolean;
  v_account_days   int;
  v_active_days    int;
  v_points         int;
  v_vouchers       uuid[];
  v_vouches        int;
  v_circles        int;
  v_verified       int;
  v_flag_freeze    boolean;
  v_level          smallint := 0;
begin
  select u.created_at, u.email_confirmed_at is not null
    into v_created, v_confirmed
    from auth.users u where u.id = p_user;
  if v_created is null then
    return null;
  end if;

  v_account_days := floor(extract(epoch from (now() - v_created)) / 86400)::int;

  select coalesce(moderation_status in ('suspended','banned'), false)
    into v_restricted from public.profiles where user_id = p_user;

  -- Distinct UTC days with recorded activity in the last 180 days.
  select count(*) into v_active_days from (
    select (created_at at time zone 'UTC')::date d
      from public.user_activity_events
     where user_id = p_user and created_at > now() - interval '180 days'
    union
    select (submitted_at at time zone 'UTC')::date
      from public.community_submissions
     where submitted_by = p_user and submitted_at > now() - interval '180 days'
  ) days;

  select coalesce(total_points, 0) into v_points
    from public.user_community_score where user_id = p_user;
  v_points := coalesce(v_points, 0);

  -- Qualifying vouchers: still an accepted friend, no block, voucher at
  -- level >= 2 (stored value from their last pass), not under liability lock,
  -- and not restricted themselves.
  select coalesce(array_agg(e.endorser_id), '{}') into v_vouchers
    from public.user_endorsements e
    join public.user_authenticity a on a.user_id = e.endorser_id and a.level >= 2
   where e.endorsee_id = p_user
     and exists (select 1 from public.user_relationships r
                  where r.relationship_type = 'friend' and r.status = 'accepted'
                    and ((r.user_id = e.endorser_id and r.target_user_id = p_user)
                      or (r.user_id = p_user and r.target_user_id = e.endorser_id)))
     and not exists (select 1 from public.user_relationships r
                      where r.relationship_type = 'block'
                        and ((r.user_id = e.endorser_id and r.target_user_id = p_user)
                          or (r.user_id = p_user and r.target_user_id = e.endorser_id)))
     and not exists (select 1 from public.trust_vouch_liability l
                      where l.endorser_id = e.endorser_id and l.locked_until > now())
     and not exists (select 1 from public.profiles p
                      where p.user_id = e.endorser_id
                        and p.moderation_status in ('suspended','banned'));
  v_vouches := cardinality(v_vouchers);

  -- Independent circles: vouchers who are friends with each other (directly
  -- or through other vouchers) count as ONE circle. Connected components of
  -- the friendship graph restricted to the vouchers.
  if v_vouches = 0 then
    v_circles := 0;
  else
    with recursive
      v as (select unnest(v_vouchers) as id),
      edges as (
        select r.user_id a, r.target_user_id b
          from public.user_relationships r
         where r.relationship_type = 'friend' and r.status = 'accepted'
           and r.user_id = any(v_vouchers) and r.target_user_id = any(v_vouchers)
        union
        select r.target_user_id, r.user_id
          from public.user_relationships r
         where r.relationship_type = 'friend' and r.status = 'accepted'
           and r.user_id = any(v_vouchers) and r.target_user_id = any(v_vouchers)
      ),
      reach(src, dst) as (
        select id, id from v
        union
        select reach.src, edges.b from reach join edges on edges.a = reach.dst
      )
    select count(distinct label) into v_circles
      from (select src, min(dst::text) as label from reach group by src) c;
  end if;

  -- Verified actions: geo-checked check-ins at distinct venues (within 250 m
  -- of the venue) plus accepted community submissions.
  select (select count(distinct venue_id) from public.venue_checkins
           where user_id = p_user and distance_meters is not null and distance_meters <= 250)
       + (select count(*) from public.community_submissions
           where submitted_by = p_user and status = 'approved')
    into v_verified;

  select exists (
    select 1 from public.user_risk_flags f
     where f.user_id = p_user and f.status = 'open'
       and (f.expires_at is null or f.expires_at > now())
       and f.severity >= public.trust_cfg_num('detector.freeze_severity')
  ) into v_flag_freeze;

  if not coalesce(v_restricted, false) then
    if v_confirmed
       and v_account_days >= public.trust_cfg_num('ladder.l1.min_account_days')
       and v_active_days  >= public.trust_cfg_num('ladder.l1.min_active_days') then
      v_level := 1;
      if v_account_days >= public.trust_cfg_num('ladder.l2.min_account_days')
         and v_vouches  >= public.trust_cfg_num('ladder.l2.min_vouches')
         and v_points   >= public.trust_cfg_num('ladder.l2.min_activity_score') then
        v_level := 2;
        if v_account_days >= public.trust_cfg_num('ladder.l3.min_account_days')
           and v_vouches  >= public.trust_cfg_num('ladder.l3.min_vouches')
           and v_circles  >= public.trust_cfg_num('ladder.l3.min_independent_circles')
           and v_verified >= public.trust_cfg_num('ladder.l3.min_verified_actions') then
          v_level := 3;
        end if;
      end if;
    end if;
  end if;

  return jsonb_build_object(
    'level', v_level,
    'restricted', coalesce(v_restricted, false),
    'flag_freeze', v_flag_freeze,
    'components', jsonb_build_object(
      'email_confirmed', v_confirmed,
      'account_days', v_account_days,
      'active_days_180d', v_active_days,
      'activity_points', v_points,
      'qualifying_vouches', v_vouches,
      'independent_circles', v_circles,
      'verified_actions', v_verified
    )
  );
end;
$$;

revoke all on function public.trust_compute_authenticity(uuid) from public, anon, authenticated;

-- Writes the row. Precedence: restricted (suspended/banned) -> 0; manual level
-- -> as set; frozen (open high-severity flag, auto_freeze 'on') -> cannot rise
-- above the stored level; else the computed level. In 'dry_run' the freeze is
-- only recorded in components.
create or replace function public.trust_recompute_user(p_user uuid)
returns smallint
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_res     jsonb;
  v_prev    public.user_authenticity;
  v_comp    smallint;
  v_new     smallint;
  v_freeze  boolean;
  v_mode    text;
  v_frozen  boolean := false;
begin
  v_res := public.trust_compute_authenticity(p_user);
  if v_res is null then
    return null;
  end if;

  select * into v_prev from public.user_authenticity where user_id = p_user;
  v_comp   := (v_res->>'level')::smallint;
  v_freeze := (v_res->>'flag_freeze')::boolean;
  v_mode   := public.trust_cfg_mode('gates.auto_freeze');

  if (v_res->>'restricted')::boolean then
    v_new := 0;
  elsif v_prev.manual_level is not null then
    v_new := v_prev.manual_level;
  elsif v_freeze and v_mode = 'on' then
    v_frozen := true;
    v_new := least(v_comp, coalesce(v_prev.level, 0));
  else
    v_new := v_comp;
  end if;

  insert into public.user_authenticity as a
    (user_id, level, computed_level, frozen, components, level_since, computed_at)
  values (
    p_user, v_new, v_comp, v_frozen,
    (v_res->'components') || jsonb_build_object(
      'flag_freeze', v_freeze,
      'auto_freeze_mode', v_mode,
      'would_freeze', v_freeze and v_mode = 'dry_run' and v_comp > coalesce(v_prev.level, 0)),
    now(), now())
  on conflict (user_id) do update
    set level          = excluded.level,
        computed_level = excluded.computed_level,
        frozen         = excluded.frozen,
        components     = excluded.components,
        level_since    = case when a.level is distinct from excluded.level
                              then now() else a.level_since end,
        computed_at    = now();

  return v_new;
end;
$$;

revoke all on function public.trust_recompute_user(uuid) from public, anon, authenticated;
grant execute on function public.trust_recompute_user(uuid) to service_role;

-- ---------------------------------------------------------------------------
-- 7. Event-driven recompute
-- ---------------------------------------------------------------------------
create or replace function public.tg_user_risk_flags_effects()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Liability: confirmed identity-fraud flag locks the vouchers.
  if tg_op = 'UPDATE' then
    if new.status is not distinct from old.status then
      null;
    elsif new.status = 'confirmed'
       and new.reason_code in ('fake_profile','scam','bot','ban_evasion','impersonation') then
      insert into public.trust_vouch_liability (endorser_id, endorsee_id, flag_id, locked_until)
      select e.endorser_id, e.endorsee_id, new.id,
             now() + make_interval(days => public.trust_cfg_num('vouching.liability_lock_days')::int)
        from public.user_endorsements e
       where e.endorsee_id = new.user_id
      on conflict (endorser_id, flag_id) do nothing;
    elsif old.status = 'confirmed' then
      delete from public.trust_vouch_liability where flag_id = new.id;
    end if;
  end if;

  perform public.trust_recompute_user(new.user_id);
  return new;
end;
$$;

drop trigger if exists trg_user_risk_flags_effects on public.user_risk_flags;
create trigger trg_user_risk_flags_effects
  after insert or update of status, severity, expires_at on public.user_risk_flags
  for each row execute function public.tg_user_risk_flags_effects();

create or replace function public.tg_profiles_moderation_trust()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.trust_recompute_user(new.user_id);
  return new;
end;
$$;

drop trigger if exists trg_profiles_moderation_trust on public.profiles;
create trigger trg_profiles_moderation_trust
  after update of moderation_status on public.profiles
  for each row
  when (old.moderation_status is distinct from new.moderation_status)
  execute function public.tg_profiles_moderation_trust();

-- social.friend_accepted was a rule in activity_event_rules with no emitter.
create or replace function public.tg_user_relationships_friend_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.relationship_type = 'friend' and new.status = 'accepted'
     and old.status is distinct from 'accepted' then
    perform public.emit_user_activity(new.user_id, 'social.friend_accepted', 'user', new.target_user_id);
    perform public.emit_user_activity(new.target_user_id, 'social.friend_accepted', 'user', new.user_id);
  end if;
  return new;
end;
$$;

drop trigger if exists trg_user_relationships_friend_activity on public.user_relationships;
create trigger trg_user_relationships_friend_activity
  after update of status on public.user_relationships
  for each row execute function public.tg_user_relationships_friend_activity();

revoke all on function public.tg_user_endorsements_enforce()              from public, anon, authenticated;
revoke all on function public.tg_user_risk_flags_effects()                from public, anon, authenticated;
revoke all on function public.tg_profiles_moderation_trust()              from public, anon, authenticated;
revoke all on function public.tg_user_relationships_friend_activity()     from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 8. Batch recompute + registry + cron
-- ---------------------------------------------------------------------------
insert into public.admin_automations
  (slug, name, description, managed_by, enabled, trigger, conditions, action, schedule)
values (
  'user_authenticity_recompute',
  'Recompute member authenticity levels',
  'Recomputes user_authenticity for the stalest members (never-computed first) from trust_config thresholds. Vouch quality depends on the voucher''s stored level, so the graph converges over passes.',
  'system',
  true,
  '{"type":"schedule"}'::jsonb,
  '[]'::jsonb,
  '{"type":"rpc","function":"run_user_authenticity_recompute"}'::jsonb,
  '37 * * * *'
)
on conflict (slug) do update
set name = excluded.name, description = excluded.description, trigger = excluded.trigger,
    action = excluded.action, schedule = excluded.schedule;

create or replace function public.run_user_authenticity_recompute(p_batch int default 1000)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_automation_id uuid;
  v_enabled       boolean;
  v_run_id        bigint;
  v_started_at    timestamptz := now();
  v_batch         int := least(greatest(coalesce(p_batch, 1000), 1), 10000);
  v_examined      int := 0;
  v_changed       int := 0;
  v_user          uuid;
  v_before        smallint;
  v_after         smallint;
begin
  select id, enabled into v_automation_id, v_enabled
    from public.admin_automations where slug = 'user_authenticity_recompute';

  insert into public.admin_automation_runs
    (automation_id, automation_slug, started_at, status, items_examined, items_changed)
  values (v_automation_id, 'user_authenticity_recompute', v_started_at, 'success', 0, 0)
  returning id into v_run_id;

  if not coalesce(v_enabled, false) then
    update public.admin_automation_runs
       set finished_at = now(), summary = jsonb_build_object('skipped', true, 'reason', 'paused')
     where id = v_run_id;
    update public.admin_automations
       set last_run_at = v_started_at, last_run_status = 'paused'
     where id = v_automation_id;
    return jsonb_build_object('skipped', true, 'reason', 'paused');
  end if;

  -- Never-computed members first, then the stalest.
  for v_user, v_before in
    select u.id, a.level
      from auth.users u
      left join public.user_authenticity a on a.user_id = u.id
     order by a.computed_at nulls first, u.id
     limit v_batch
  loop
    v_examined := v_examined + 1;
    v_after := public.trust_recompute_user(v_user);
    if v_after is distinct from v_before then
      v_changed := v_changed + 1;
    end if;
  end loop;

  update public.admin_automation_runs
     set finished_at    = now(),
         items_examined = v_examined,
         items_changed  = v_changed,
         summary        = jsonb_build_object('examined', v_examined, 'level_changed', v_changed)
   where id = v_run_id;
  update public.admin_automations
     set last_run_at = v_started_at, last_run_status = 'success'
   where id = v_automation_id;

  return jsonb_build_object('examined', v_examined, 'level_changed', v_changed);
exception when others then
  update public.admin_automation_runs
     set finished_at = now(), status = 'error', error = sqlerrm where id = v_run_id;
  update public.admin_automations
     set last_run_at = v_started_at, last_run_status = 'error' where id = v_automation_id;
  raise;
end;
$$;

alter function public.run_user_authenticity_recompute(int) owner to postgres;
revoke all on function public.run_user_authenticity_recompute(int) from public, anon, authenticated;
grant execute on function public.run_user_authenticity_recompute(int) to service_role;

select cron.unschedule('user_authenticity_recompute')
 where exists (select 1 from cron.job where jobname = 'user_authenticity_recompute');
select cron.schedule(
  'user_authenticity_recompute',
  '37 * * * *',
  $cron$select public.run_user_authenticity_recompute();$cron$
);

-- ---------------------------------------------------------------------------
-- 9. Repair existing endorsement events (NULL ref_id never deduped)
-- ---------------------------------------------------------------------------
do $repair$
declare
  r record;
begin
  delete from public.user_trust_events
   where kind = 'endorsement_received' and ref_id is null;

  insert into public.user_trust_events (user_id, kind, ref_table, ref_id, created_at)
  select endorsee_id, 'endorsement_received', 'user_endorsements', endorser_id, created_at
    from public.user_endorsements
  on conflict do nothing;

  for r in select distinct user_id from public.user_trust_events where kind = 'endorsement_received'
           union select user_id from public.user_trust_tiers where endorsements_received > 0
  loop
    perform public.recompute_user_tier(r.user_id);
  end loop;
end
$repair$;

-- ---------------------------------------------------------------------------
-- 10. Admin RPCs
-- ---------------------------------------------------------------------------
create or replace function public.trust_set_manual_level(
  p_user_id uuid,
  p_level   smallint,
  p_note    text default null
)
returns smallint
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not public.has_role_jwt('admin'::public.app_role) then
    raise exception 'admin role required' using errcode = '42501';
  end if;
  if p_level is not null and (p_level < 0 or p_level > 3) then
    raise exception 'level must be 0..3 or null' using errcode = '22023';
  end if;
  if not exists (select 1 from auth.users where id = p_user_id) then
    raise exception 'unknown user' using errcode = '22023';
  end if;

  insert into public.user_authenticity as a (user_id, manual_level, manual_note, manual_set_by, manual_set_at)
  values (p_user_id, p_level, nullif(btrim(coalesce(p_note, '')), ''), auth.uid(), now())
  on conflict (user_id) do update
    set manual_level  = excluded.manual_level,
        manual_note   = excluded.manual_note,
        manual_set_by = excluded.manual_set_by,
        manual_set_at = excluded.manual_set_at;

  return public.trust_recompute_user(p_user_id);
end;
$$;

create or replace function public.trust_user_authenticity(p_user_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v jsonb;
begin
  if not public.has_any_role_jwt(array['admin'::public.app_role, 'moderator'::public.app_role]) then
    raise exception 'admin or moderator role required' using errcode = '42501';
  end if;
  select to_jsonb(a) || jsonb_build_object(
           'vouches_given', (select count(*) from public.user_endorsements where endorser_id = p_user_id),
           'vouches_received', (select count(*) from public.user_endorsements where endorsee_id = p_user_id),
           'liability_locked_until', (select max(locked_until) from public.trust_vouch_liability
                                        where endorser_id = p_user_id and locked_until > now()))
    into v
    from public.user_authenticity a where a.user_id = p_user_id;
  return v;
end;
$$;

create or replace function public.trust_authenticity_distribution()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.has_any_role_jwt(array['admin'::public.app_role, 'moderator'::public.app_role]) then
    raise exception 'admin or moderator role required' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'levels', coalesce((select jsonb_object_agg(level::text, n) from (
                 select level, count(*) n from public.user_authenticity group by level) l), '{}'::jsonb),
    'computed', (select count(*) from public.user_authenticity where computed_at is not null),
    'members', (select count(*) from auth.users),
    'manual', (select count(*) from public.user_authenticity where manual_level is not null),
    'frozen', (select count(*) from public.user_authenticity where frozen),
    'would_freeze', (select count(*) from public.user_authenticity
                      where (components->>'would_freeze')::boolean),
    'vouches', (select count(*) from public.user_endorsements),
    'liability_locks', (select count(*) from public.trust_vouch_liability where locked_until > now()),
    'oldest_computed_at', (select min(computed_at) from public.user_authenticity)
  );
end;
$$;

revoke all on function public.trust_set_manual_level(uuid, smallint, text) from public, anon;
revoke all on function public.trust_user_authenticity(uuid)                from public, anon;
revoke all on function public.trust_authenticity_distribution()           from public, anon;
grant execute on function public.trust_set_manual_level(uuid, smallint, text) to authenticated;
grant execute on function public.trust_user_authenticity(uuid)                to authenticated;
grant execute on function public.trust_authenticity_distribution()           to authenticated;

-- ---------------------------------------------------------------------------
-- Postconditions
-- ---------------------------------------------------------------------------
do $verify$
declare
  v_n int;
begin
  if has_function_privilege('authenticated',
       'public.emit_user_activity(uuid, text, text, uuid, jsonb, integer, timestamptz)', 'execute') then
    raise exception 'authenticated can still mint activity points';
  end if;

  if has_function_privilege('authenticated', 'public.trust_recompute_user(uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.trust_compute_authenticity(uuid)', 'execute')
     or has_function_privilege('anon', 'public.trust_set_manual_level(uuid, smallint, text)', 'execute') then
    raise exception 'a trust compute/admin function is reachable by a member role';
  end if;

  select count(*) into v_n from public.user_trust_events
   where kind = 'endorsement_received' and ref_id is null;
  if v_n <> 0 then
    raise exception '% endorsement events still carry a NULL ref_id', v_n;
  end if;

  select count(*) into v_n from pg_trigger
   where tgrelid = 'public.user_endorsements'::regclass
     and tgname = 'trg_user_endorsements_enforce' and tgenabled <> 'D';
  if v_n <> 1 then
    raise exception 'vouch enforcement trigger missing';
  end if;

  select count(*) into v_n from cron.job where jobname = 'user_authenticity_recompute';
  if v_n <> 1 then
    raise exception 'expected exactly 1 user_authenticity_recompute cron job, found %', v_n;
  end if;

  -- Every config key the computation reads must exist.
  perform public.trust_cfg_num('ladder.l1.min_account_days');
  perform public.trust_cfg_num('ladder.l3.min_independent_circles');
  perform public.trust_cfg_num('vouching.monthly_budget');
  perform public.trust_cfg_num('detector.freeze_severity');
  perform public.trust_cfg_mode('gates.auto_freeze');
end
$verify$;
