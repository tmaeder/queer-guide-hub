-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 99991797361409 with no repo file — the signature of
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
-- Geographic imports stay reviewable; confirmed non-venues cannot be republished.
set local lock_timeout = '5s';

create or replace function api_private.source_record_is_geographic_area(p_source text, p_raw jsonb)
returns boolean language sql immutable set search_path = '' as $fn$
 select coalesce(case
 when p_source = 'wikipedia' then p_raw->>'source_url' = 'https://en.wikipedia.org/wiki/List_of_gay_villages'
 when p_source = 'lavenderatlas' and p_raw->'categories' ? 'landmarks-history'
  and nullif(p_raw->>'start_date','') is null then
  coalesce((regexp_match(lower(coalesce(p_raw->>'name','') || ' ' || coalesce(nullif(p_raw->>'description',''),p_raw->>'tagline','')),
   '\m(neighbou?rhoods?|districts?|quarters?|suburbs?|gay villages?|gay heartland|valley|strip|corridor|street|stretch|nightlife areas?|central lgbtq\+ area|complex|bookshop|bookstore|book|theat(re|er)|cinema|movie palace|fixture|venue|pylons?|plaza|markers?|walk|galler(y|ies)|museums?|archives?|memorial|monument|sculpture|beach|park|crossing|landmark|hotel|bar|club|restaurant|sauna)\M'))[1]
   ~ '^(neighbou?rhoods?|districts?|quarters?|suburbs?|gay villages?|gay heartland|valley|strip|corridor|street|stretch|nightlife areas?|central lgbtq\+ area|complex)$', false)
  or (p_raw->>'name' in ('Short North Arts District','Cedar Springs Strip','Frei Caneca')
   and coalesce(p_raw->>'description','') ~* '(nightlife|bars|clubs)')
 else false end, false)
$fn$;
revoke all on function api_private.source_record_is_geographic_area(text,jsonb) from public, anon, authenticated;
grant execute on function api_private.source_record_is_geographic_area(text,jsonb) to service_role;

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
  and nullif(btrim(n#>>'{contacts,website}'),'') is null
  and nullif(btrim(n#>>'{contacts,phone}'),'') is null
  and nullif(btrim(n#>>'{contacts,email}'),'') is null
  and coalesce(n->'tags','[]'::jsonb) in ('[]'::jsonb,'null'::jsonb) then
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
revoke all on function api_private.guard_geographic_venue_staging() from public,anon,authenticated;
grant execute on function api_private.guard_geographic_venue_staging() to service_role;

create trigger zzz_geographic_venue_staging
before insert or update of raw_data, normalized_data, target_table, source_name on public.ingestion_staging
for each row execute function api_private.guard_geographic_venue_staging();

create or replace function api_private.preserve_confirmed_nonvenue()
returns trigger language plpgsql set search_path = '' as $fn$
begin
 if new.enrichment_status#>>'{nonvenue_candidate,status}' = 'confirmed' then
  new.review_status := 'archived';
  new.seo_indexable := false;
 end if;
 return new;
end $fn$;
revoke all on function api_private.preserve_confirmed_nonvenue() from public,anon,authenticated;
grant execute on function api_private.preserve_confirmed_nonvenue() to service_role;

-- Run after category, geography and provider publication triggers.
create trigger zzzzzzzzzzz_confirmed_nonvenue
before insert or update on public.venues
for each row execute function api_private.preserve_confirmed_nonvenue();
;

