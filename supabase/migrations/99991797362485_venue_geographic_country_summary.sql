-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 99991797362485 with no repo file — the signature of
-- MCP `apply_migration`, which stamps a version and commits nothing. An applied
-- version with no file fails migration-versions on every PR in the repo and
-- makes `db push` refuse to run.
--
-- Reconstructed from `schema_migrations.statements`, which holds the PARSED
-- statements: trailing semicolons are stripped (re-added here) and any original
-- comment header is NOT recorded, so the reasoning that accompanied this
-- migration is lost. Verified by md5 against a server-computed digest.
--
-- Never re-run: `db push` matches on version and skips an applied one. The file
-- exists so history is complete and a rebuild from zero works.
set local lock_timeout='5s';
do $classifier$
declare definition text; anchor text := $a$when p_source = 'wikipedia' then$a$;
begin
 definition := pg_get_functiondef('api_private.source_record_is_geographic_area(text,jsonb)'::regprocedure);
 if (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 then
  raise exception 'Geographic source classifier changed';
 end if;
 execute replace(definition,anchor,$a$when p_source = 'nude-places' then
  p_raw->>'name'=p_raw->>'country' and p_raw->>'wiki_title'=p_raw->>'country'
  and coalesce(p_raw->>'description','') ~* '^(some|many|public|in|there|naturism|nudity)\M'
 when p_source = 'wikipedia' then$a$);
end $classifier$;

do $archive$
declare r record; result jsonb;
begin
 for r in select distinct v.id from public.venues v join public.venue_sources s on s.venue_id=v.id
  where s.source_slug='nude-places' and v.duplicate_of_id is null and v.review_status<>'archived'
   and api_private.source_record_is_geographic_area(s.source_slug,s.payload->'raw')
   and v.name_normalized=public.normalize_name(s.payload#>>'{raw,name}')
 loop
  result := public.decide_venue_nonvenue(r.id,true,
   'National bathing overview, not a named physical venue. Wikipedia source identifies the entire country. Source and country records preserved. Batch: venue_geographic_country_summary.',
   false);
  if result->>'ok' is distinct from 'true' then raise exception 'Country summary archive refused: %',result;end if;
  update public.venues set enrichment_status=enrichment_status ||
   jsonb_build_object('geographic_venue_repair',jsonb_build_object('at',now(),
    'reason','national_bathing_overview','event_links','[]'::jsonb))
  where id=r.id;
 end loop;
end $archive$;
;

