-- Keep 'accepted_unverified' city identities in the evidence loop.
--
-- The review UI session is clearing blocked "city or subdivision?" cases for
-- content-bearing cities by moving their place audit to 'accepted_unverified': kept as
-- a city, no verification claimed, and not re-flagged by geo_cms_classification_issue
-- (which only flags non_city / review / unresolved). Without this change the
-- review-city-identity worker would never look at them again. It now also selects
-- 'accepted_unverified' (same 7-day retry) and may upgrade it to 'settlement' when
-- Wikidata class, a pin within 10 km, country and name agree.
-- Patched from the live definitions with exactly-once anchors, not restated.
set local lock_timeout='5s';

do $patch$
declare s text;
 a_sel text := $a$->>'status' in ('review','unresolved')$a$;
 b_sel text := $a$->>'status' in ('review','unresolved','accepted_unverified')$a$;
 a_rec text := $a$not in ('review','unresolved')$a$;
 b_rec text := $a$not in ('review','unresolved','accepted_unverified')$a$;
begin
 s := pg_get_functiondef('api_private.review_city_identity_candidates(integer)'::regprocedure);
 if (length(s)-length(replace(s,a_sel,'')))/length(a_sel) <> 1 then raise exception 'selector anchor changed'; end if;
 execute replace(s, a_sel, b_sel);
 s := pg_get_functiondef('api_private.review_city_identity_record(uuid,text,jsonb)'::regprocedure);
 if (length(s)-length(replace(s,a_rec,'')))/length(a_rec) <> 1 then raise exception 'recorder anchor changed'; end if;
 execute replace(s, a_rec, b_rec);
end $patch$;

do $verify$ begin
 if position('accepted_unverified' in pg_get_functiondef('api_private.review_city_identity_candidates(integer)'::regprocedure)) = 0
  or position('accepted_unverified' in pg_get_functiondef('api_private.review_city_identity_record(uuid,text,jsonb)'::regprocedure)) = 0 then
  raise exception 'accepted_unverified not wired into the city identity worker'; end if;
 perform * from api_private.review_city_identity_candidates(1);
end $verify$;
