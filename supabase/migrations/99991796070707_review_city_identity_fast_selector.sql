-- review_city_identity_candidates hit the 8 s PostgREST statement timeout on its first
-- live run (57014 at 20:28, DB busy): 3.3 s of its 3.7 s was the per-row "has venues"
-- ORDER BY over ~1,060 candidates. Ordering by QID presence alone keeps the useful part
-- (cheap rows first) and runs in ~0.4 s.
create or replace function api_private.review_city_identity_candidates(p_limit integer default 12)
returns table(id uuid, name text, wikidata_qid text, country_code text, latitude numeric, longitude numeric, audit_status text)
language sql stable security definer set search_path='' as $fn$
 select c.id, c.name, c.wikidata_qid, co.code, c.latitude::numeric, c.longitude::numeric, c.field_provenance->'city_place_audit'->>'status'
 from public.cities c left join public.countries co on co.id=c.country_id
 where c.duplicate_of_id is null
   and c.field_provenance->'city_place_audit'->>'status' in ('review','unresolved')
   and coalesce(c.enrichment_status#>>'{disposition,state}','') <> 'not_a_city'
   and c.latitude is not null and c.longitude is not null
   and coalesce((c.enrichment_status#>>'{city_identity_autonomy,at}')::timestamptz, 'epoch') < now()-interval '7 days'
 order by (c.wikidata_qid is not null) desc, c.id
 limit greatest(1, least(50, coalesce(p_limit,12)))
$fn$;
revoke all on function api_private.review_city_identity_candidates(integer) from public, anon, authenticated;
grant execute on function api_private.review_city_identity_candidates(integer) to service_role;
