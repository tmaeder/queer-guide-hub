-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 20261215191055 with no repo file — the signature of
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
create or replace function api_private.guard_geographic_venue_staging()
returns trigger language plpgsql set search_path = '' as $fn$
declare
 n jsonb := coalesce(new.normalized_data, '{}'::jsonb);
 reason text;
 name_key text := public.normalize_name(n->>'name');
begin
 if new.target_table <> 'venues' then return new; end if;
 if api_private.source_record_is_geographic_area(new.source_name, new.raw_data) then
  reason := 'source_describes_geographic_area';
 elsif name_key <> '' and coalesce(n->>'category','other') = 'other'
  and nullif(btrim(n#>>'{location,address}'),'') is null
  and nullif(btrim(n->>'description'),'') is null
  and nullif(btrim(coalesce(n#>>'{contacts,website}',n->>'website')),'') is null
  and nullif(btrim(coalesce(n#>>'{contacts,phone}',n->>'phone')),'') is null
  and nullif(btrim(coalesce(n#>>'{contacts,email}',n->>'email')),'') is null
  and not exists(select 1 from jsonb_array_elements_text(
   case when jsonb_typeof(n->'tags')='array' then n->'tags' else '[]'::jsonb end) tag
   where lower(tag) not in ('mixed','queer-friendly','gay-friendly','lgbtq-friendly')) then
  if exists(select 1 from public.countries c where c.name_normalized = name_key) then
   reason := 'matches_country_name';
  elsif name_key = public.normalize_name(n#>>'{location,city}')
   and exists(select 1 from public.cities c where c.name_normalized = name_key) then
   reason := 'matches_city_name';
  elsif exists(select 1 from public.queer_villages q join public.cities c on c.id=q.city_id
   where public.normalize_name(q.name)=name_key
    and c.name_normalized=public.normalize_name(n#>>'{location,city}')) then
   reason := 'matches_queer_village_name';
  end if;
 end if;
 if reason is null then return new; end if;
 -- Never disturb historical commit receipts when only an observation is refreshed.
 if new.disposition in ('inserted','updated') then return new; end if;
 new.ai_validation_status := 'needs_review';
 new.review_status := 'pending_review';
 new.normalized_data := jsonb_set(n, '{metadata}',
  coalesce(n->'metadata','{}'::jsonb) || jsonb_build_object('geographic_area_candidate',reason));
 new.error_message := 'Geographic area requires destination review before venue import';
 if new.source_name='wikipedia'
  or exists(select 1 from public.venue_sources s join public.venues v on v.id=s.venue_id
   where s.source_slug=new.source_name and s.source_entity_id=new.source_entity_id
    and v.enrichment_status#>>'{nonvenue_candidate,status}'='confirmed') then
  new.disposition := 'rejected';
 end if;
 return new;
end $fn$;
;

