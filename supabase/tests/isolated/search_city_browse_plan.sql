set search_path=public,extensions;
explain (analyze, format json) with p2 as materialized (
select 'Zurich'::text q0,'Zurich'::text dcity,'zurich'::text boost_city,null::text eff_q
), base as (select sd.* from public.search_documents sd cross join p2 p where p.eff_q is null and p.boost_city is null
  union all
  select sd.* from public.search_documents sd cross join p2 p where p.eff_q is null and p.boost_city is not null and lower(sd.city)=p.boost_city
  union all
  select sd.* from public.search_documents sd cross join p2 p where p.eff_q is null and p.boost_city is not null and p.dcity is not null and sd.city is null and sd.search_tsv @@ websearch_to_tsquery('simple',unaccent(p.q0)))
select count(*) from base;
