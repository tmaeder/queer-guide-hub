#!/usr/bin/env python3
"""Exercise the staging trigger with competing city names and multiple source formats."""
import os
import re
from pathlib import Path
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[3]
PG = Path(os.environ.get("PG_BINDIR", "/opt/homebrew/opt/postgresql@17/bin"))
MIGRATIONS = ROOT / "supabase/migrations"
migration = next(MIGRATIONS.glob("*_prefill_new_review_locations.sql"))
optimization = next(MIGRATIONS.glob("*_optimize_review_location_prefill.sql"))
manual_hold = next(MIGRATIONS.glob("*_review_location_manual_hold.sql"))
identity = (MIGRATIONS / "99991791233840_city_region_identity_key.sql").read_text()
pickers = "\n".join(
    re.search(r"create or replace function public\." + name + r"\([\s\S]*?\$fn\$;", identity)[0]
    for name in ("city_region_pick", "city_pick_in_country")
)

fixture = r"""
create schema api_private;
create role anon;
create role authenticated;
create extension unaccent;
create function public.immutable_unaccent(text) returns text
language sql immutable strict as $$select public.unaccent($1)$$;
create function public.city_canonical_key(text) returns text
language sql immutable strict as
$$select trim(regexp_replace(lower(public.immutable_unaccent($1)), '\s+', ' ', 'g'))$$;
create table public.countries(id uuid primary key, name text, code text);
create table public.cities(
  id uuid primary key, name text, country_id uuid, duplicate_of_id uuid,
  canonical_key text, population bigint, slug text, region_code text,
  latitude numeric, longitude numeric
);
create table public.city_aliases(city_id uuid, alias_key text);
create function public.resolve_region_code(text,text) returns text language sql
  as $$select case when $2 in ('US-OR','US-ME') then $2 end$$;
create function public.haversine_m(numeric,numeric,numeric,numeric) returns double precision
  language sql as $$select 0::double precision$$;
create table public.venues(
  id uuid, city_id uuid, country_id uuid, latitude numeric, longitude numeric, updated_at timestamptz
);
create index on public.city_aliases(alias_key);
create table public.ingestion_staging(
  source_name text, target_table text, raw_data jsonb, normalized_data jsonb,
  review_status text default 'pending_review', disposition text default 'pending',
  target_record_id uuid, ai_validation_result jsonb default '{}'
);
insert into public.countries
select md5(code)::uuid, name, code
from (values ('France','FR'), ('United States','US'), ('Germany','DE'),
             ('United Kingdom','GB'), ('Switzerland','CH')) x(name,code);
insert into public.cities(id,name,country_id,duplicate_of_id,canonical_key,population)
select md5(name || code)::uuid, name, md5(code)::uuid, null,
       public.city_canonical_key(name), population
from (values ('Paris','FR',2100000), ('Paris','US',25000),
             ('Berlin','DE',3800000), ('Zurich','CH',430000),
             ('New York','US',8000000), ('York','GB',150000)) x(name,code,population);
insert into public.city_aliases
select id, canonical_key from public.cities
union all select md5('ZurichCH')::uuid, public.city_canonical_key('Zürich');
"""

alias_checks = r"""
insert into public.cities(id,name,country_id,canonical_key,region_code,slug)
values
 (md5('WashingtonUS')::uuid,'Washington, D.C.',md5('US')::uuid,'washington, d.c.','US-DC','washington-dc'),
 (md5('PortlandOR')::uuid,'Portland',md5('US')::uuid,'portland','US-OR','portland-or'),
 (md5('PortlandME')::uuid,'Portland',md5('US')::uuid,'portland','US-ME','portland-me'),
 (md5('TempUS')::uuid,'Temporary City',md5('US')::uuid,'temporary city',null,'tmp-city');
insert into public.city_aliases values
 (md5('WashingtonUS')::uuid,'washington dc'),
 (md5('ParisFR')::uuid,'washington dc'),
 (md5('PortlandOR')::uuid,'rose city'),
 (md5('PortlandME')::uuid,'rose city'),
 (md5('TempUS')::uuid,'temporary alias');
do $$
begin
 if public.city_pick_in_country(md5('US')::uuid,'Washington DC') is distinct from md5('WashingtonUS')::uuid
 or public.city_pick_in_country(md5('US')::uuid,'Rose City') is not null
 or public.city_pick_in_country(md5('US')::uuid,'Rose City','US-OR') is distinct from md5('PortlandOR')::uuid
 or public.city_pick_in_country(md5('US')::uuid,'Temporary Alias') is not null
 or public.city_pick_in_country(md5('US')::uuid,'Temporary Alias',null,false) is distinct from md5('TempUS')::uuid
 or public.city_pick_in_country(md5('DE')::uuid,'Washington DC') is not null
 or public.city_pick_in_country(null,'Washington DC') is not null
 then raise exception 'Alias resolution lost country, ambiguity, region or temporary-city safeguards'; end if;
end $$;
"""

