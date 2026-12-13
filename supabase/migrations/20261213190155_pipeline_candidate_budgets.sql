alter function public.find_venue_duplicate_candidates(text,text,text,text,numeric,numeric,uuid,integer,text,text,text)
 set statement_timeout='30s';
alter function public.find_hotel_duplicate_candidates(text,text,text,text,numeric,numeric,uuid,jsonb,text,integer,text)
 set statement_timeout='30s';
alter function public.find_marketplace_duplicate_candidates(text,text,text,text,text,text,integer)
 set statement_timeout='30s';

-- Spartacus' adapter imports going-out venues and saunas into venues. It has
-- no accommodation mode and does not feed this hotel's normalize/commit path.
-- Keep it in venue ingestion; remove the unrelated source from the hotel DAG.
with graph as (
 select d.id,array(select n->>'id' from jsonb_array_elements(d.nodes) n
   where n->>'type'='source-spartacus') removed
 from public.pipeline_definitions d where d.name='hotel-ingestion-pipeline'
)
update public.pipeline_definitions d set
 nodes=(select coalesce(jsonb_agg(n),'[]') from jsonb_array_elements(d.nodes) n where not(n->>'id'=any(g.removed))),
 edges=(select coalesce(jsonb_agg(e),'[]') from jsonb_array_elements(d.edges) e where not(e->>'source'=any(g.removed) or e->>'target'=any(g.removed))),
 version=d.version+1,updated_at=now()
from graph g where d.id=g.id and cardinality(g.removed)>0;
notify pgrst,'reload schema';
