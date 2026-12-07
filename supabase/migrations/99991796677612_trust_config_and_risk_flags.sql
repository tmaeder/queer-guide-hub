-- Trust & authenticity, phase 0: editable rules + suspicious-user flags.
--
-- Two things admins asked for before any scoring exists:
--   1. The thresholds of the planned authenticity ladder and the suspicious-
--      activity detector live as DATA (trust_config), edited at /admin/trust,
--      never as constants in a function body. Later phases (recompute, rule
--      detector, SybilRank, AI triage) read only from this table, so a change
--      takes effect on the next run with no deploy.
--   2. Admins and moderators can mark a user as suspicious (user_risk_flags).
--      The same table will receive automatic flags later (source rule/graph/ai),
--      so there is one list for every suspicion, human or machine.
--
-- Nothing here changes what any user can do yet. The mode switches are seeded
-- 'off' and no gate reads them in this migration; they exist so the dashboard
-- can show the full rule set from day one.
--
-- Privacy: a flag is never visible to the flagged user or to any other member.
-- Both tables have RLS enabled with NO policies and no table grants to anon or
-- authenticated; every read and write goes through a SECURITY DEFINER function
-- that checks the caller's role first.

-- ---------------------------------------------------------------------------
-- trust_config
-- ---------------------------------------------------------------------------
create table if not exists public.trust_config (
  key          text primary key check (key ~ '^[a-z0-9_.]+$'),
  category     text not null check (category in ('ladder','vouching','detector','gates')),
  kind         text not null check (kind in ('number','mode')),
  num_value    numeric,
  num_min      numeric,
  num_max      numeric,
  mode_value   text check (mode_value in ('off','dry_run','on')),
  label        text not null,
  description  text not null,
  sort_order   integer not null default 0,
  updated_by   uuid,
  updated_at   timestamptz not null default now(),
  constraint trust_config_kind_shape check (
    (kind = 'number' and num_value is not null and mode_value is null
       and num_min is not null and num_max is not null
       and num_value between num_min and num_max)
    or
    (kind = 'mode' and mode_value is not null and num_value is null)
  )
);

comment on table public.trust_config is
  'Editable thresholds for the user authenticity ladder and the suspicious-activity detector. Read by later scoring jobs; edited only through trust_config_set().';

create table if not exists public.trust_config_audit (
  id          bigint generated always as identity primary key,
  key         text not null,
  old_num     numeric,
  new_num     numeric,
  old_mode    text,
  new_mode    text,
  reason      text,
  changed_by  uuid,
  changed_at  timestamptz not null default now()
);

create index if not exists trust_config_audit_key_idx
  on public.trust_config_audit (key, changed_at desc);

alter table public.trust_config       enable row level security;
alter table public.trust_config_audit enable row level security;
revoke all on public.trust_config       from anon, authenticated;
revoke all on public.trust_config_audit from anon, authenticated;

insert into public.trust_config
  (key, category, kind, num_value, num_min, num_max, mode_value, label, description, sort_order)
