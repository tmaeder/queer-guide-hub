begin;

-- Keep checking unchanged URLs against current rules, but parse each URL
-- once instead of expanding both regex helpers across the host registry.
create or replace function public.listing_source_kind(p_url text)
returns text language sql stable strict set search_path = '' as $$
  with parsed as materialized (
    select public.url_host(p_url) as host, public.url_path(p_url) as path
  )
  select l.kind
    from parsed p join public.listing_source_hosts l
      on (p.host = l.host or p.host like '%.' || l.host)
     and (l.path_prefix = '' or p.path like l.path_prefix || '%')
   order by case l.kind when 'listing' then 0 when 'booking' then 1 else 2 end
   limit 1
$$;

-- Run the event-specific equivalent of the shared unchanged-input check
-- before its DECLARE block serializes both full rows and checks admin status.
-- Keep the original block intact for inserts, forced modes and other tables.
do $patch$
declare
  original text;
  definition text;
  guard text := $guard$
BEGIN
 IF TG_TABLE_NAME='events' AND TG_OP='UPDATE'
    AND coalesce(current_setting('app.entity_tag_mode',true),'') NOT IN ('legacy','source','review') THEN
   IF NEW.tags IS NOT DISTINCT FROM OLD.tags
      AND NEW.description IS NOT DISTINCT FROM OLD.description
      AND coalesce(NEW.title,'') IS NOT DISTINCT FROM coalesce(OLD.title,'')
      AND NEW.website IS NOT DISTINCT FROM OLD.website
      AND NEW.target_groups IS NOT DISTINCT FROM OLD.target_groups
      AND NEW.event_type IS NOT DISTINCT FROM OLD.event_type
      AND NEW.accessibility_attributes IS NOT DISTINCT FROM OLD.accessibility_attributes THEN
     RETURN NEW;
   END IF;
 END IF;
$guard$;
begin
  select prosrc, pg_get_functiondef(oid) into strict original, definition
  from pg_proc where oid='api_private.entity_tags_before_write()'::regprocedure;
  if position('v_row jsonb:=to_jsonb(NEW)' in original)=0
     or position('v_row->''accessibility_attributes''' in original)=0 then
    raise exception 'Review event tag inputs before changing the tag trigger';
  end if;
  execute replace(definition, original, guard || rtrim(original, E' ;\n\r\t') || E';\nEND;\n');
end
$patch$;

commit;
