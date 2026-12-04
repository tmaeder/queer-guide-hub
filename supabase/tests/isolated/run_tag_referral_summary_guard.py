#!/usr/bin/env python3
"""Verify referral-summary cleanup and future writes in isolated PostgreSQL."""
import os
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
PG = Path(os.environ.get('PG_BINDIR', '/opt/homebrew/opt/postgresql@17/bin'))
MIGRATION = ROOT / 'supabase/migrations/99991796385676_tag_referral_summary_guard.sql'
schema = r"""
create role anon; create role authenticated; create role service_role;
create schema api_private;
create table public.unified_tags (
 id uuid primary key, name text, slug text, description text, short_description text,
 long_description text, description_i18n jsonb, prose_reviewed_at timestamptz,
 updated_at timestamptz, status text default 'active', merged_into_id uuid,
 publication_role text default 'utility', seo_indexable boolean default false
);
insert into public.unified_tags
select md5(n::text)::uuid, 'Term '||n, 'term-'||n,
 'Related reading: Consent.', 'Related guides: Consent', '<p>Read <a href="/tags/consent">Consent</a>.</p>',
 '{"en":"Related reading: Consent.","de":"Eigenständige geprüfte Beschreibung."}'::jsonb,
 now(), now(), 'active', null, 'utility', false
from generate_series(1,273) n;
insert into public.unified_tags values
 (md5('roleplay')::uuid,'Role','role','Related reading on adult roleplay.','A genuine short definition.','Keep reading link.', '{"en":"Related reading on adult roleplay."}',now(),now(),'active',null,'utility',false),
 (md5('actual')::uuid,'Consent','consent','Consent is freely given agreement.','Freely given agreement.','A real sourced article.', '{"en":"Consent is freely given agreement."}',now(),now(),'active',null,'article',true);
create table before_repair as select * from unified_tags;
"""
checks = r"""
do $$begin
 if exists(select 1 from unified_tags where slug like 'term-%' and (description is not null or short_description is not null or prose_reviewed_at is not null)) then raise exception 'Referral summary survived'; end if;
 if exists(select 1 from before_repair b join unified_tags t using(id) where row(b.id,b.name,b.slug,b.long_description,b.status,b.publication_role,b.seo_indexable) is distinct from row(t.id,t.name,t.slug,t.long_description,t.status,t.publication_role,t.seo_indexable)) then raise exception 'Vocabulary or reading links changed'; end if;
 if exists(select 1 from unified_tags where slug like 'term-%' and description_i18n <> '{"de":"Eigenständige geprüfte Beschreibung."}'::jsonb) then raise exception 'Translation preservation failed'; end if;
 if (select short_description from unified_tags where slug='role') <> 'A genuine short definition.' then raise exception 'Genuine short definition changed'; end if;
 if exists(select 1 from before_repair b join unified_tags t using(id) where b.slug='consent' and to_jsonb(b) is distinct from to_jsonb(t)) then raise exception 'Article changed'; end if;
end$$;
insert into unified_tags values(md5('new')::uuid,'New','new','Related reading: Consent.','Related guide: Consent','Link retained.','{"en":"Related reading: Consent.","fr":"Texte réel."}',now(),now(),'active',null,'utility',false);
do $$begin
 if exists(select 1 from unified_tags where slug='new' and (description is not null or short_description is not null or prose_reviewed_at is not null or description_i18n <> '{"fr":"Texte réel."}'::jsonb)) then raise exception 'Insert guard failed'; end if;
end$$;
grant insert,select,update on public.unified_tags to authenticated;
set role authenticated;
insert into public.unified_tags(id,name,slug,description,description_i18n) values(md5('authenticated')::uuid,'Authenticated','authenticated','Related reading: Consent.','{"en":"Related reading: Consent."}');
reset role;
do $$begin
 if exists(select 1 from unified_tags where slug='authenticated' and (description is not null or description_i18n <> '{}'::jsonb)) then raise exception 'Authenticated trigger path failed'; end if;
end$$;
update unified_tags set description='Related reading: Consent.', short_description='Related guides: Consent', description_i18n='{"en":"Related reading: Consent."}',prose_reviewed_at=now() where slug='new';
do $$begin
 if exists(select 1 from unified_tags where slug='new' and (description is not null or short_description is not null or description_i18n <> '{}'::jsonb or prose_reviewed_at is not null)) then raise exception 'Update guard failed'; end if;
 if has_function_privilege('anon','api_private.normalize_tag_referral_summaries()','execute') or has_function_privilege('authenticated','api_private.normalize_tag_referral_summaries()','execute') then raise exception 'Unexpected public function grant'; end if;
 if (select prosecdef from pg_proc where oid='api_private.normalize_tag_referral_summaries()'::regprocedure) then raise exception 'Unexpected security definer'; end if;
end$$;
"""
with tempfile.TemporaryDirectory(prefix='qg-tag-referrals-') as tmp:
    data = str(Path(tmp) / 'data')
    subprocess.run([str(PG/'initdb'), '-D', data, '-A', 'trust', '--no-locale', '--encoding=UTF8'],check=True,stdout=subprocess.DEVNULL)
    subprocess.run([str(PG/'pg_ctl'), '-D', data, '-l', str(Path(tmp)/'postgres.log'), '-o', f'-k {tmp} -p 55497 -c listen_addresses=', '-w', 'start'],check=True,stdout=subprocess.DEVNULL)
    try:
        patch = MIGRATION.read_text()
        result = subprocess.run([str(PG/'psql'), '-Xq', '-h', tmp, '-p', '55497', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1'],input=schema+'begin;'+patch+checks+patch+'commit;',text=True,capture_output=True)
        if result.returncode:
            raise RuntimeError(result.stderr)
        print('Tag referral summary guard: cleanup, retained links/translations, insert/update and replay passed.')
    finally:
        subprocess.run([str(PG/'pg_ctl'),'-D',data,'-m','immediate','-w','stop'],check=True,stdout=subprocess.DEVNULL)
