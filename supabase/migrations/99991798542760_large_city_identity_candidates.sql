-- Both indexes were built concurrently on production. Transactional replay
-- creates them only where missing. Events add no entries to either index.
create index if not exists content_identity_venue_house
  on api_private.content_identity_cache(city_id,house_number)
  where entity_type='venue' and house_number is not null;
create index if not exists content_identity_venue_phone
  on api_private.content_identity_cache(city_id,(document->>'phone_e164'))
  where entity_type='venue' and (document->>'phone_e164') is not null;

-- c.entity_type=kind already holds. Use the literal on each venue-only
-- branch so generic plans can prove the two partial index predicates.
do $patch$
declare
  def text := pg_get_functiondef('api_private.resolve_content_identity(text,jsonb)'::regprocedure);
  house constant text := 'kind=''venue'' and hn is not null';
  phone constant text := 'kind=''venue'' and nullif(d->>''phone_e164''';
  anchor constant text := 'eligible:=matches_source' || chr(10);
  prefilter constant text := $filter$-- Only the premises/contact rule remains for different names without
   -- a source match. That rule always requires at most one edit between
   -- compact core names. Cache the incoming key once per lookup.
   if not matches_source and r.name_key is distinct from norm and r.core_tokens is not null then
     if incoming_key is null then
       incoming_key:=array_to_string(public.dedup_core_tokens(d->>'name',d->>'city'),'');
     end if;
     candidate_key:=array_to_string(r.core_tokens,'');
     if abs(length(incoming_key)-length(candidate_key))>1 then continue; end if;
     if greatest(length(incoming_key),length(candidate_key))<=255 then
       if extensions.levenshtein_less_equal(incoming_key,candidate_key,1)>1 then continue; end if;
     end if;
   end if;
   $filter$;
begin
  if strpos(def,prefilter)>0 then return; end if;
  if strpos(def,'c.entity_type=kind')=0 or strpos(def,'declare r record;')=0
     or strpos(def,house)=0 or strpos(def,phone)=0
     or length(def)-length(replace(def,anchor,''))<>length(anchor) then
    raise exception 'Unexpected content identity candidate rules';
  end if;
  def:=replace(def,house,'c.entity_type=''venue'' and hn is not null');
  def:=replace(def,phone,'c.entity_type=''venue'' and nullif(d->>''phone_e164''');
  def:=replace(def,'declare r record;','declare r record; incoming_key text; candidate_key text;');
  execute replace(def,anchor,prefilter||anchor);
end
$patch$;
