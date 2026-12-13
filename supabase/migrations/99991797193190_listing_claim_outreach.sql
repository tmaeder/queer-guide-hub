-- Listing claims: admin outreach batches, and the same sender on a daily schedule (shipped disabled).
--
-- An admin picks listings (organizations, venues, hotels) and we email each listed address one
-- claim link (listing_claim_invitations, origin 'outreach'). The email is a data notice: what we
-- publish, a link to manage or correct it, and "This isn't mine". Rules:
-- * one outreach email per listing, ever (unique index from 99991797183152);
-- * never to safety-gated listings, owned listings, suppressed or recently declined addresses;
-- * at most daily_cap (50) outreach sends per 24 hours, manual and automatic together;
-- * sending pauses itself on any complaint, or on >= 5% bounces over the last 100 outreach sends
--   (once 20 exist); an admin resumes it, and only sends after that count again.
-- run_listing_claim_outreach_auto() sends to listings older than 7 days. Its registry row is
-- disabled; enabling it lets the nightly sync_automations_to_cron create the job.

create table public.listing_claim_outreach_settings (
  id boolean primary key default true check (id),
  daily_cap integer not null default 50 check (daily_cap between 0 and 500),
  resumed_at timestamptz,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);
insert into public.listing_claim_outreach_settings default values;

create table public.listing_claim_invitation_batches (
  id uuid primary key default gen_random_uuid(),
  created_by uuid references auth.users(id) on delete set null,
  origin text not null check (origin in ('admin','auto')),
  requested_count integer not null default 0,
  sent_count integer not null default 0,
  created_at timestamptz not null default now()
);
alter table public.listing_claim_invitations add constraint listing_claim_invitations_batch_fk
  foreign key (batch_id) references public.listing_claim_invitation_batches(id) on delete set null not valid;
create index listing_claim_invitations_batch on public.listing_claim_invitations(batch_id) where batch_id is not null;
create index listing_claim_invitations_outreach_sent on public.listing_claim_invitations(sent_at desc) where origin = 'outreach';

alter table public.listing_claim_outreach_settings enable row level security;
alter table public.listing_claim_invitation_batches enable row level security;
revoke all on public.listing_claim_outreach_settings, public.listing_claim_invitation_batches from public, anon, authenticated;

-- 'admin' for a signed-in admin, 'service' for service_role or a session with no JWT (pg_cron), else null.
create function public.listing_claim_outreach_caller()
returns text language plpgsql stable set search_path = '' as $$
declare v_uid uuid := auth.uid(); v_claims jsonb;
begin
  if v_uid is not null then
    return case when public.is_admin(v_uid) then 'admin' end;
  end if;
  v_claims := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  if coalesce(v_claims->>'role', 'service_role') = 'service_role'
     and coalesce(current_setting('role', true), 'none') not in ('anon', 'authenticated') then
    return 'service';
  end if;
  return null;
end;
$$;

-- Outreach outbox rows are joined by key from the invitations (index lookups, not a LIKE scan).
create function public.listing_claim_outreach_state()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s public.listing_claim_outreach_settings; v_sent int; v_window int; v_bounces int; v_complaints int; v_reason text;
begin
  if public.listing_claim_outreach_caller() is null then raise exception 'Admin required' using errcode = '42501'; end if;
  select * into s from public.listing_claim_outreach_settings;
  select count(*) into v_sent from public.listing_claim_invitations
    where origin = 'outreach' and sent_at > now() - interval '24 hours';
  select count(*), count(*) filter (where r.status = 'bounced') into v_window, v_bounces from (
    select o.status from public.listing_claim_invitations i
      join public.email_outbox o on o.idempotency_key = 'listing-claim-outreach:' || i.id::text
    where i.origin = 'outreach' and (s.resumed_at is null or i.sent_at > s.resumed_at)
    order by i.sent_at desc limit 100) r;
  select count(*) into v_complaints from public.listing_claim_invitations i
    join public.email_outbox o on o.idempotency_key = 'listing-claim-outreach:' || i.id::text
    where i.origin = 'outreach' and (s.resumed_at is null or i.sent_at > s.resumed_at) and o.status = 'complained';
  v_reason := case
    when v_complaints > 0 then 'A recipient marked an outreach email as spam.'
    when v_window >= 20 and v_bounces * 20 >= v_window then
      format('%s of the last %s outreach emails bounced.', v_bounces, v_window)
  end;
  return jsonb_build_object('sent_24h', v_sent, 'cap', s.daily_cap, 'remaining', greatest(s.daily_cap - v_sent, 0),
    'paused', v_reason is not null, 'pause_reason', v_reason, 'complaints', v_complaints,
    'bounces', v_bounces, 'window', v_window, 'resumed_at', s.resumed_at);
end;
$$;

create function public.listing_claim_outreach_resume()
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if public.listing_claim_outreach_caller() is distinct from 'admin' then
    raise exception 'Admin required' using errcode = '42501';
  end if;
  update public.listing_claim_outreach_settings set resumed_at = now(), updated_at = now(), updated_by = auth.uid();
  return public.listing_claim_outreach_state();
end;
$$;

-- GRANTS (keep last)
revoke all on function public.listing_claim_outreach_caller(), public.listing_claim_outreach_state(),
  public.listing_claim_outreach_resume() from public, anon, authenticated;
grant execute on function public.listing_claim_outreach_state(), public.listing_claim_outreach_resume() to authenticated;
