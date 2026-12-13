#!/usr/bin/env python3
"""Exercise migration, backfill, concurrency and permissions in disposable PG."""
import os
import re
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
PG = Path(os.environ.get('PG_BINDIR', '/opt/homebrew/opt/postgresql@17/bin'))
MIGRATION = ROOT / 'supabase/migrations/99991797196143_entity_website_social_links.sql'
LOOKUP = ROOT / 'supabase/migrations/99991797198702_contact_url_lookup_throughput.sql'
GATE = ROOT / 'supabase/migrations/99991797199196_release_gate_retained_cruising_flag.sql'
PRIORITY = ROOT / 'supabase/migrations/99991797199586_contact_url_fresh_edit_priority.sql'
original = MIGRATION.read_text().split('create or replace function public.contact_add_social')[0]
reference = original.replace('public.contact_social_platform(', 'public.contact_social_platform_reference(')
url_cases = []
for _, host in re.findall(r"\('([^']+)','([^']+)'\)", original):
    url_cases.extend([
        f'https://{host}/profile?id=123', f'HTTP://M.{host.upper()}:443/foo',
        f'{host}/p', f'https://{host}.evil.example/', f'https://{host}@evil.example/',
        f'https://evil.example/?url=https://{host}', f'https://sub.{host}/profile',
        f'https://{host}:bad/',
    ])
equivalence = "do $$ declare sample text; begin foreach sample in array array[" + ','.join("'"+url.replace("'","''")+"'" for url in url_cases) + "] loop if contact_social_platform(sample) is distinct from contact_social_platform_reference(sample) then raise exception 'Classification changed: %',sample; end if; end loop; end $$;"
schema = """
create role anon; create role authenticated; create role service_role;
create function public.extract_website_domain(text) returns text language sql immutable as $$
 select nullif(regexp_replace(regexp_replace(lower($1),'^https?://(www[.])?',''),'[/?#].*$',''),'') $$;
create table admin_automations(slug text,name text,description text,trigger jsonb,conditions jsonb,action jsonb,enabled boolean,managed_by text,schedule text);
create schema cron;
create function cron.schedule(text,text,text) returns bigint language sql as $$ select 1::bigint $$;
create function admin_automation_effective_command(text,text) returns text language sql as $$ select $2 $$;
"""
for table, web, social in [
    ('organizations','website','social'), ('venues','website','social_links'),
    ('events','website','social_links'), ('personalities','website_url','social_links'),
    ('marketplace_listings','website','social_media'), ('queer_villages','website','social_links'),
    ('geo_village_profiles','website','social_links'),
]:
    key = 'place_id' if table == 'geo_village_profiles' else 'id'
    schema += f'create table {table}({key} uuid primary key default gen_random_uuid(),{web} text,{social} jsonb default \'{{}}\',website_domain text,instagram text);\n'
