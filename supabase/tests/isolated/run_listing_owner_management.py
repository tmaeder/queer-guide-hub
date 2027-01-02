#!/usr/bin/env python3
"""Exercise ownership RPCs and RLS against PostgreSQL, with no production writes."""
import os
os.environ.setdefault('LC_ALL', 'C')  # macOS: postmaster refuses to start without a locale
from pathlib import Path
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[3]
PG = Path(os.environ.get('PG_BINDIR', '/opt/homebrew/opt/postgresql@17/bin'))
SCHEMA = r"""
create role anon;
create role authenticated;
create role service_role bypassrls;  -- as in Supabase
create schema auth;
create table auth.users(id uuid primary key, email_confirmed_at timestamptz, email text);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
grant usage on schema auth to authenticated,anon;
grant execute on function auth.uid() to authenticated,anon;
create function public.is_admin(user_id uuid) returns boolean language sql stable as $$ select user_id='00000000-0000-0000-0000-000000000003'::uuid $$;
create type public.app_role as enum ('admin','moderator','editor');
create function public.has_role(_user_id uuid,_role public.app_role) returns boolean language sql stable as $$ select _role='admin' and public.is_admin(_user_id) $$;
create table public.organizations(id uuid primary key, name text, description text, website text, phone text, email text, address text, archived_at timestamptz,slug text, status text default 'active', duplicate_of_id uuid, updated_at timestamptz default now(), safety_gated boolean default false);
create table public.venues(like public.organizations including all);
alter table public.venues drop column status;
create table public.hotels(like public.venues including all);
create table public.group_memberships(group_id uuid,user_id uuid,role text);
grant select on public.group_memberships to authenticated;
create table public.events(id uuid primary key, group_id uuid,created_by uuid,title text, description text, website text, ticket_url text, start_date timestamptz, end_date timestamptz, slug text, status text default 'published',duplicate_of_id uuid,updated_at timestamptz default now());
create table public.marketplace_listings(id uuid primary key, title text, description text, website text, external_url text, price numeric, currency text, slug text,status text default 'active',duplicate_of_id uuid,updated_at timestamptz default now());
insert into auth.users(id,email_confirmed_at) values ('00000000-0000-0000-0000-000000000001',now()),('00000000-0000-0000-0000-000000000002',now()),('00000000-0000-0000-0000-000000000003',now()),('00000000-0000-0000-0000-000000000004',null);
update auth.users set email=id::text||'@example.org';
do $$declare t text;begin
 foreach t in array array['organizations','venues','events','marketplace_listings','hotels'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('grant select,update,delete on public.%I to authenticated',t);
  execute format('create policy legacy_allow on public.%I for all to authenticated using(true) with check(true)',t);
 end loop;
end$$;

insert into public.organizations(id,name,slug) values('10000000-0000-0000-0000-000000000001','Test org','test-org');
insert into public.venues(id,name,slug) values('10000000-0000-0000-0000-000000000001','Test venue','test-venue');
insert into public.hotels(id,name,slug) values('10000000-0000-0000-0000-000000000001','Test hotel','test-hotel');
insert into public.events(id,title,slug,start_date,end_date) values('10000000-0000-0000-0000-000000000001','Test event','test-event','2026-12-20T12:00:00Z','2026-12-20T13:00:00Z');
insert into public.marketplace_listings(id,title,slug,price,currency) values('10000000-0000-0000-0000-000000000001','Test product','test-product',12,'CHF');
create schema api_private;
create table public.content_revisions(id bigserial primary key, seq bigint, source_table text, source_id uuid, op char default 'U', before jsonb, after jsonb, changed_fields text[], actor_kind text, actor_id uuid, actor text, created_at timestamptz default now());
create table public.profiles(user_id uuid primary key, privacy_settings jsonb default '{}', is_test_account boolean default false);
create table public.test_email_log(key text, recipient text, payload jsonb, template text, user_id uuid);
create function public.email_enqueue(p_key text,p_recipient text,p_payload jsonb,p_template text default null,p_expires timestamptz default null,p_user uuid default null)
returns void language sql as $$ insert into public.test_email_log values(p_key,p_recipient,p_payload,p_template,p_user) $$;
update public.organizations set website='https://www.test-org.example' where slug='test-org';
update public.venues set website='https://test-venue.example/home' where slug='test-venue';
update public.hotels set website='http://test-hotel.example' where slug='test-hotel';
create schema extensions;
create extension pgcrypto with schema extensions;
update public.venues set email='Info@Test-Venue.example' where slug='test-venue';
update public.hotels set email='frontdesk@gmail.com' where slug='test-hotel';
-- test-only log: lets checks read the queued email while running as the claimant
grant select on public.test_email_log to authenticated, anon;
-- Outreach (listing_claim_outreach): the real columns these RPCs read, minimal shapes.
create table public.countries(id uuid primary key, code text, name text);
create table public.cities(id uuid primary key, name text);
alter table public.organizations add column roles text[] not null default '{}', add column primary_venue_id uuid,
  add column needs_attention boolean not null default false, add column enrichment_status jsonb not null default '{}',
  add column country_id uuid, add column city_id uuid, add column created_at timestamptz not null default now(),
  add column completeness_score smallint not null default 0;
alter table public.venues add column city text, add column review_status text, add column closed_at timestamptz,
  add column needs_attention boolean default false, add column enrichment_status jsonb default '{}',
  add column country_id uuid, add column city_id uuid, add column created_at timestamptz not null default now(),
  add column quality_score smallint, add column seo_indexable boolean not null default false, add column url_status text;
alter table public.hotels add column city text, add column country_id uuid, add column city_id uuid,
  add column created_at timestamptz not null default now(), add column enrichment_status jsonb not null default '{}',
  add column hotel_type text, add column closure_status text not null default 'open';
create table public.location_closure_statuses(slug text primary key, counts_as_closed boolean not null);
insert into public.location_closure_statuses values('open',false),('presumed_closed',true),('permanently_closed',true);
create table public.email_outbox(idempotency_key text primary key, recipient_email text, status text not null default 'queued',
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table public.email_suppressions(email text primary key);
create table public.email_erased_mailboxes(mailbox_hash text primary key);
-- PostgREST's login role name (session_user). Inherits here so a test reaches the RPC's own gate.
create role authenticator;
grant anon, authenticated to authenticator;
create table public.admin_automations(slug text primary key, name text, description text, managed_by text, enabled boolean,
  trigger jsonb, conditions jsonb, action jsonb, schedule text, auto_pause_threshold int);
create or replace function public.email_enqueue(p_key text,p_recipient text,p_payload jsonb,p_template text default null,p_expires timestamptz default null,p_user uuid default null)
returns void language sql as $$
  insert into public.test_email_log values(p_key,p_recipient,p_payload,p_template,p_user);
  insert into public.email_outbox(idempotency_key,recipient_email) values(p_key,lower(btrim(p_recipient))) on conflict do nothing;
$$;
"""

