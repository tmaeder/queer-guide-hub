-- Recover venue guards already running in production, including helper dependencies.
-- Existing definitions may advance independently; only create missing functions.
set local lock_timeout = '5s';

do $recover_functions$
begin
 if to_regprocedure('api_private.source_record_is_geographic_area(text,jsonb)') is null then
  execute $definition_0$
CREATE OR REPLACE FUNCTION api_private.source_record_is_geographic_area(p_source text, p_raw jsonb)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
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
$function$;
$definition_0$;
 end if;
 if to_regprocedure('api_private.guard_geographic_venue_staging()') is null then
  execute $definition_1$
CREATE OR REPLACE FUNCTION api_private.guard_geographic_venue_staging()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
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
end $function$;
$definition_1$;
 end if;
 if to_regprocedure('api_private.preserve_confirmed_nonvenue()') is null then
  execute $definition_2$
CREATE OR REPLACE FUNCTION api_private.preserve_confirmed_nonvenue()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 if new.enrichment_status#>>'{nonvenue_candidate,status}' = 'confirmed' then
  new.review_status := 'archived';
  new.seo_indexable := false;
 end if;
 return new;
end $function$;
$definition_2$;
 end if;
end $recover_functions$;

revoke all on function api_private.source_record_is_geographic_area(text,jsonb) from public, anon, authenticated;
grant execute on function api_private.source_record_is_geographic_area(text,jsonb) to service_role;
revoke all on function api_private.guard_geographic_venue_staging() from public, anon, authenticated;
grant execute on function api_private.guard_geographic_venue_staging() to service_role;
revoke all on function api_private.preserve_confirmed_nonvenue() from public, anon, authenticated;
grant execute on function api_private.preserve_confirmed_nonvenue() to service_role;

drop trigger if exists zzzzzzzzzzz_confirmed_nonvenue on public.venues;
CREATE TRIGGER zzzzzzzzzzz_confirmed_nonvenue BEFORE INSERT OR UPDATE ON public.venues FOR EACH ROW EXECUTE FUNCTION api_private.preserve_confirmed_nonvenue();

drop trigger if exists zzz_geographic_venue_staging on public.ingestion_staging;
CREATE TRIGGER zzz_geographic_venue_staging BEFORE INSERT OR UPDATE OF raw_data, normalized_data, target_table, source_name ON public.ingestion_staging FOR EACH ROW EXECUTE FUNCTION api_private.guard_geographic_venue_staging();



