-- The full-profile helper was extracted before 99991796154065 corrected
-- the public view's stale-translation rule. Daily quality sync uses that
-- helper, not the view, creating false findings for translations carrying
-- the verified description_i18n source fingerprint.
-- Restore exactly the deployed public-view predicate. Do not write data,
-- approve unknown translations, alter schedules, or close reviews directly.
do $patch$
declare
  v_oid oid := to_regprocedure('public._city_quality_full_profile()');
  v_src text;
  v_code text;
  v_meta jsonb;
  v_view text := pg_get_viewdef('public.city_quality_profile'::regclass);
  v_old constant text := $old$COALESCE((f.field_provenance -> 'description'::text) ->> 'source_hash'::text, ''::text) <> f.current_description_hash THEN 'CITY_TRANSLATION_STALE'::text$old$;
  v_new constant text := $new$COALESCE((f.field_provenance -> 'description'::text) ->> 'source_hash'::text, ''::text) <> f.current_description_hash AND COALESCE((f.field_provenance -> 'description_i18n'::text) ->> 'source_hash'::text, ''::text) <> f.current_description_hash THEN 'CITY_TRANSLATION_STALE'::text$new$;
begin
  if v_oid is null then raise exception 'City quality helper missing'; end if;
  select pg_get_functiondef(v_oid), regexp_replace(pg_get_functiondef(v_oid), '--[^' || chr(10) || ']*', '', 'g'),
    to_jsonb(p)-'prosrc'-'prosqlbody'
    into v_src, v_code, v_meta from pg_proc p where oid=v_oid;
  if (length(v_code)-length(replace(v_code,v_new,'')))/length(v_new)=1
     and position(v_old in v_code)=0 then return; end if;
  if (length(v_code)-length(replace(v_code,v_old,'')))/length(v_old)<>1
     or (length(v_src)-length(replace(v_src,v_old,'')))/length(v_old)<>1
     or position(v_new in v_code)>0 then
    raise exception 'City translation predicate changed; verify before patching';
  end if;
  execute replace(v_src,v_old,v_new);
  if v_meta is distinct from (
       select to_jsonb(p)-'prosrc'-'prosqlbody' from pg_proc p where oid=v_oid
     ) or v_view is distinct from pg_get_viewdef('public.city_quality_profile'::regclass) then
    raise exception 'City quality helper attributes or public view changed';
  end if;
end
$patch$;