checks = r"""
insert into public.ingestion_staging(source_name,target_table,raw_data,normalized_data) values
('directory','organizations','{"country_label":"FRANCE"}','{"name":"Pride Paris","location":{}}'),
('calendar','events','{}','{"title":"Pride - Zürich","location":{"address":"Source address"}}'),
('venues-feed','venues','{"location":{"locality":"Berlin","countryCode":"DE"}}','{"location":{"countryCode":null}}'),
('hotel-feed','hotels','{}','{"name":"Paris hotel","city":"Paris","country":"FR"}'),
('ambiguous','events','{}','{"title":"Pride - Paris"}'),
('qualified','events','{}','{"name":"Pride - Paris, France"}'),
('two-cities','organizations','{"country_label":"USA"}','{"name":"New York / Berlin"}'),
('longest','organizations','{"country_label":"USA"}','{"name":"Social New York"}'),
('conflicting','venues','{"country":"DE"}','{"name":"Pride Paris","country":"FR"}'),
('wrong-title-country','events','{"country":"DE"}','{"name":"Pride - Paris, France"}'),
('other-sense','organizations','{}','{"name":"Berlin merchandise"}'),
('embedded-city','organizations','{"country":"DE"}','{"name":"The Berlin Collection"}'),
('preserved','venues','{"country":"US"}','{"name":"Paris Club","location":{"city":"Berlin","country":"DE","latitude":1}}'),
('article','news_articles','{"country":"FR"}','{"title":"Pride - Paris"}'),
('regional','organizations','{"country_label":"Europe"}','{"name":"Pride - Zürich"}');
insert into public.ingestion_staging(source_name,target_table,raw_data,normalized_data,review_status)
values ('later','events','{"country":"DE"}','{"name":"Pride Berlin"}','auto');

insert into public.ingestion_staging(
  source_name,target_table,raw_data,normalized_data,review_status,disposition,ai_validation_result
) values
('held-new','venues','{"country":"US"}','{"name":"Held venue","location":{"city":"New York"}}',
 'pending_review','pending','{"manual_hold":true}'),
('held-return','venues','{"country":"US"}','{"name":"Held venue","location":{"city":"New York"}}',
 'rejected','rejected','{"manual_hold":true}');
update public.ingestion_staging set review_status='pending_review', disposition='pending'
where source_name='held-return';
do $$
begin
  if exists(select 1 from public.ingestion_staging where source_name in ('held-new','held-return')
    and normalized_data#>>'{location,country}' is not null) then
    raise exception 'Manual hold lost its intentionally blank country';
  end if;
end $$;

do $$
begin
  if exists (select 1 from public.ingestion_staging where source_name='later' and normalized_data ? 'location') then
    raise exception 'prefilled before manual review';
  end if;
end $$;

update public.ingestion_staging set review_status='pending_review' where source_name='later';
update public.ingestion_staging set normalized_data=normalized_data #- '{location,city}' where source_name='directory';

do $$
declare mismatches text;
begin
  select string_agg(s.source_name || ': ' || s.normalized_data::text, ', ') into mismatches
  from public.ingestion_staging s
  join (values
    ('directory',null,'FR'), ('calendar','Zurich','CH'), ('venues-feed','Berlin','DE'),
    ('hotel-feed','Paris','FR'), ('ambiguous',null,null), ('qualified','Paris','FR'),
    ('two-cities',null,'US'), ('longest','New York','US'), ('conflicting',null,null),
    ('wrong-title-country',null,null), ('other-sense',null,null), ('embedded-city',null,'DE'),
    ('preserved','Berlin','DE'), ('article',null,null), ('regional',null,null), ('later','Berlin','DE')
  ) expected(source,city,country) on expected.source=s.source_name
  where s.normalized_data#>>'{location,city}' is distinct from expected.city
     or coalesce(s.normalized_data#>>'{location,country}',
                 s.normalized_data#>>'{location,countryCode}') is distinct from expected.country
     or s.review_status <> 'pending_review' or s.disposition <> 'pending';
  if mismatches is not null then raise exception 'Unexpected proposals: %', mismatches; end if;
  if not exists (
    select 1 from public.ingestion_staging where source_name='calendar'
      and normalized_data#>>'{location,address}'='Source address'
  ) then raise exception 'existing address was lost'; end if;
end $$;
"""