values
  -- Ladder: level 1 "Aktiv"
  ('ladder.l1.min_account_days', 'ladder', 'number', 7, 0, 365, null,
   'Level 1: minimum account age (days)', 'How old an account must be before it counts as active.', 10),
  ('ladder.l1.min_active_days', 'ladder', 'number', 3, 0, 100, null,
   'Level 1: active days', 'Number of distinct days with activity.', 11),
  -- Ladder: level 2 "Vernetzt"
  ('ladder.l2.min_account_days', 'ladder', 'number', 30, 0, 730, null,
   'Level 2: minimum account age (days)', 'Account age required for level 2.', 20),
  ('ladder.l2.min_vouches', 'ladder', 'number', 2, 0, 20, null,
   'Level 2: vouches', 'Vouches from friends at level 2 or higher.', 21),
  ('ladder.l2.min_activity_score', 'ladder', 'number', 50, 0, 10000, null,
   'Level 2: minimum activity points', 'Points from user_community_score.', 22),
  -- Ladder: level 3 "Verbürgt"
  ('ladder.l3.min_account_days', 'ladder', 'number', 90, 0, 1825, null,
   'Level 3: minimum account age (days)', 'Account age required for level 3.', 30),
  ('ladder.l3.min_vouches', 'ladder', 'number', 4, 0, 50, null,
   'Level 3: vouches', 'Vouches from friends at level 2 or higher.', 31),
  ('ladder.l3.min_independent_circles', 'ladder', 'number', 2, 1, 10, null,
   'Level 3: independent friend circles', 'How many mutually independent circles the vouches must come from.', 32),
  ('ladder.l3.min_verified_actions', 'ladder', 'number', 1, 0, 50, null,
   'Level 3: verified actions', 'Geo-verified check-ins or accepted contributions.', 33),
  -- Vouching
  ('vouching.min_friendship_days', 'vouching', 'number', 14, 0, 365, null,
   'Vouching: minimum friendship age (days)', 'How long two people must have been friends before one may vouch for the other.', 40),
  ('vouching.monthly_budget', 'vouching', 'number', 3, 0, 50, null,
   'Vouching: monthly budget', 'Maximum vouches a person may give per month.', 41),
  ('vouching.liability_lock_days', 'vouching', 'number', 90, 0, 730, null,
   'Vouching: liability lock (days)', 'How long a voucher loses the right to vouch after someone they vouched for is confirmed fake.', 42),
  -- Detector
  ('detector.friend_requests_per_hour', 'detector', 'number', 20, 1, 1000, null,
   'Detector: friend requests per hour', 'An account sending more is flagged.', 50),
  ('detector.dms_to_strangers_per_hour', 'detector', 'number', 15, 1, 1000, null,
   'Detector: messages to strangers per hour', 'Direct messages to people who are not friends.', 51),
  ('detector.identical_message_recipients', 'detector', 'number', 10, 2, 1000, null,
   'Detector: identical message recipients', 'The same text (compared as a hash) sent to this many recipients.', 52),
  ('detector.accounts_per_ip_per_day', 'detector', 'number', 4, 1, 100, null,
   'Detector: new accounts per IP per day', 'Sign-ups from the same IP prefix.', 53),
  ('detector.max_travel_kmh', 'detector', 'number', 900, 100, 5000, null,
   'Detector: maximum travel speed (km/h)', 'Faster than this between two check-ins counts as impossible.', 54),
  ('detector.freeze_severity', 'detector', 'number', 3, 1, 5, null,
   'Detector: freeze severity', 'Open flags at or above this severity freeze the level.', 55),
  -- Gates (off until measured in dry_run)
  ('gates.dating_min_level', 'gates', 'mode', null, null, null, 'off',
   'Gate: dating filter by level', 'Lets members see only profiles at level 2 or higher.', 60),
  ('gates.dm_limit_new_accounts', 'gates', 'mode', null, null, null, 'off',
   'Gate: message limit for new accounts', 'Limits messages from level-0 accounts to strangers.', 61),
  ('gates.auto_freeze', 'gates', 'mode', null, null, null, 'off',
   'Gate: automatic freeze', 'Freezes the level automatically while flags are open.', 62),
  ('gates.ai_triage', 'gates', 'mode', null, null, null, 'off',
   'Gate: AI triage', 'AI summarises flagged cases for moderators. It never decides.', 63)
on conflict (key) do nothing;

