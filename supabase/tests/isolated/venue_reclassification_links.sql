-- Run on a disposable PostgreSQL database from the repository root.

begin;
create role anon;
create role authenticated;
create role service_role;
create table public.venues (
  id uuid primary key,name text,slug text,city text,country text,city_id uuid,country_id uuid,
  street text,house_number text,address_extra text,address text,duplicate_of_id uuid,
  review_status text default 'approved',safety_gated boolean default false
);
create table public.organizations (
  id uuid primary key,slug text,status text,duplicate_of_id uuid,
  safety_gated boolean default false,city_id uuid,country_id uuid
);
create table public.festivals (
  id uuid primary key,slug text,listed boolean,merged_into_id uuid,city_id uuid,country_id uuid
);
create table public.events (venue_id uuid);
create function public.location_is_high_risk(uuid,uuid) returns boolean language sql as $$select false$$;
create function public.decide_venue_nonvenue(p_id uuid, p_confirm boolean,p_note text,p_force boolean)
returns jsonb language plpgsql as $$
begin
  if not p_force and exists(select 1 from public.events where venue_id=p_id) then
    return '{"ok":false,"error":"has_events"}'::jsonb;
  end if;
  update public.venues set review_status='archived' where id=p_id;
  return '{"ok":true}';
end;
$$;

\ir ../../migrations/99991797884786_venue_reclassification_links.sql

insert into public.venues(id,name,slug,city,address) values
 ('00000000-0000-0000-0000-000000000001','Sample Pride','sample-pride','Sample','Sample'),
 ('00000000-0000-0000-0000-000000000002','Sample Ski Week','sample-ski-week','Sample',null),
 ('00000000-0000-0000-0000-000000000003','Sample Pride Club','sample-pride-club','Sample','22 Sample Street'),
 ('00000000-0000-0000-0000-000000000004','Sample Parade','sample-parade','Sample',null);
insert into public.events values ('00000000-0000-0000-0000-000000000004');
insert into public.organizations(id,slug,status) values ('00000000-0000-0000-0000-000000000011','sample-pride','active');
insert into public.festivals(id,slug,listed) values ('00000000-0000-0000-0000-000000000012','sample-ski-week',true);

do $$
declare
  organization uuid := '00000000-0000-0000-0000-000000000011';
  festival uuid := '00000000-0000-0000-0000-000000000012';
  pride uuid := '00000000-0000-0000-0000-000000000001';
  ski_week uuid := '00000000-0000-0000-0000-000000000002';
  parade uuid := '00000000-0000-0000-0000-000000000004';
begin
  assert (select count(*) from public.venue_reclassification_candidates)=3;
  assert (select suggested_type from public.venue_reclassification_candidates where id=ski_week)='event_series';
  begin
    perform public.apply_venue_reclassification(pride,'Sample Pride','organization',organization);
    raise exception 'Applied without explicit flag' using errcode='check_violation';
  exception when raise_exception then null;
  end;

  assert public.apply_venue_reclassification(pride,'Sample Pride','organization',organization,true)->>'status'='linked';
  assert public.apply_venue_reclassification(pride,'Sample Pride','organization',organization,true)->>'status'='already_linked';
  assert public.apply_venue_reclassification(ski_week,'Sample Ski Week','event_series',festival,true)->>'status'='linked';
  assert public.apply_venue_reclassification(parade,'Sample Parade','event_series',festival,true)->>'error'='has_events';
  assert (select review_status from public.venues where id=parade)='approved';

  assert (select count(*) from public.venue_reclassification_redirects)=2;
  update public.organizations set slug='new-pride' where id=organization;
  assert (select target_slug from public.venue_reclassification_redirects where old_slug='sample-pride')='new-pride';
  update public.organizations set safety_gated=true where id=organization;
  assert not exists(select 1 from public.venue_reclassification_redirects where old_slug='sample-pride');
  assert not has_table_privilege('anon','public.venue_reclassification_links','select');
  assert has_table_privilege('anon','public.venue_reclassification_redirects','select');
  assert (select array_agg(column_name::text order by ordinal_position)
            from information_schema.columns
            where table_schema='public' and table_name='venue_reclassification_redirects')
         = array['old_slug','target_kind','target_slug'];
  update public.venues set safety_gated=true where id=ski_week;
  assert not exists(select 1 from public.venue_reclassification_redirects where old_slug='sample-ski-week');
  assert not has_function_privilege('authenticated','public.apply_venue_reclassification(uuid,text,text,uuid,boolean)','execute');
end;
$$;
rollback;