batch_checks = r"""
truncate public.ingestion_staging;
-- Production-sized alias catalog with skew away from the fixture cities.
insert into public.cities(id,name,country_id,duplicate_of_id,canonical_key,population)
select md5('fixture city ' || n)::uuid, 'fixture city ' || n, md5('US')::uuid, null,
       'fixture city ' || n, 10000 from generate_series(1, 25000) n;
insert into public.city_aliases
select id, canonical_key || ' alias ' || n
from public.cities cross join generate_series(1, 6) n
where canonical_key like 'fixture city %';
analyze public.cities;
analyze public.city_aliases;
set jit = off;
set plan_cache_mode = force_generic_plan;
set statement_timeout = '15s';
insert into public.ingestion_staging(source_name,target_table,raw_data,normalized_data)
select source, target, sample.raw_data, sample.normalized_data
from unnest(array['osm','foursquare','europlus-fetish-calendar','agenda-360-ch',
                  'prideplaces','festival-programme','unseen-source',null]) source
cross join unnest(array['events','venues','organizations','hotels','stays']) target
cross join (values
  ('{}'::jsonb, '{"title":"Pride - Paris, France"}'::jsonb),
  ('{}', '{"title":"Pride - Paris"}'),
  ('{}', '{"title":"New York / Berlin"}'),
  ('{"address":{"addressLocality":"Berlin","addressCountry":"DE"}}', '{"name":"Example"}')
) sample(raw_data, normalized_data)
cross join generate_series(1, 10);
do $$
begin
  if (select count(*) from public.ingestion_staging) <> 1600 or exists (
    select 1 from public.ingestion_staging
    where case normalized_data->>'title'
      when 'Pride - Paris, France' then normalized_data->'location' is distinct from '{"city":"Paris","country":"FR"}'::jsonb
      when 'Pride - Paris' then normalized_data ? 'location'
      when 'New York / Berlin' then normalized_data ? 'location'
      else normalized_data->'location' is distinct from '{"city":"Berlin","country":"DE"}'::jsonb
    end
  ) then raise exception 'Unexpected location outcomes in batch'; end if;
end $$;
"""

with tempfile.TemporaryDirectory(prefix="qg-review-location-") as tmp:
    data = str(Path(tmp) / "data")
    subprocess.run(
        [str(PG / "initdb"), "-D", data, "-A", "trust", "--no-locale", "--encoding=UTF8"],
        check=True, stdout=subprocess.DEVNULL,
    )
    subprocess.run(
        [str(PG / "pg_ctl"), "-D", data, "-l", str(Path(tmp) / "postgres.log"),
         "-o", f"-k {tmp} -c listen_addresses=", "-w", "start"],
        check=True, stdout=subprocess.DEVNULL,
    )
    try:
        subprocess.run(
            [str(PG / "psql"), "-X", "-h", tmp, "-d", "postgres", "-v", "ON_ERROR_STOP=1"],
            input=fixture + "\n" + pickers + "\nbegin;\n" + migration.read_text() + "\n" + optimization.read_text() + "\n" + manual_hold.read_text() + "\ncommit;\n" + alias_checks + checks + batch_checks,
            text=True, check=True, stdout=subprocess.DEVNULL,
        )
        print("PASS: review entry, source formats, ambiguous matches and preserved edits")
    finally:
        subprocess.run(
            [str(PG / "pg_ctl"), "-D", data, "-m", "fast", "-w", "stop"],
            check=True, stdout=subprocess.DEVNULL,
        )
