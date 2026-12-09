-- Online membership of Verein Querverbindung (Art. 60 ff. ZGB), the association behind
-- the Queer Guide platform. The legal name is deliberately neutral: nothing on a bank or
-- card statement may say "queer" (outing risk), so Stripe shows QUERVERBINDUNG BEITRAG.
--
-- Statutes this implements:
--   Art. 3  categories aktiv (natural persons, vote) / foerder (natural + legal persons,
--           no vote); the board (Vorstand) may reduce or waive the fee.
--   Art. 4  Abs. 2: admission takes effect with the first paid fee; with a waived fee,
--           with the board's confirmation. Abs. 3: the board may revoke an admission
--           within 30 days without reasons; paid fees are refunded in full.
--   Art. 5  electronic resignation -> effective at the end of the fiscal year.
--   Art. 13 the member register is confidential; a name is shown only with consent.
--
-- Sensitivity: membership in a queer association is itself sensitive data. Nothing here
-- is readable by anon. A member reads only their own row. The board (role admin) reads
-- everything. Moderators see only an anonymous count in the inbox (the triage view carries
-- no name, no email, no user id).
--
-- The whole feature is OFF until the association's own Stripe account exists:
--   * frontend   VITE_ASSOCIATION_MEMBERSHIP=true
--   * functions  ASSOCIATION_MEMBERSHIP_ENABLED=true
-- The maintenance cron is registered DISABLED and is not scheduled.

-- ===== 1. settings (one row; fees are placeholders until the general assembly sets them) =====
create table if not exists public.association_settings (
  id boolean primary key default true check (id),
  -- Art. 4 Abs. 3: the window in which the board may revoke an admission.
  revocation_days integer not null default 30 check (revocation_days between 1 and 365),
  fee_aktiv_cents integer not null default 5000 check (fee_aktiv_cents >= 0),
  fee_foerder_cents integer not null default 10000 check (fee_foerder_cents >= 0),
  fee_reduziert_cents integer not null default 2000 check (fee_reduziert_cents >= 0),
  fiscal_year_end_month smallint not null default 12 check (fiscal_year_end_month between 1 and 12),
  updated_at timestamptz not null default now()
);
insert into public.association_settings (id) values (true) on conflict (id) do nothing;

alter table public.association_settings enable row level security;
revoke all on public.association_settings from anon, authenticated;
-- Fees are public information on /verein.
grant select on public.association_settings to anon, authenticated;
grant update (revocation_days, fee_aktiv_cents, fee_foerder_cents,
              fee_reduziert_cents, fiscal_year_end_month, updated_at)
  on public.association_settings to authenticated;
grant all on public.association_settings to service_role;

drop policy if exists association_settings_read on public.association_settings;
create policy association_settings_read on public.association_settings
  for select to anon, authenticated using (true);
drop policy if exists association_settings_board_update on public.association_settings;
create policy association_settings_board_update on public.association_settings
  for update to authenticated
  using (public.has_role_jwt('admin'::public.app_role))
  with check (public.has_role_jwt('admin'::public.app_role));

-- ===== 2. memberships =====
create table if not exists public.association_memberships (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  kategorie text not null check (kategorie in ('aktiv', 'foerder')),
  status text not null default 'pending'
    check (status in ('pending', 'active', 'lapsed', 'cancelled', 'rejected', 'revoked')),
  jahresbeitrag_cents integer not null check (jahresbeitrag_cents >= 0),
  beitrag_modus text not null default 'standard'
    check (beitrag_modus in ('standard', 'reduziert', 'erlassen')),
  -- A legal person can only be a supporting member (Art. 3).
  organisation_name text check (organisation_name is null or kategorie = 'foerder'),
  stripe_customer_id text unique,
  stripe_subscription_id text unique,
  last_payment_at timestamptz,
  paid_through timestamptz,
  -- When the membership began (first paid fee, or waiver confirmed). Starts the window.
  admitted_at timestamptz,
  -- Board confirmation of a fee waiver (Art. 4 Abs. 2, second half).
  approved_by uuid references auth.users(id) on delete set null,
  approved_at timestamptz,
  -- Any board decision (confirm, reject, revoke).
  decided_by uuid references auth.users(id) on delete set null,
  decided_at timestamptz,
  decision_note text,
  revoked_at timestamptz,
  -- Set once Stripe confirmed the full refund after a revocation.
  refunded_at timestamptz,
  consent_public_name boolean not null default false,
  applied_at timestamptz not null default now(),
  cancel_requested_at timestamptz,
  ends_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint association_memberships_waiver_is_zero
    check ((beitrag_modus = 'erlassen') = (jahresbeitrag_cents = 0))
);
create index if not exists association_memberships_status_idx
  on public.association_memberships (status, applied_at);