with tempfile.TemporaryDirectory(prefix='qg-ownership-') as directory:
    data = str(Path(directory) / 'data')
    subprocess.run([str(PG / 'initdb'), '-D', data, '-A', 'trust', '-U', 'postgres', '--no-locale', '--encoding=UTF8'], check=True, stdout=subprocess.DEVNULL)
    subprocess.run([str(PG / 'pg_ctl'), '-D', data, '-l', str(Path(directory) / 'postgres.log'), '-o', f'-k {directory} -p 55439 -c listen_addresses=', '-w', 'start'], check=True, stdout=subprocess.DEVNULL)
    try:
        migrations_dir = ROOT / 'supabase/migrations'
        migration = next(migrations_dir.glob('*_verified_listing_owners.sql')).read_text()
        migration += next(migrations_dir.glob('*_listing_owner_domain_claims.sql')).read_text()
        migration += next(migrations_dir.glob('*_listing_claim_invitations.sql')).read_text()
        migration += next(migrations_dir.glob('*_listing_claim_outreach.sql')).read_text()
        migration += next(migrations_dir.glob('*_listing_claim_website_proof.sql')).read_text()
        migration += next(migrations_dir.glob('*_listing_claim_emails_branded.sql')).read_text()
        migration += next(migrations_dir.glob('*_listing_claim_outreach_quality_tier.sql')).read_text()
        checks = (ROOT / 'supabase/tests/listing_owner_management.sql').read_text()
        checks += (ROOT / 'supabase/tests/listing_owner_domain_claims.sql').read_text()
        checks += (ROOT / 'supabase/tests/listing_claim_invitations.sql').read_text()
        checks += (ROOT / 'supabase/tests/listing_claim_outreach.sql').read_text()
        checks += (ROOT / 'supabase/tests/listing_claim_website_proof.sql').read_text()
        checks += next(migrations_dir.glob('*_contact_management_invitations.sql')).read_text()
        checks += next(migrations_dir.glob('*_contact_invitation_resend.sql')).read_text()
        checks += next(migrations_dir.glob('*_contact_direct_ownership.sql')).read_text()
        contact_checks = (ROOT / 'supabase/tests/contact_direct_ownership.sql').read_text()
        checks += contact_checks.replace('-- private invitation migration', next(migrations_dir.glob('*_private_contact_invites.sql')).read_text())
        native_checks = """
begin;
insert into public.organizations(id,name,slug,status) values('20000000-0000-0000-0000-000000000003','Unlisted org','unlisted-org','published');
insert into public.hotels(id,name,slug,archived_at) values('20000000-0000-0000-0000-000000000002','Archived hotel','archived-hotel',now());
insert into public.events(id,title,slug,start_date,group_id,created_by) values
 ('20000000-0000-0000-0000-000000000001','Native group event','native-group',now(),'30000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
do $$begin
 begin
  perform public.request_listing_ownership('hotels','20000000-0000-0000-0000-000000000002','https://example.org/team','Archived records must stay unavailable.');
  raise exception 'Archived listing was exposed through ownership request';
 exception when no_data_found then null;end;
 begin
  perform public.request_listing_ownership('organizations','20000000-0000-0000-0000-000000000003','https://example.org/team','Non-public records must stay unavailable.');
  raise exception 'Non-public listing was exposed through ownership request';
 exception when no_data_found then null;end;
end$$;
do $$declare n integer;begin
 update public.events set description='Creator edit' where slug='native-group';get diagnostics n=row_count;
 if n<>1 then raise exception 'Native group creator lost event editing';end if;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000002',true);
do $$declare n integer;begin
 update public.events set description='Unrelated edit' where slug='native-group';get diagnostics n=row_count;
 if n<>0 then raise exception 'Unrelated member can edit native group event';end if;
 delete from public.events where slug='native-group';get diagnostics n=row_count;
 if n<>0 then raise exception 'Unrelated member can delete native group event';end if;
end$$;
reset role;
insert into public.group_memberships values('30000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000002','admin');
set local role authenticated;
do $$declare n integer;begin
 update public.events set description='Group admin edit' where slug='native-group';get diagnostics n=row_count;
 if n<>1 then raise exception 'Group admin lost event editing';end if;
 delete from public.events where slug='native-group';get diagnostics n=row_count;
 if n<>1 then raise exception 'Group admin lost event deletion';end if;
end$$;
select set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000004',true);
do $$begin
 begin
  perform public.request_listing_ownership('venues','10000000-0000-0000-0000-000000000001','https://example.org/team','Unconfirmed email account must not request ownership.');
  raise exception 'Unconfirmed account requested ownership';
 exception when insufficient_privilege then null;end;
end$$;
rollback;
"""
        subprocess.run([str(PG / 'psql'), '-X', '-q', '-h', directory, '-p', '55439', '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1'], input=SCHEMA + migration + checks + native_checks, text=True, check=True)
    finally:
        subprocess.run([str(PG / 'pg_ctl'), '-D', data, '-m', 'fast', '-w', 'stop'], check=True, stdout=subprocess.DEVNULL)
print('PASS: verified listing ownership permissions and lifecycle across all supported types')
