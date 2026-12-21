-- Run on a disposable PostgreSQL database with -v migration_file=<absolute path>.
begin;
create role anon;
create role authenticated;
create role service_role;
create schema api_private;
create type public.app_role as enum ('admin');
create function public.has_role_jwt(public.app_role) returns boolean language sql as $$select false$$;
create function public.url_host(p_url text) returns text language sql immutable as $$
  select substring(p_url from 'https?://([^/]+)')
$$;
create function public.strip_content_url_tracking(p_url text) returns text language sql immutable as $$select split_part(p_url,'?',1)$$;
create table public.events(id uuid primary key,title text,description text,ticket_url text,website text,start_date timestamptz,duplicate_of_id uuid);
create table public.venues(id uuid primary key,name text,description text,duplicate_of_id uuid);
create table public.organizations(id uuid primary key,name text,description text);
create table public.marketplace_brands(id uuid primary key,display_name text,story text);
create table public.event_sources(event_id uuid,source_url text);
create table public.venue_sources(venue_id uuid,source_url text);
create table public.ingestion_staging(id uuid primary key,normalized_data jsonb,target_table text,entity_type text,disposition text,error_message text);

\i :migration_file

do $$
declare
  staging uuid := gen_random_uuid();
  ordinary uuid := gen_random_uuid();
  duplicate uuid := gen_random_uuid();
  questionable uuid := gen_random_uuid();
  legacy uuid := gen_random_uuid();
  review record;
  findings jsonb;
begin
  assert api_private.repair_import_text('SoirÃ©e FPÃ–')='Soirée FPÖ';
  assert api_private.repair_import_text('Zürich')='Zürich';
  assert api_private.repair_import_text('SoirÃ©e mit Zürcher Gästen 🎵')='Soirée mit Zürcher Gästen 🎵';
  insert into public.ingestion_staging values
    (staging,'{"name":"ZZ QA UI Example"}','events','event','pending',null);
  assert (select disposition from public.ingestion_staging where id=staging)='rejected';
  begin
    insert into public.venues values(gen_random_uuid(),'Test Room',null,null);
    raise exception 'Expected test data rejection';
  exception when check_violation then null;
  end;
  begin
    insert into public.organizations values(gen_random_uuid(),'Name',chr(65533));
    raise exception 'Expected encoding rejection';
  exception when check_violation then null;
  end;
  insert into public.marketplace_brands values(gen_random_uuid(),'SoirÃ©e','FPÃ–');
  assert exists(select 1 from public.marketplace_brands where display_name='Soirée' and story='FPÖ');
  insert into public.events values
    (ordinary,'SoirÃ©e','Pride','https://ticketmaster.com/one',null,now(),null),
    (duplicate,'Soirée','Pride',null,null,now(),null),
    (questionable,'Arena concert',null,'https://ticketmaster.com/three',null,now(),null);
  assert (select title from public.events where id=ordinary)='Soirée';
  assert not exists(select 1 from public.content_import_findings where entity_id=ordinary);
  assert exists(select 1 from public.content_import_findings where entity_id=questionable and issue='relevance_review');

  insert into public.event_sources values (ordinary,'https://source.example/event'),(duplicate,'https://source.example/event?utm_source=x');
  assert exists(select 1 from public.content_import_findings where entity_id=duplicate and candidate_id=ordinary);

  select jsonb_agg(to_jsonb(r)) into findings
  from public.preview_historical_import_findings('events') r where r.issue<>'cursor';
  assert jsonb_array_length(findings)=3;
  delete from public.content_import_findings;
  assert public.apply_historical_import_findings('events',findings)=0;
  assert public.apply_historical_import_findings('events',findings,true)=3;
  assert public.apply_historical_import_findings('events',findings,true)=0;

  alter table public.venues disable trigger a1_location_content_validation;
  insert into public.venues values (legacy,'SoirÃ©e',null,null);
  alter table public.venues enable trigger a1_location_content_validation;
  select * into strict review from public.preview_location_import_cleanup('venues');
  assert review.id=legacy and review.issue='mojibake';
  assert public.apply_location_import_cleanup('venues',legacy,review.fingerprint)='preview_only';
  assert public.apply_location_import_cleanup('venues',legacy,'old',true)='stale';
  assert public.apply_location_import_cleanup('venues',legacy,review.fingerprint,true)='cleaned';
  assert (select name from public.venues where id=legacy)='Soirée';
end $$;
rollback;