-- ---------------------------------------------------------------------------
-- user_risk_flags
-- ---------------------------------------------------------------------------
create table if not exists public.user_risk_flags (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null,
  source       text not null check (source in ('manual','rule','graph','ai')),
  reason_code  text not null check (reason_code in (
                 'fake_profile','spam','scam','harassment','bot',
                 'ban_evasion','impersonation','underage_suspected','other')),
  severity     smallint not null default 2 check (severity between 1 and 5),
  status       text not null default 'open' check (status in ('open','confirmed','dismissed')),
  note         text check (note is null or length(note) <= 2000),
  evidence     jsonb not null default '{}'::jsonb,
  created_by   uuid,
  created_at   timestamptz not null default now(),
  expires_at   timestamptz,
  resolved_by  uuid,
  resolved_at  timestamptz,
  resolution_note text check (resolution_note is null or length(resolution_note) <= 2000),
  constraint user_risk_flags_resolution_shape check (
    (status = 'open' and resolved_at is null)
    or (status <> 'open' and resolved_at is not null)
  )
);

create index if not exists user_risk_flags_user_idx
  on public.user_risk_flags (user_id, created_at desc);
create index if not exists user_risk_flags_open_idx
  on public.user_risk_flags (created_at desc) where status = 'open';

alter table public.user_risk_flags enable row level security;
revoke all on public.user_risk_flags from anon, authenticated;

comment on table public.user_risk_flags is
  'Suspicion flags on users, manual or automatic. Never shown to the flagged user or other members. Read/write only via admin/moderator RPCs.';

-- ---------------------------------------------------------------------------
-- RPCs
-- ---------------------------------------------------------------------------
create or replace function public.trust_config_list()
returns setof public.trust_config
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.has_any_role_jwt(array['admin'::public.app_role, 'moderator'::public.app_role]) then
    raise exception 'admin or moderator role required' using errcode = '42501';
  end if;
  return query select * from public.trust_config order by sort_order, key;
end;
$$;

create or replace function public.trust_config_set(
  p_key    text,
  p_num    numeric default null,
  p_mode   text    default null,
  p_reason text    default null
)
returns public.trust_config
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_row public.trust_config;
  v_out public.trust_config;
begin
  if not public.has_role_jwt('admin'::public.app_role) then
    raise exception 'admin role required' using errcode = '42501';
  end if;

  select * into v_row from public.trust_config where key = p_key for update;
  if not found then
    raise exception 'unknown trust_config key %', p_key using errcode = '22023';
  end if;

  if v_row.kind = 'number' then
    if p_num is null or p_mode is not null then
      raise exception 'key % takes a number', p_key using errcode = '22023';
    end if;
    if p_num < v_row.num_min or p_num > v_row.num_max then
      raise exception 'value % for % outside [%, %]', p_num, p_key, v_row.num_min, v_row.num_max
        using errcode = '22023';
    end if;
  else
    if p_mode is null or p_num is not null or p_mode not in ('off','dry_run','on') then
      raise exception 'key % takes off, dry_run or on', p_key using errcode = '22023';
    end if;
  end if;

  update public.trust_config
     set num_value  = case when kind = 'number' then p_num else null end,
         mode_value = case when kind = 'mode' then p_mode else null end,
         updated_by = auth.uid(),
         updated_at = now()
   where key = p_key
  returning * into v_out;

  insert into public.trust_config_audit (key, old_num, new_num, old_mode, new_mode, reason, changed_by)
  values (p_key, v_row.num_value, v_out.num_value, v_row.mode_value, v_out.mode_value,
          nullif(btrim(coalesce(p_reason, '')), ''), auth.uid());

  return v_out;
end;
$$;

create or replace function public.trust_config_audit_list(p_limit integer default 50)
returns setof public.trust_config_audit
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.has_any_role_jwt(array['admin'::public.app_role, 'moderator'::public.app_role]) then
    raise exception 'admin or moderator role required' using errcode = '42501';
  end if;
  return query
    select * from public.trust_config_audit
     order by changed_at desc
     limit least(greatest(coalesce(p_limit, 50), 1), 500);
end;
$$;

