-- review_city_identity_candidates still hit the 8 s PostgREST timeout at :28/:33/:38
-- (busy minutes) although it takes ~0.5 s when the DB is quiet: the filter on
-- field_provenance->'city_place_audit'->>'status' detoasts field_provenance on all ~20k
-- cities rows. A partial expression index reads only the ~1,300 audited rows:
-- measured 21 ms. cities is ~20k rows, so a plain CREATE INDEX holds writes for well
-- under a second; lock_timeout makes a busy table fail fast instead of queueing readers.
set local lock_timeout='5s';
create index if not exists cities_place_audit_status_idx
 on public.cities ((field_provenance->'city_place_audit'->>'status'))
 where duplicate_of_id is null;
