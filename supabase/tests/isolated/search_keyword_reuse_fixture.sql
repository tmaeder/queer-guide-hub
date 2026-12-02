-- Deterministic vector/geo stubs exercise admission, not HNSW or PostGIS.
create extension unaccent with schema extensions;
create domain extensions.vector as double precision[];
create domain extensions.geography as double precision[];
create domain extensions.geometry as double precision[];
create function extensions.fixture_distance(extensions.vector,extensions.vector) returns double precision
language sql immutable as $$select abs($1[1]-$2[1])$$;
create operator extensions.<=> (leftarg=extensions.vector,rightarg=extensions.vector,procedure=extensions.fixture_distance);
create function extensions.st_makepoint(double precision,double precision) returns double precision[]
language sql immutable as $$select array[$1,$2]$$;
create function extensions.st_setsrid(double precision[],integer) returns double precision[]
language sql immutable as $$select $1$$;
create function extensions.st_distance(extensions.geography,extensions.geography) returns double precision
language sql immutable as $$select abs($1[1]-$2[1])$$;
create function extensions.st_dwithin(extensions.geography,extensions.geography,double precision) returns boolean
language sql immutable as $$select extensions.st_distance($1,$2)<=$3$$;
create function extensions.st_x(extensions.geometry) returns double precision language sql immutable as $$select $1[1]$$;
create function extensions.st_y(extensions.geometry) returns double precision language sql immutable as $$select $1[2]$$;
create function public.immutable_unaccent(text) returns text language sql immutable as $$select extensions.unaccent($1)$$;
delete from search_documents where title like 'Community member%' and quality_score>0.01;
alter table search_documents
 add column doc_id text,
 add column description text default 'Fixture description',
 add column search_tsv tsvector,
 add column facets jsonb default '{"category":"Club","tags":["community"]}',
 add column geog extensions.geography,
 add column trust_score smallint default 80,
 add column lgbtq_score real default 0.7,
 add column is_free boolean default true,
 add column price_min numeric default 0,
 add column price_max numeric default 10;
update search_documents set title='Gay bar '||entity_id where title like 'Community member%' and quality_score<=0.005;
update search_documents set doc_id=entity_type||':'||entity_id,search_tsv=to_tsvector('simple',title);
create unique index search_fixture_doc_id on search_documents(doc_id);
create index search_documents_tsv_gin on search_documents using gin(search_tsv);
create table search_embeddings(doc_id text,embedding extensions.vector);
insert into search_embeddings select doc_id,array[quality_score::double precision]::extensions.vector from search_documents;
analyze search_documents;

update search_documents set geog=array[13.0,52.0]::extensions.geography where title like 'Gay bar%' and quality_score<0.002;