create index if not exists association_memberships_approved_by_idx
  on public.association_memberships (approved_by);
create index if not exists association_memberships_decided_by_idx
  on public.association_memberships (decided_by);

alter table public.association_memberships enable row level security;
alter table public.association_memberships force row level security;

-- A new relation in public inherits anon/authenticated grants by default.
revoke all on public.association_memberships from anon, authenticated;
grant select on public.association_memberships to authenticated;
-- The only column a member writes directly is their naming consent (Art. 13).
-- Status, fee and Stripe ids change only through the service role or the board RPC.
grant update (consent_public_name, updated_at) on public.association_memberships to authenticated;
grant all on public.association_memberships to service_role;

drop policy if exists association_memberships_read on public.association_memberships;
create policy association_memberships_read on public.association_memberships
  for select to authenticated
  using (user_id = (select auth.uid()) or public.has_role_jwt('admin'::public.app_role));

drop policy if exists association_memberships_own_consent on public.association_memberships;
create policy association_memberships_own_consent on public.association_memberships
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- ===== 3. board decisions (admin only; the edge function does the Stripe refund) =====
--   confirm  a fee-waiver application -> active (Art. 4 Abs. 2, second half)
--   reject   a pending application (nobody is admitted yet, nothing was paid)
--   revoke   an admission within revocation_days -> revoked (Art. 4 Abs. 3). Repeating
--            it on a revoked row whose refund has not been confirmed returns the row
--            unchanged, so a failed refund can be retried.
create or replace function public.association_membership_decide(
  p_id uuid,
  p_decision text,
  p_note text default null
) returns public.association_memberships
language plpgsql security definer set search_path to 'public' as $fn$
declare
  v_row public.association_memberships;
  v_days integer;
begin
  if not public.has_role_jwt('admin'::public.app_role) then
    raise exception 'unauthorized' using errcode = '42501';
  end if;
  if p_decision not in ('confirm', 'reject', 'revoke') then
    raise exception 'decision must be confirm, reject or revoke' using errcode = '22023';
  end if;

  select * into v_row from public.association_memberships where id = p_id for update;
  if not found then
    raise exception 'membership % not found', p_id using errcode = 'P0002';
  end if;

  if p_decision = 'confirm' then
    if v_row.status <> 'pending' then
      raise exception 'only a pending application can be confirmed' using errcode = '22023';
    end if;
    -- A paid applicant is admitted by the payment itself; the board only confirms waivers.
    update public.association_memberships
       set status = 'active', beitrag_modus = 'erlassen', jahresbeitrag_cents = 0,
           admitted_at = now(), approved_by = (select auth.uid()), approved_at = now(),
           decided_by = (select auth.uid()), decided_at = now(), decision_note = p_note,
           updated_at = now()
     where id = p_id returning * into v_row;
    return v_row;
  end if;

  if p_decision = 'reject' then
    if v_row.status <> 'pending' then
      raise exception 'only a pending application can be rejected; revoke an admission instead'
        using errcode = '22023';
    end if;
    update public.association_memberships
       set status = 'rejected', decided_by = (select auth.uid()), decided_at = now(),
           decision_note = p_note, updated_at = now()
     where id = p_id returning * into v_row;
    return v_row;
  end if;

  -- revoke
  if v_row.status = 'revoked' and v_row.refunded_at is null then
    return v_row;  -- retry of a refund that did not go through
  end if;
  select revocation_days into v_days from public.association_settings where id;
  if v_row.status not in ('active', 'lapsed') or v_row.admitted_at is null
     or v_row.admitted_at < now() - make_interval(days => v_days) then
    raise exception 'an admission can only be revoked within % days', v_days using errcode = '22023';
  end if;
  update public.association_memberships
     set status = 'revoked', revoked_at = now(), decided_by = (select auth.uid()),
         decided_at = now(), decision_note = p_note, updated_at = now()
   where id = p_id returning * into v_row;
  return v_row;
