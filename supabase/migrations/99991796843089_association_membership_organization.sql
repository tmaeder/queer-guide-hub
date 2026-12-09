-- Verein Querverbindung: a supporting member joining as a legal person can link the
-- membership to an existing organisation record (business spine) instead of free text.
-- The edge function only accepts an organisation id that exists and copies its name into
-- organisation_name; the board sees the link in the register.

alter table public.association_memberships
  add column if not exists organization_id uuid references public.organizations(id) on delete set null;
create index if not exists association_memberships_organization_id_idx
  on public.association_memberships (organization_id);

-- A linked organisation is a supporting membership, like the free-text name.
alter table public.association_memberships drop constraint if exists association_memberships_org_link_foerder;
alter table public.association_memberships add constraint association_memberships_org_link_foerder
  check (organization_id is null or kategorie = 'foerder');

-- Board register: return the link.
drop function if exists public.association_membership_list();
-- Names never leave this admin-gated function.
create or replace function public.association_membership_list()
returns table (
  id uuid, user_id uuid, display_name text, email text, kategorie text, status text,
  beitrag_modus text, jahresbeitrag_cents integer, organisation_name text,
  consent_public_name boolean, organization_id uuid, organization_slug text,
  paid_through timestamptz, last_payment_at timestamptz,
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
         m.organization_id, o.slug::text,
         m.paid_through, m.last_payment_at, m.applied_at, m.admitted_at,
         m.admitted_at + make_interval(days => s.revocation_days),
         m.decision_note, m.ends_at, m.revoked_at, m.refunded_at,
         m.stripe_subscription_id is not null
    from public.association_memberships m
    join auth.users u on u.id = m.user_id
    left join public.profiles p on p.user_id = m.user_id
    left join public.organizations o on o.id = m.organization_id
    cross join public.association_settings s
   order by (m.status = 'pending') desc, m.applied_at desc;
end
$fn$;
revoke all on function public.association_membership_list() from public, anon;
grant execute on function public.association_membership_list() to authenticated;


do $verify$
begin
  if has_column_privilege('authenticated', 'public.association_memberships', 'organization_id', 'update') then
    raise exception 'P1 failed: members must not set organization_id directly';
  end if;
  if has_function_privilege('anon', 'public.association_membership_list()', 'execute') then
    raise exception 'P2 failed: anon can call the member register';
  end if;
  if position('has_role_jwt' in regexp_replace(pg_get_functiondef(
       'public.association_membership_list()'::regprocedure),
       '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'P3 failed: association_membership_list is not role-gated';
  end if;
end
$verify$;
