-- Verein Querverbindung membership, revised statutes (Art. 4 Abs. 2-3) and legal name.
-- Delta on 99991796834374_association_memberships, which merged with the first draft
-- (board admits every applicant; optional auto-admission after an objection period).
-- Written as a delta, not an edit of that file, so it is correct whether or not the
-- first file has already been applied when this one lands.
--
--   Art. 4 Abs. 2: admission takes effect with the first paid fee; with a waived fee,
--                  with the board's confirmation.
--   Art. 4 Abs. 3: the board may revoke an admission within 30 days without reasons;
--                  paid fees are refunded in full (the edge function does the refund).
--
-- Still OFF: no flag changes, the maintenance cron stays disabled and unscheduled.

-- ===== 1. settings: revocation window replaces the objection period =====
alter table public.association_settings
  add column if not exists revocation_days integer not null default 30
    check (revocation_days between 1 and 365);
alter table public.association_settings
  drop column if exists admission_mode,
  drop column if exists objection_days;
grant update (revocation_days) on public.association_settings to authenticated;

-- ===== 2. memberships: admission date, revocation, refund =====
alter table public.association_memberships
  add column if not exists admitted_at timestamptz,
  add column if not exists decided_by uuid references auth.users(id) on delete set null,
  add column if not exists revoked_at timestamptz,
  add column if not exists refunded_at timestamptz;
create index if not exists association_memberships_decided_by_idx
  on public.association_memberships (decided_by);

alter table public.association_memberships drop constraint if exists association_memberships_status_check;
alter table public.association_memberships add constraint association_memberships_status_check
  check (status in ('pending', 'active', 'lapsed', 'cancelled', 'rejected', 'revoked'));

-- The flag has been off since the table was created, so this normally touches nothing.
update public.association_memberships
   set admitted_at = coalesce(approved_at, last_payment_at, applied_at)
 where status in ('active', 'lapsed') and admitted_at is null;

-- ===== 3. board decisions: confirm (waiver) / reject (pending) / revoke (window) =====
drop function if exists public.association_membership_decide(uuid, text, text, text);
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

-- ===== 4. register for the board =====
drop function if exists public.association_membership_list();
-- Names never leave this admin-gated function.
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

-- ===== 5. maintenance: end-of-year resignations only (auto-admission is gone) =====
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

update public.admin_automations
   set description = 'Daily: ends membership resignations (fee waived, no Stripe subscription) whose end of '
                     || 'fiscal year has passed. Disabled until membership goes live.'
 where slug = 'association_membership_maintenance';

-- ===== 6. inbox: fee-waiver requests and new members still revocable (no identity) =====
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

update public.triage_sources
   set label = 'Association members',
       capabilities = jsonb_build_object(
         'external_console', '/admin/verein',
         'external_console_note',
         'Membership is confidential: the board confirms waivers and may revoke new admissions '
         || '(with refund) on the association page.')
 where queue_key = 'association-membership';

-- ===== 7. postconditions =====
do $verify$
declare
  v_cols text;
  v_n int;
begin
  -- P1 the old four-argument decision function is gone, the new one is admin-gated
  if to_regprocedure('public.association_membership_decide(uuid,text,text,text)') is not null then
    raise exception 'P1 failed: old association_membership_decide signature still exists';
  end if;
  if position('has_role_jwt' in regexp_replace(pg_get_functiondef(
       'public.association_membership_decide(uuid,text,text)'::regprocedure),
       '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'P1 failed: association_membership_decide is not role-gated';
  end if;
  -- P2 anon reaches no membership data; members still cannot write controlled columns
  if has_table_privilege('anon', 'public.association_memberships', 'select')
     or has_table_privilege('anon', 'public.triage_src_association_membership', 'select')
     or has_function_privilege('anon', 'public.association_membership_list()', 'execute')
     or has_function_privilege('anon', 'public.association_membership_decide(uuid,text,text)', 'execute') then
    raise exception 'P2 failed: anon can reach membership data';
  end if;
  if has_column_privilege('authenticated', 'public.association_memberships', 'status', 'update')
     or has_column_privilege('authenticated', 'public.association_memberships', 'admitted_at', 'update')
     or has_column_privilege('authenticated', 'public.association_memberships', 'refunded_at', 'update') then
    raise exception 'P2 failed: authenticated can write a controlled membership column';
  end if;
  -- P3 the triage view still matches the union shape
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
  -- P5 still not live
  if exists (select 1 from public.admin_automations
              where slug = 'association_membership_maintenance' and enabled) then
    raise exception 'P5 failed: maintenance cron must stay disabled';
  end if;
end
$verify$;