end
$fn$;
revoke all on function public.association_membership_decide(uuid, text, text) from public, anon;
grant execute on function public.association_membership_decide(uuid, text, text) to authenticated;

-- The board needs to know who applied; names never leave this admin-gated function.
create or replace function public.association_membership_list()
returns table (
  id uuid, user_id uuid, display_name text, email text, kategorie text, status text,
  beitrag_modus text, jahresbeitrag_cents integer, organisation_name text,
  consent_public_name boolean, paid_through timestamptz, last_payment_at timestamptz,
  applied_at timestamptz, admitted_at timestamptz, revocable_until timestamptz,
  decision_note text, ends_at timestamptz, revoked_at timestamptz, refunded_at timestamptz,
  has_subscription boolean
)
language plpgsql stable security definer set search_path to 'public' as $fn$
begin
  if not public.has_role_jwt('admin'::public.app_role) then
    raise exception 'unauthorized' using errcode = '42501';
  end if;
  return query
  select m.id, m.user_id, p.display_name::text, u.email::text, m.kategorie, m.status,
         m.beitrag_modus, m.jahresbeitrag_cents, m.organisation_name, m.consent_public_name,
         m.paid_through, m.last_payment_at, m.applied_at, m.admitted_at,
         m.admitted_at + make_interval(days => s.revocation_days),
         m.decision_note, m.ends_at, m.revoked_at, m.refunded_at,
         m.stripe_subscription_id is not null
    from public.association_memberships m
    join auth.users u on u.id = m.user_id
    left join public.profiles p on p.user_id = m.user_id
    cross join public.association_settings s
   order by (m.status = 'pending') desc, m.applied_at desc;
end
$fn$;
revoke all on function public.association_membership_list() from public, anon;
grant execute on function public.association_membership_list() to authenticated;

-- ===== 4. end-of-year resignations (cron, registered disabled) =====
create or replace function public.run_association_membership_maintenance()
returns jsonb language plpgsql security definer set search_path to 'public' as $fn$
declare
  v_ended int := 0;
begin
  -- Resignations without a Stripe subscription (waived fee) end here; the rest end via
  -- customer.subscription.deleted. Both are idempotent.
  update public.association_memberships
     set status = 'cancelled', updated_at = now()
   where status in ('active', 'lapsed', 'pending') and ends_at is not null and ends_at <= now();
  get diagnostics v_ended = row_count;
  return jsonb_build_object('ended', v_ended);
end
$fn$;
revoke all on function public.run_association_membership_maintenance() from public, anon, authenticated;

insert into public.admin_automations
  (name, slug, action, enabled, trigger, schedule, conditions, managed_by, description, auto_pause_threshold)
values (
  'Association membership maintenance', 'association_membership_maintenance',
  jsonb_build_object('type', 'cron',
                     'command', 'SELECT public.run_association_membership_maintenance()',
                     'jobname', 'association_membership_maintenance'),
  false, '{"type":"schedule"}'::jsonb, '15 2 * * *', '[]'::jsonb, 'system',
  'Daily: ends membership resignations (fee waived, no Stripe subscription) whose end of '
  || 'fiscal year has passed. Disabled until the association Stripe account exists.',
  3
)
on conflict (slug) do nothing;

