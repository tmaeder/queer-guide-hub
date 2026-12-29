-- The nightly city sync's optimized copy of city_quality_profile omitted
-- the translation receipt stamp added by 99991796154065. The resumed Dec 29
-- sync reported 1,410 stale translations; the current live locale values in
-- the measured pending/rejected cohort exactly matched applied source receipts.
-- Restore parity, and keep internal translation warnings out of the unrelated
-- missing-external-source default-deny lane. No row, visibility, automation
-- state or prior review decision is changed by this migration.
set local lock_timeout = '5s';

-- pg_get_functiondef re-parses default expressions. Compare their deparsed
-- values rather than parser-internal node representation, while retaining
-- every other contract field (owner, privileges, language, security, config).

do $profile$
declare
  v_oid oid := to_regprocedure('public._city_quality_full_profile()');
  v_src text;
  v_before_meta jsonb;
  v_view text := pg_get_viewdef('public.city_quality_profile'::regclass);
  v_anchor text := $a$WHEN f.seo_indexable AND f.description_i18n <> '{}'::jsonb AND COALESCE((f.field_provenance -> 'description'::text) ->> 'source_hash'::text, ''::text) <> f.current_description_hash THEN 'CITY_TRANSLATION_STALE'::text$a$;
  v_replacement text := $b$WHEN f.seo_indexable AND f.description_i18n <> '{}'::jsonb AND COALESCE((f.field_provenance -> 'description'::text) ->> 'source_hash'::text, ''::text) <> f.current_description_hash AND COALESCE((f.field_provenance -> 'description_i18n'::text) ->> 'source_hash'::text, ''::text) <> f.current_description_hash THEN 'CITY_TRANSLATION_STALE'::text$b$;
begin
  if v_oid is null then raise exception 'city quality full profile missing'; end if;
  -- PostgreSQL's view deparser may omit the relation alias or vary parentheses.
  -- Match the actual JSON access path, not pretty-printed qualification.
  if position($v$field_provenance->'description_i18n'::text->>'source_hash'::text$v$
      in regexp_replace(v_view, '[[:space:]()]', '', 'g'))=0 then
    raise exception 'canonical city quality profile translation stamp missing';
  end if;
  select (to_jsonb(p)-'prosrc'-'prosqlbody'-'proargdefaults') || jsonb_build_object('argument_defaults',pg_get_expr(p.proargdefaults,0),'function_arguments',pg_get_function_arguments(p.oid)) into v_before_meta from pg_proc p where p.oid=v_oid;
  v_src := pg_get_functiondef(v_oid);
  if (length(v_src)-length(replace(v_src,v_anchor,'')))/length(v_anchor) <> 1 then
    raise exception 'city quality full-profile translation detector changed';
  end if;
  execute replace(v_src,v_anchor,v_replacement);
  if v_before_meta is distinct from (select (to_jsonb(p)-'prosrc'-'prosqlbody'-'proargdefaults') || jsonb_build_object('argument_defaults',pg_get_expr(p.proargdefaults,0),'function_arguments',pg_get_function_arguments(p.oid)) from pg_proc p where p.oid=v_oid) then
    raise exception 'city quality full-profile function contract changed';
  end if;
end $profile$;

-- CITY_TRANSLATION_STALE is a detector warning about stored source receipts,
-- not an external publisher proposal. Missing outside research cannot decide it.
-- Existing city sync / receipt reconciliation remains the decision authority.
do $deny$
declare
  v_oid oid := to_regprocedure('api_private.run_review_default_deny(integer,boolean)');
  v_src text;
  v_before_meta jsonb;
  v_anchor text := $a$coalesce(wl.item #>> '{meta,review_type}', '') not in ('city_map_coordinates_unresolved','city_link_conflict')$a$;
begin
  if v_oid is null then raise exception 'default deny runner missing'; end if;
  select (to_jsonb(p)-'prosrc'-'prosqlbody'-'proargdefaults') || jsonb_build_object('argument_defaults',pg_get_expr(p.proargdefaults,0),'function_arguments',pg_get_function_arguments(p.oid)) into v_before_meta from pg_proc p where p.oid=v_oid;
  v_src := pg_get_functiondef(v_oid);
  if (length(v_src)-length(replace(v_src,v_anchor,'')))/length(v_anchor) <> 1 then
    raise exception 'default deny city geography exclusion changed';
  end if;
  execute replace(v_src,v_anchor,$b$coalesce(wl.item #>> '{meta,review_type}', '') not in ('city_map_coordinates_unresolved','city_link_conflict','CITY_TRANSLATION_STALE')$b$);
  if v_before_meta is distinct from (select (to_jsonb(p)-'prosrc'-'prosqlbody'-'proargdefaults') || jsonb_build_object('argument_defaults',pg_get_expr(p.proargdefaults,0),'function_arguments',pg_get_function_arguments(p.oid)) from pg_proc p where p.oid=v_oid) then
    raise exception 'default deny function contract changed';
  end if;
end $deny$;
