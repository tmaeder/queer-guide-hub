-- Run on a disposable PostgreSQL database from the repository root.
begin;
create role anon;
create role authenticated;
create role service_role;
create type public.app_role as enum ('admin');
create function public.has_role_jwt(public.app_role) returns boolean language sql stable as $$select false$$;
create table public.events (
  id uuid primary key default gen_random_uuid(),website text,ticket_url text,enrichment_status jsonb,
  status text default 'active',is_public boolean default true,safety_gated boolean default false,
  duplicate_of_id uuid,review_status text default 'approved'
);
create table public.event_sources (id uuid primary key default gen_random_uuid(),event_id uuid,source_url text);
create table public.venues (
  id uuid primary key,website text,booking_url text,review_status text default 'approved',closed_at timestamptz,
  duplicate_of_id uuid,safety_gated boolean default false
);
create table public.organizations (
  id uuid primary key,website text,status text default 'active',duplicate_of_id uuid,safety_gated boolean default false
);
create table public.marketplace_brands (id uuid primary key,website text,sample_url text,organization_id uuid,publication_status text);
create function public.url_host(text) returns text language sql immutable as $$
  select regexp_replace(split_part(regexp_replace(lower($1),'^https?://',''), '/',1),'^www\.','')
$$;
create function public.url_path(text) returns text language sql immutable as $$
  select coalesce(substring($1 from 'https?://[^/?#]+(/[^?#]*)'),'/')
$$;
create function public.listing_source_kind(text) returns text language sql stable as $$
  select case public.url_host($1) when 'eventbrite.com' then 'ticketing' when 'qcal.app' then 'listing' end
$$;

\ir ../../migrations/99991797875598_content_link_roles_and_tracking.sql
\ir ../../migrations/99991797884713_bound_content_link_scan.sql

insert into public.events (website,ticket_url) values
 ('https://dice.fm/show?utm_source=a&city=zurich#time',null),
 ('https://shotgun.live/show?dice_attr=foo','https://box.example.com/buy?id=1'),
 ('https://eventbrite.com/show?gclid=foo','https://qcal.app/events/123');
insert into public.event_sources(source_url) values ('https://qcal.app/events/123?fbclid=abc');
insert into public.venues(id,website,booking_url) values
 ('00000000-0000-0000-0000-000000000001','https://www.hilton.com/?utm_source=abc',null),
 ('00000000-0000-0000-0000-000000000002','https://www.hilton.com/en/hotels/example',null);
do $$
begin
  assert public.strip_content_url_tracking('https://example.test/route?k=a&UTM_medium=s&k=b&_branch_match_id=1#fragment')
    = 'https://example.test/route?k=a&k=b#fragment';
  assert public.strip_content_url_tracking('https://example.test/#fragment?utm_source=a')
    = 'https://example.test/#fragment?utm_source=a','Fragment query must remain intact';
  assert (select count(*) from public.events where website is null and ticket_url='https://dice.fm/show?city=zurich#time')=1;
  assert (select count(*) from public.events where ticket_url='https://box.example.com/buy?id=1'
    and enrichment_status->>'alternate_ticket_url'='https://shotgun.live/show')=1;
  assert (select count(*) from public.events where website is null and ticket_url='https://eventbrite.com/show')=1;
  assert (select source_url from public.event_sources)='https://qcal.app/events/123';
  assert (select count(*) from public.admin_content_property_page_issues)=1;
  assert not has_table_privilege('anon','public.admin_content_property_page_issues','select');
  assert not has_table_privilege('anon','public.content_link_checks','select');
  assert not exists(select 1 from public.admin_content_link_status());
  perform public.record_content_link_check(
    'venue','00000000-0000-0000-0000-000000000001','website','https://www.hilton.com/',
    'blocked_403_429',null,false);
  assert not exists (select 1 from public.content_link_checks_due where entity_type='venue'),
    'Blocked host must not be retried through a different page';
  insert into public.events(website) values('https://bit.ly/example');
  perform public.record_content_link_check('event',(select id from public.events where website='https://bit.ly/example'),
    'website','https://bit.ly/example','redirected','https://dice.fm/show?utm_source=short',false);
  assert exists(select 1 from public.events where website='https://bit.ly/example'),
    'Recording a redirect must not apply it without the flag';
  assert not public.apply_short_event_link((select id from public.events where website='https://bit.ly/example'),'website');
  assert public.apply_short_event_link((select id from public.events where website='https://bit.ly/example'),'website',true);
  assert exists(select 1 from public.events where website is null and ticket_url='https://dice.fm/show');
  update public.events set safety_gated=true where ticket_url='https://dice.fm/show';
  assert not exists(select 1 from public.content_link_targets where url='https://dice.fm/show');
end;
$$;

insert into public.organizations(id,website)
select ('10000000-0000-0000-0000-'||lpad(i::text,12,'0'))::uuid,'https://example.test/contact'
from generate_series(1,25) i;
do $$
begin
  assert not has_function_privilege('anon','public.next_content_link_scan()','execute');
  assert (select count(*) from public.next_content_link_scan() where entity_type='organization')=15;
  assert (select count(*) from public.next_content_link_scan() where entity_type='organization')=10;
  assert not exists(select 1 from public.next_content_link_scan() where entity_type='organization');
  assert (select count(*) from public.next_content_link_scan() where entity_type='organization')=15;
  assert not exists(select 1 from public.next_content_link_scan() where entity_type='venue'),
    'Cursor scan must still enforce blocked-host suppression';
end;
$$;
rollback;