-- ===== 5. inbox: an anonymous queue, decided on /admin/verein =====
create or replace view public.triage_src_association_membership as
select m.id,
       'association-membership'::text as queue_type,
       'membership'::text as content_type,
       (case when m.status = 'pending' then 'Fee waiver request · ' || m.kategorie
             else 'New member · ' || m.kategorie end)::text as title,
       (case when m.status = 'pending' then 'confirm or reject'
             else 'revocable until '
                  || to_char(m.admitted_at + make_interval(days => s.revocation_days), 'YYYY-MM-DD')
        end)::text as subtitle,
       m.status::text as status,
       1.00::numeric(3,2) as confidence_score,
       coalesce(m.admitted_at, m.applied_at) as created_at,
       'association'::text as source,
       m.id as entity_id,
       'association_memberships'::text as entity_table,
       false as has_diff,
       null::uuid as reporter_id,
       jsonb_build_object('kategorie', m.kategorie, 'beitrag_modus', m.beitrag_modus) as meta,
       null::text as flag_type,
       '{}'::jsonb as risk_flags
  from public.association_memberships m
 cross join public.association_settings s
 where (m.status = 'pending' and m.beitrag_modus = 'erlassen')
    or (m.status in ('active', 'lapsed')
        and m.admitted_at > now() - make_interval(days => s.revocation_days));

revoke all on public.triage_src_association_membership from anon, authenticated;

insert into public.triage_sources
  (queue_key, view_name, label, priority_weight, sla_hours, count_key, capabilities, active,
   count_prefix, low_confidence_weight)
values ('association-membership', 'triage_src_association_membership', 'Association members',
        30, 720, 'association_applications',
        jsonb_build_object('external_console', '/admin/verein',
                           'external_console_note',
                           'Membership is confidential: the board confirms waivers and may revoke '
                           || 'new admissions (with refund) on the association page.'),
        true, 'review_', 1)
on conflict (queue_key) do update
  set view_name = excluded.view_name, label = excluded.label, active = true,
      capabilities = excluded.capabilities;

-- ===== 6. postconditions =====
do $verify$
declare
  v_cols text;
  v_n int;
begin
  -- P1 anon reaches no membership data
  if has_table_privilege('anon', 'public.association_memberships', 'select')
     or has_table_privilege('anon', 'public.triage_src_association_membership', 'select') then
    raise exception 'P1 failed: anon can read membership data';
  end if;
  -- P2 a member cannot write status, fee or Stripe ids
  if has_column_privilege('authenticated', 'public.association_memberships', 'status', 'update')
     or has_column_privilege('authenticated', 'public.association_memberships', 'jahresbeitrag_cents', 'update')
     or has_column_privilege('authenticated', 'public.association_memberships', 'stripe_subscription_id', 'update')
     or has_table_privilege('authenticated', 'public.association_memberships', 'insert')
     or has_table_privilege('authenticated', 'public.association_memberships', 'delete') then
    raise exception 'P2 failed: authenticated can write a controlled membership column';
  end if;
  -- P3 the triage view matches the union shape column for column
  select string_agg(a.attname || ':' || a.atttypid::regtype::text, ',' order by a.attnum) into v_cols
    from pg_attribute a where a.attrelid = 'public.triage_src_association_membership'::regclass and a.attnum > 0;
  if v_cols is distinct from (
       select string_agg(a.attname || ':' || a.atttypid::regtype::text, ',' order by a.attnum)
         from pg_attribute a where a.attrelid = 'public.triage_src_entity_links'::regclass and a.attnum > 0) then
    raise exception 'P3 failed: column shape differs from triage_src_entity_links: %', v_cols;
  end if;
  -- P4 the union of every active source still executes
  select coalesce((public.triage_queue_signals()->>'probe_ok')::boolean, false)::int into v_n;
  if v_n <> 1 then
    raise exception 'P4 failed: triage_queue_signals probe is not ok: %', public.triage_queue_signals();
  end if;
  -- P5 nothing goes live with this migration
  if exists (select 1 from public.admin_automations
              where slug = 'association_membership_maintenance' and enabled) then
    raise exception 'P5 failed: maintenance cron must stay disabled until the association account exists';
  end if;
end
$verify$;