schema += """
alter table venues add column category text, add column sensitivity_flags jsonb default '{}', add column safety_gated boolean default false;
create function public.release_gate_checks_raw() returns integer language sql stable as $$
 select count(*)::integer from public.venues t where coalesce(t.safety_gated,false)
 is distinct from coalesce(false or coalesce(t.category = 'cruising', false), false) $$;
insert into organizations(id,website,website_domain,social) values
 ('00000000-0000-0000-0000-000000000001','https://instagram.com/new','instagram.com','{"instagram":"https://instagram.com/old","facebook":"https://facebook.com/keep"}'),
 ('00000000-0000-0000-0000-000000000002',null,'facebook.com','{}');
insert into venues(website,website_domain) values('https://instagram.com/venue','instagram.com');
"""
assertions = """
do $$ declare item organizations; job contact_url_jobs; previous uuid; gate_venue uuid; begin
 for job in select * from contact_url_jobs loop
   perform finish_contact_url_job(job.entity_table,job.entity_id,job.generation,job.website,job.social);
 end loop;
 if contact_social_platform('HTTPS://WWW.Instagram.com/demo')<>'instagram' then raise exception 'case/subdomain detection'; end if;
 if contact_social_platform('instagram.com.evil.org/demo') is not null or contact_social_platform('https://instagram.com@evil.org/') is not null or contact_social_platform('https://example.org/?url=instagram.com/demo') is not null then raise exception 'host spoof'; end if;
 select * into item from organizations where id='00000000-0000-0000-0000-000000000001';
 if item.website is not null or item.website_domain is not null or item.social->>'instagram'<>'https://instagram.com/old' or item.social->>'instagram_2'<>'https://instagram.com/new' or item.social->>'facebook'<>'https://facebook.com/keep' then raise exception 'lossless backfill'; end if;
 if exists(select 1 from organizations where id='00000000-0000-0000-0000-000000000002' and website_domain is not null) then raise exception 'orphan domain'; end if;
 if exists(select 1 from venues where website is not null or website_domain is not null or instagram<>'https://instagram.com/venue') then raise exception 'venue legacy sync'; end if;
 insert into organizations(id,website,social) values('00000000-0000-0000-0000-000000000003','https://short.example/test','{}');
 select * into job from contact_url_jobs where entity_id='00000000-0000-0000-0000-000000000003'; previous:=job.generation;
 if job.priority<>0 then raise exception 'fresh edit not prioritized'; end if;
 update contact_url_jobs set next_attempt_at=now()-interval '1 day' where entity_id='00000000-0000-0000-0000-000000000001';
 if not exists(select 1 from claim_contact_url_jobs(1) where entity_id=job.entity_id) then raise exception 'fresh edit waited behind old catalog'; end if;
 update organizations set website='https://short.example/new' where id=job.entity_id;
 if finish_contact_url_job('organizations',job.entity_id,previous,'https://wrong.example/','{}') then raise exception 'stale generation applied'; end if;
 select * into job from contact_url_jobs where entity_id=job.entity_id and entity_table='organizations';
 if not finish_contact_url_job('organizations',job.entity_id,job.generation,'https://facebook.com/profile.php?id=123','{}') then raise exception 'finish failed'; end if;
 select * into item from organizations where id=job.entity_id;
 if item.website is not null or item.website_domain is not null or item.social->>'facebook'<>'https://facebook.com/profile.php?id=123' then raise exception 'resolved social not moved'; end if;
 if not exists(select 1 from contact_url_jobs where entity_id=item.id and website is null and social=item.social and priority=20 and completed_at is not null and next_attempt_at>now()+interval '29 days') then raise exception 'self enqueue or stale job snapshot'; end if;
 if has_function_privilege('anon','public.finish_contact_url_job(text,uuid,uuid,text,jsonb,text)','EXECUTE') or has_function_privilege('authenticated','public.claim_contact_url_jobs(integer)','EXECUTE') or has_table_privilege('anon','contact_url_jobs','SELECT') then raise exception 'public queue access'; end if;
 insert into geo_village_profiles(website) values('https://bit.ly/village');
 select * into job from contact_url_jobs where entity_table='geo_village_profiles';
 if not finish_contact_url_job(job.entity_table,job.entity_id,job.generation,'https://instagram.com/village','{}') then raise exception 'canonical village finish'; end if;
 if not exists(select 1 from geo_village_profiles where website is null and social_links->>'instagram'='https://instagram.com/village') then raise exception 'canonical village profile'; end if;
 insert into events(website) values('https://one.example/'),('https://two.example/'),('https://three.example/');
 delete from contact_url_jobs where entity_table='events';
 update contact_url_backfill set last_id=null,completed=false where entity_table='events';
 for previous in select gen_random_uuid() from generate_series(1,4) loop perform seed_contact_url_jobs(1); end loop;
 if (select count(*) from contact_url_jobs where entity_table='events')<>3 or not exists(select 1 from contact_url_backfill where entity_table='events' and completed) then raise exception 'bounded resumable backfill'; end if;
 if has_function_privilege('anon','public.seed_contact_url_jobs(integer)','EXECUTE') or has_table_privilege('authenticated','contact_url_backfill','SELECT') then raise exception 'public backfill access'; end if;
 insert into venues(category,safety_gated,sensitivity_flags) values('bar',true,'{"keep_cruising_gate":true}') returning id into gate_venue;
 if release_gate_checks_raw()<>0 then raise exception 'retained protection reported as drift'; end if;
 update venues set safety_gated=false where id=gate_venue;
 if release_gate_checks_raw()<>1 then raise exception 'missing retained protection not detected'; end if;
 update venues set sensitivity_flags='{}' where id=gate_venue;
 if release_gate_checks_raw()<>0 then raise exception 'ordinary venue drift'; end if;
 update venues set category='cruising' where id=gate_venue;
 if release_gate_checks_raw()<>1 then raise exception 'missing cruising protection not detected'; end if;
 update venues set safety_gated=true where id=gate_venue;
 if release_gate_checks_raw()<>0 then raise exception 'protected cruising venue drift'; end if;
end $$;
"""
with tempfile.TemporaryDirectory(prefix='contact-url-pg-') as tmp:
    data, sock = Path(tmp)/'data', Path(tmp)/'sock'
    sock.mkdir()
    subprocess.run([str(PG/'initdb'),'-D',str(data),'-A','trust','--no-locale'],check=True,stdout=subprocess.DEVNULL)
    subprocess.run([str(PG/'pg_ctl'),'-D',str(data),'-l',str(Path(tmp)/'log'),'-o',f'-k {sock} -p 55487 -h 127.0.0.1','-w','start'],check=True,stdout=subprocess.DEVNULL)
    try:
        subprocess.run([str(PG/'psql'),'-X','-h',str(sock),'-p','55487','-d','postgres','-v','ON_ERROR_STOP=1'],input=schema+'\n'+MIGRATION.read_text()+'\n'+reference+'\n'+LOOKUP.read_text()+'\n'+GATE.read_text()+'\n'+GATE.read_text()+'\n'+PRIORITY.read_text()+'\n'+equivalence+'\n'+assertions,text=True,check=True,stdout=subprocess.DEVNULL)
        print('PASS contact URL migration, backfill, stale writes, retry snapshots and permissions')
    finally:
        subprocess.run([str(PG/'pg_ctl'),'-D',str(data),'-m','immediate','-w','stop'],check=True,stdout=subprocess.DEVNULL)