create or replace function public.user_risk_flag_add(
  p_user_id     uuid,
  p_reason_code text,
  p_severity    smallint    default 2,
  p_note        text        default null,
  p_expires_at  timestamptz default null
)
returns uuid
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not public.has_any_role_jwt(array['admin'::public.app_role, 'moderator'::public.app_role]) then
    raise exception 'admin or moderator role required' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where user_id = p_user_id) then
    raise exception 'unknown user' using errcode = '22023';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'cannot flag yourself' using errcode = '22023';
  end if;
  if p_expires_at is not null and p_expires_at <= now() then
    raise exception 'expires_at must be in the future' using errcode = '22023';
  end if;

  insert into public.user_risk_flags (user_id, source, reason_code, severity, note, created_by, expires_at)
  values (p_user_id, 'manual', p_reason_code, coalesce(p_severity, 2),
          nullif(btrim(coalesce(p_note, '')), ''), auth.uid(), p_expires_at)
  returning id into v_id;

  return v_id;
end;
$$;

create or replace function public.user_risk_flag_resolve(
  p_id     uuid,
  p_status text,
  p_note   text default null
)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  if not public.has_any_role_jwt(array['admin'::public.app_role, 'moderator'::public.app_role]) then
    raise exception 'admin or moderator role required' using errcode = '42501';
  end if;
  if p_status not in ('open','confirmed','dismissed') then
    raise exception 'status must be open, confirmed or dismissed' using errcode = '22023';
  end if;

  update public.user_risk_flags
     set status          = p_status,
         resolved_by     = case when p_status = 'open' then null else auth.uid() end,
         resolved_at     = case when p_status = 'open' then null else now() end,
         resolution_note = case when p_status = 'open' then null
                                else nullif(btrim(coalesce(p_note, '')), '') end
   where id = p_id;

  if not found then
    raise exception 'unknown flag' using errcode = '22023';
  end if;
end;
$$;

