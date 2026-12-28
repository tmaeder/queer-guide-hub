-- Merging two events filled an empty venue_id with the venue of the duplicate, but
-- the preview left the field out: the editor could neither see nor decline it. The
-- venue then also replaced city and country.
--
-- 1. venue_id is a visible field in both merge previews, with the venue's name.
-- 2. The event list asks for a confirmation when a merge adds a venue.
-- 3. Automatic gap filling leaves fields alone that the editor chose. Before, the
--    venue was filled first and removed afterwards, and its city stayed behind.

create or replace function api_private.dedup_review_merge_keys(p_type text)
returns text[] language sql immutable set search_path to '' as $function$
  select array(select distinct key from unnest(public.merge_gap_fields(p_type) || case p_type
    when 'venue' then array['name','category']
    when 'event' then array['title','start_date','end_date','venue_name']
    when 'city' then array['name','population','region_name']
    when 'personality' then array['name','birth_date','death_date','birth_place','nationality']
    when 'milestone' then array['title','category']
    when 'marketplace' then array['title']
    else array['name'] end) key where key = any (public.merge_gap_writable_fields(p_type)));
$function$;

create or replace function api_private.merge_venue_labels(p_event_ids uuid[])
returns jsonb language sql stable security definer set search_path to '' as $function$
  select coalesce(jsonb_object_agg(v.id, concat_ws(' · ', v.name, nullif(btrim(v.address), ''), nullif(btrim(v.city), ''))), '{}')
  from public.venues v where v.id in (select e.venue_id from public.events e where e.id = any (p_event_ids))
$function$;
revoke all on function api_private.merge_venue_labels(uuid[]) from public, anon, authenticated;

-- functiondef-assert-ok: anchors are counted in the exact text replace() rewrites; "already patched" checks strip comments
do $patch$
declare
  item record;
  src text;
begin
  for item in select * from (values
    ('public.preview_dedup_review_merge(uuid,uuid)',
      '''automatic'',automatic);',
      '''automatic'',automatic,''references'',case when q.entity_type=''event'' then api_private.merge_venue_labels(array[ka,kb]) else ''{}''::jsonb end);'),
    ('public.admin_event_merge_preview(uuid,uuid[])',
      '''records'', records, ''automatic'', automatic,',
      '''records'', records, ''automatic'', automatic, ''references'', api_private.merge_venue_labels(ids),'),
    ('public.admin_event_merge_preview(uuid,uuid[])',
      'if row_data->>''venue_id'' <> keep_row->>''venue_id'' then',
      E'if keep_row->>''venue_id'' is null and row_data->>''venue_id'' is not null then\n        warnings := warnings || jsonb_build_object(''code'', ''venue_added'', ''event_id'', item.id);\n      end if;\n      if row_data->>''venue_id'' <> keep_row->>''venue_id'' then'),
    ('public.merge_gap_audit_trigger()',
      'patch := public.merge_gap_patch(kind, survivor, donor);',
      'patch := public.merge_gap_patch(kind, survivor, donor) - string_to_array(coalesce(current_setting(''app.merge_gap_skip'', true), ''''), '','');'),
    ('public.admin_merge_events(uuid,uuid[],text,jsonb,text[])',
      'foreach v_drop in array p_drop_ids loop',
      E'perform set_config(''app.merge_gap_skip'', coalesce((select string_agg(k, '','') from jsonb_object_keys(patch) k), ''''), true);\n  foreach v_drop in array p_drop_ids loop'),
    ('public.admin_merge_events(uuid,uuid[],text,jsonb,text[])',
      'if patch <> ''{}'' then',
      E'perform set_config(''app.merge_gap_skip'', '''', true);\n  if patch <> ''{}'' then'),
    ('api_private.approve_dedup_review_fields(uuid,uuid,jsonb,text)',
      'result:=api_private.approve_dedup_review(p_id,actual_keep);',
      E'perform set_config(''app.merge_gap_skip'',coalesce((select string_agg(f,'','') from jsonb_object_keys(patch) f),''''),true);\n  result:=api_private.approve_dedup_review(p_id,actual_keep);\n  perform set_config(''app.merge_gap_skip'','''',true);')
  ) p(fn, anchor, replacement) loop
    src := pg_get_functiondef(item.fn::regprocedure);
    if position(item.replacement in src) > 0 then continue; end if;
    if (length(src) - length(replace(src, item.anchor, ''))) / length(item.anchor) <> 1 then
      raise exception '% changed: anchor not found once', item.fn;
    end if;
    execute replace(src, item.anchor, item.replacement);
  end loop;
end;
$patch$;
