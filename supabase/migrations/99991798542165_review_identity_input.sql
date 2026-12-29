-- Project only identity fields, preserving null keys. Generate the same
-- PL/pgSQL branch in both triggers without passing a wide record at runtime.
do $patch$
declare
  guard text := pg_get_functiondef('api_private.guard_content_insert()'::regprocedure);
  sync_fn text := pg_get_functiondef('api_private.sync_content_identity()'::regprocedure);
  projection constant text := $fields$
 if kind='venue' then
   d:=pg_catalog.jsonb_build_object(
    'id', new.id, 'name', new.name, 'city', new.city,
    'city_id', new.city_id, 'country', new.country, 'country_id', new.country_id,
    'address', new.address, 'website', new.website, 'website_domain', new.website_domain,
    'phone', new.phone, 'phone_e164', new.phone_e164, 'email', new.email,
    'platform_ids', new.platform_ids, 'data_source', new.data_source, 'external_id', new.external_id,
    'quality_score', new.quality_score, 'is_featured', new.is_featured, 'created_at', new.created_at,
    'duplicate_of_id', new.duplicate_of_id, 'review_status', new.review_status, 'closed_at', new.closed_at,
    'description', new.description, 'category', new.category);
 else
   d:=pg_catalog.jsonb_build_object(
    'id', new.id, 'title', new.title, 'city', new.city,
    'city_id', new.city_id, 'country', new.country, 'country_id', new.country_id,
    'address', new.address, 'website', new.website, 'start_date', new.start_date,
    'end_date', new.end_date, 'venue_id', new.venue_id, 'venue_name', new.venue_name,
    'edition', new.edition, 'parent_event_id', new.parent_event_id, 'event_type', new.event_type,
    'festival_id', new.festival_id, 'date_status', new.date_status, 'data_source', new.data_source,
    'external_id', new.external_id, 'quality_score', new.quality_score, 'is_featured', new.is_featured,
    'created_at', new.created_at, 'duplicate_of_id', new.duplicate_of_id, 'status', new.status,
    'review_status', new.review_status, 'description', new.description);
 end if;
 $fields$;
begin
  if strpos(guard,projection)=0 then
    if strpos(guard,'d jsonb:=to_jsonb(NEW);')=0 or strpos(guard,'if NEW.duplicate_of_id')=0 then
      raise exception 'Unexpected identity guard input';
    end if;
    guard:=replace(guard,'d jsonb:=to_jsonb(NEW);','d jsonb;');
    execute replace(guard,'if NEW.duplicate_of_id',projection||'if NEW.duplicate_of_id');
  end if;
  if strpos(sync_fn,projection)=0 then
    if strpos(sync_fn,'declare kind text')=0 or strpos(sync_fn,'perform api_private.cache_content_identity(kind,to_jsonb(NEW))')=0 then
      raise exception 'Unexpected identity sync input';
    end if;
    sync_fn:=replace(sync_fn,'declare kind text','declare d jsonb; kind text');
    execute replace(sync_fn,'perform api_private.cache_content_identity(kind,to_jsonb(NEW))',
      projection||'perform api_private.cache_content_identity(kind,d)');
  end if;
end
$patch$;

-- Compare the complete derived row, so a stale key is repaired even when the
-- source document is unchanged. Identical entries need no new tuple or indexes.
do $patch$
declare
  def text := pg_get_functiondef('api_private.cache_content_identity(text,jsonb)'::regprocedure);
  anchor constant text := 'document=excluded.document';
  guard constant text := ' where content_identity_cache.* is distinct from excluded.*';
begin
  if strpos(def,anchor||guard)>0 then return; end if;
  if length(def)-length(replace(def,anchor,''))<>length(anchor) then
    raise exception 'Unexpected identity cache upsert';
  end if;
  execute replace(def,anchor,anchor||guard);
end
$patch$;