-- One list for the dashboard and the user sheet. p_user_id narrows to one
-- user; p_status null means every status.
create or replace function public.user_risk_flags_list(
  p_status  text    default 'open',
  p_user_id uuid    default null,
  p_limit   integer default 100
)
returns table (
  id              uuid,
  user_id         uuid,
  display_name    text,
  username        text,
  avatar_url      text,
  source          text,
  reason_code     text,
  severity        smallint,
  status          text,
  note            text,
  evidence        jsonb,
  created_by      uuid,
  created_by_name text,
  created_at      timestamptz,
  expires_at      timestamptz,
  resolved_at     timestamptz,
  resolution_note text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  if not public.has_any_role_jwt(array['admin'::public.app_role, 'moderator'::public.app_role]) then
    raise exception 'admin or moderator role required' using errcode = '42501';
  end if;
  return query
    select f.id, f.user_id, p.display_name, p.username, p.avatar_url,
           f.source, f.reason_code, f.severity, f.status, f.note, f.evidence,
           f.created_by, cb.display_name, f.created_at, f.expires_at,
           f.resolved_at, f.resolution_note
      from public.user_risk_flags f
      left join public.profiles p  on p.user_id  = f.user_id
      left join public.profiles cb on cb.user_id = f.created_by
     where (p_status  is null or f.status  = p_status)
       and (p_user_id is null or f.user_id = p_user_id)
     order by (f.status = 'open') desc, f.severity desc, f.created_at desc
     limit least(greatest(coalesce(p_limit, 100), 1), 500);
end;
$$;

-- Counts for the dashboard header. Expired open flags are counted apart so an
-- old manual flag nobody revisited does not read as live suspicion.
create or replace function public.trust_admin_overview()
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

  select jsonb_build_object(
    'open',               count(*) filter (where status = 'open' and (expires_at is null or expires_at > now())),
    'open_expired',       count(*) filter (where status = 'open' and expires_at <= now()),
    'open_users',         count(distinct user_id) filter (where status = 'open' and (expires_at is null or expires_at > now())),
    'new_24h',            count(*) filter (where created_at > now() - interval '24 hours'),
    'new_7d',             count(*) filter (where created_at > now() - interval '7 days'),
    'confirmed_90d',      count(*) filter (where status = 'confirmed' and resolved_at > now() - interval '90 days'),
    'dismissed_90d',      count(*) filter (where status = 'dismissed' and resolved_at > now() - interval '90 days'),
    'by_source',          coalesce((select jsonb_object_agg(source, n) from (
                             select source, count(*) n from public.user_risk_flags
                              where status = 'open' group by source) s), '{}'::jsonb),
    'by_reason',          coalesce((select jsonb_object_agg(reason_code, n) from (
                             select reason_code, count(*) n from public.user_risk_flags
                              where status = 'open' group by reason_code) r), '{}'::jsonb)
  ) into v
  from public.user_risk_flags;

  -- Contribution tiers (the existing visitor..guardian ladder). The separate
  -- authenticity ladder does not exist yet; it is reported here once it does.
  v := v || jsonb_build_object(
    'contribution_tiers',
    coalesce((select jsonb_object_agg(tier, n) from (
       select tier, count(*) n from public.user_trust_tiers group by tier) t), '{}'::jsonb)
  );

  return v;
end;
$$;

-- Grants: authenticated may call; each function checks the role itself.
revoke all on function public.trust_config_list()                                   from public, anon;
revoke all on function public.trust_config_set(text, numeric, text, text)          from public, anon;
revoke all on function public.trust_config_audit_list(integer)                      from public, anon;
revoke all on function public.user_risk_flag_add(uuid, text, smallint, text, timestamptz) from public, anon;
revoke all on function public.user_risk_flag_resolve(uuid, text, text)              from public, anon;
revoke all on function public.user_risk_flags_list(text, uuid, integer)             from public, anon;
revoke all on function public.trust_admin_overview()                                from public, anon;

grant execute on function public.trust_config_list()                                   to authenticated;
grant execute on function public.trust_config_set(text, numeric, text, text)          to authenticated;
grant execute on function public.trust_config_audit_list(integer)                      to authenticated;
grant execute on function public.user_risk_flag_add(uuid, text, smallint, text, timestamptz) to authenticated;
grant execute on function public.user_risk_flag_resolve(uuid, text, text)              to authenticated;
grant execute on function public.user_risk_flags_list(text, uuid, integer)             to authenticated;
grant execute on function public.trust_admin_overview()                                to authenticated;

-- ---------------------------------------------------------------------------
-- Postconditions
-- ---------------------------------------------------------------------------
do $verify$
declare
  v_n integer;
begin
  select count(*) into v_n from public.trust_config;
  if v_n < 22 then
    raise exception 'trust_config seeded % rows, expected >= 22', v_n;
  end if;

  select count(*) into v_n
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relname in ('trust_config','trust_config_audit','user_risk_flags')
     and c.relrowsecurity;
  if v_n <> 3 then
    raise exception 'RLS not enabled on all three trust tables (% of 3)', v_n;
  end if;

  if has_table_privilege('anon', 'public.user_risk_flags', 'select')
     or has_table_privilege('authenticated', 'public.user_risk_flags', 'select') then
    raise exception 'user_risk_flags is readable by anon or authenticated';
  end if;

  if has_function_privilege('anon', 'public.user_risk_flags_list(text, uuid, integer)', 'execute')
     or has_function_privilege('anon', 'public.user_risk_flag_add(uuid, text, smallint, text, timestamptz)', 'execute')
     or has_function_privilege('anon', 'public.trust_config_set(text, numeric, text, text)', 'execute') then
    raise exception 'anon can execute a trust admin function';
  end if;

  select count(*) into v_n from public.trust_config where kind = 'mode' and mode_value <> 'off';
  if v_n <> 0 then
    raise exception '% gate(s) seeded on; every gate must start off', v_n;
  end if;
end
$verify$;
