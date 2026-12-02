#!/usr/bin/env python3
"""Execute glossary indexing migration and lifecycle checks in disposable PostgreSQL."""
import os
from pathlib import Path
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[3]
PG = Path(os.environ.get('PG_BINDIR', '/opt/homebrew/opt/postgresql@17/bin'))
MIGRATION = ROOT / 'supabase/migrations/99991796218367_searchable_glossary_utility_tags.sql'
BACKFILL = ROOT / 'supabase/migrations/99991796218811_glossary_keyword_backfill.sql'
FIXTURE = """
create extension unaccent;
create schema extensions;
create domain geography as text;
create table unified_tags (
 id uuid primary key default gen_random_uuid(), name text, description text,
 short_description text, category text, name_i18n jsonb, description_i18n jsonb,
 entity_kind text default 'concept', slug text, image_url text,
 status text default 'active', publication_role text default 'utility',
 merged_into_id uuid, deprecated_at timestamptz,
 restoration_review_required boolean default false, seo_indexable boolean default false
);
create table search_documents (
 doc_id text primary key, entity_type text, entity_id uuid, title text,
 description text, search_tsv tsvector, facets jsonb, geog geography,
 trust_score smallint, liveness_status text, is_featured boolean,
 quality_score smallint, closed_at timestamptz, start_date timestamptz,
 end_date timestamptz, is_free boolean, price_min numeric, price_max numeric,
 slug text, image_url text, city text, country text, content_language text,
 updated_at timestamptz, unique(entity_type,entity_id)
);
create table tag_assignments_norm(entity_id uuid,entity_type text,tag_id uuid);
create table tag_aliases(id uuid,alias_name text,canonical_tag_id uuid);
create table search_synonyms(tag_alias_id uuid,status text);
create table search_reindex_queue(entity_type text,entity_id uuid);
create table embedding_calls(doc_id text);
create function search_embeddings_pull_on_doc_insert() returns trigger language plpgsql as $$
begin insert into embedding_calls values(new.doc_id); return new; end$$;
create trigger trg_sd_pull_embedding after insert on search_documents
 for each row execute function search_embeddings_pull_on_doc_insert();
create function i18n_to_tsv(jsonb,text) returns tsvector language sql as
 $$select to_tsvector('simple',coalesce($1::text,''))$$;
create function search_documents_sync() returns trigger language plpgsql as $$
begin
 insert into search_reindex_queue values(tg_argv[0],coalesce(new.id,old.id));
 return coalesce(new,old);
end$$;
insert into unified_tags(name,slug,publication_role,name_i18n) values
 ('Chemsex','chemsex','utility','{"de":"Chemsex"}'),
 ('Article','article','article','{}'),
 ('Redirect','redirect','entity_redirect','{}');
insert into unified_tags(name,slug,status) values ('Inactive','inactive','inactive');
insert into unified_tags(name,slug,restoration_review_required) values ('Review','review',true);
insert into unified_tags(name,slug,merged_into_id) select 'Merged','merged',id from unified_tags where slug='chemsex';
insert into unified_tags(name,slug,deprecated_at) values ('Deprecated','deprecated',now());
create temp table original_tags as select * from unified_tags;
"""
CHECKS = """
do $$begin
 if (select count(*) from search_reindex_queue)<>2 then
  raise exception 'Backfill did not queue exactly the eligible missing tags';
 end if;
end$$;
-- The keyword backfill must leave semantic work queued and restore its trigger.
""" + BACKFILL.read_text() + """
do $$begin
 if exists(select 1 from embedding_calls) then raise exception 'Keyword backfill ran expensive embedding trigger'; end if;
 if (select count(*) from search_reindex_queue)<>2 then raise exception 'Semantic work lost'; end if;
 if not exists(select 1 from pg_trigger where tgname='trg_sd_pull_embedding' and tgenabled='O') then
  raise exception 'Embedding trigger not restored';
 end if;
end$$;
truncate search_reindex_queue;
do $$begin
 if (select array_agg(slug order by slug) from search_documents) is distinct from array['article','chemsex'] then
  raise exception 'Eligibility regression: article/utility must be indexed; redirects, inactive, merged, deprecated and restoration candidates excluded';
 end if;
 if exists(select * from unified_tags except select * from original_tags) then
  raise exception 'Indexing changed editorial/SEO state';
 end if;
 if not exists(select 1 from search_documents where slug='chemsex' and search_tsv @@ plainto_tsquery('simple','chemsex')) then
  raise exception 'Chemsex is not keyword searchable';
 end if;
end$$;
-- A single-entity refresh must not touch another indexed record.
update search_documents set updated_at='2000-01-01' where slug='article';
select search_documents_index_tags((select id from unified_tags where slug='chemsex'));
do $$begin
 if not exists(select 1 from search_documents where slug='article' and updated_at='2000-01-01') then
  raise exception 'Scoped reindex touched unrelated tag';
 end if;
end$$;
update unified_tags set name_i18n='{"de":"Chemsex neu"}' where slug='chemsex';
do $$begin if (select count(*) from search_reindex_queue)<>1 then raise exception 'Translation name trigger missing'; end if; end$$;
truncate search_reindex_queue;
update unified_tags set description_i18n='{"de":"Definition"}' where slug='chemsex';
do $$begin if (select count(*) from search_reindex_queue)<>1 then raise exception 'Translation description trigger missing'; end if; end$$;
truncate search_reindex_queue;
update unified_tags set publication_role='article' where slug='chemsex';
do $$begin if (select count(*) from search_reindex_queue)<>1 then raise exception 'Publication role trigger missing'; end if; end$$;
truncate search_reindex_queue;
update unified_tags set restoration_review_required=true where slug='chemsex';
do $$begin
 if (select count(*) from search_reindex_queue)<>1 then
  raise exception 'Publication, restoration or translation change failed to enqueue reindex';
 end if;
end$$;
-- The existing drain deletes the old document before calling the indexer.
delete from search_documents where slug='chemsex';
select search_documents_index_tags((select id from unified_tags where slug='chemsex'));
do $$begin
 if exists(select 1 from search_documents where slug='chemsex') then
  raise exception 'Restoration candidate leaked back into search';
 end if;
end$$;
"""

with tempfile.TemporaryDirectory(prefix='qg-search-glossary-') as temporary:
    data = Path(temporary) / 'data'
    subprocess.run([str(PG/'initdb'), '-D', str(data), '-A', 'trust', '--no-locale', '--wal-segsize=1'], check=True, stdout=subprocess.DEVNULL)
    subprocess.run([str(PG/'pg_ctl'), '-D', str(data), '-l', str(Path(temporary)/'postgres.log'), '-o', f'-k {temporary} -p 55498 -c listen_addresses= -c min_wal_size=2MB -c max_wal_size=16MB', '-w', 'start'], check=True, stdout=subprocess.DEVNULL)
    command = [str(PG/'psql'), '-h', temporary, '-p', '55498', '-d', 'postgres', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1']
    try:
        migration = MIGRATION.read_text()
        subprocess.run(command, input=FIXTURE+migration+migration+CHECKS, text=True, check=True, stdout=subprocess.DEVNULL)
    finally:
        subprocess.run([str(PG/'pg_ctl'), '-D', str(data), '-m', 'fast', '-w', 'stop'], check=True, stdout=subprocess.DEVNULL)
print('PASS: glossary eligibility, Chemsex keyword recall, editorial/SEO preservation, scoped refresh, idempotency, translation/publication/restoration lifecycle')
