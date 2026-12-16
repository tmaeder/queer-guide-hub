-- Retired vocabulary has no translation destination. Close obsolete proposals
-- without invoking tag writers or changing the historical dictionary record.
do $lifecycle$
declare original text;clean text;needle text:=$old$elsif s.entity_type='personalities' and e->>'visibility' is distinct from 'public' then$old$;
begin
 select pg_get_functiondef('public.auto_apply_ai_translation(uuid)'::regprocedure),
  regexp_replace(regexp_replace(pg_get_functiondef('public.auto_apply_ai_translation(uuid)'::regprocedure),
   '/\*.*?\*/','','gs'),'--[^\n]*','','g') into original,clean;
 if (length(clean)-length(replace(clean,needle,'')))/length(needle)<>1
 then raise exception 'Translation lifecycle contract changed';end if;
 execute replace(original,needle,$new$elsif s.entity_type='unified_tags' and e->>'status'='deprecated' then
  if e->>'restoration_review_required' is distinct from 'false'
   or e->>'human_reviewed' is distinct from 'false'
   or jsonb_path_exists(jsonb_build_array(e->'field_provenance',e->'enrichment_status'),
    '$.** ? (exists(@.manual_hold) || exists(@.manual_review_required) || exists(@.requires_confirm) || exists(@.force_review) || exists(@.human_reviewed) || exists(@.governance_resolution) || exists(@.hard_blocker))')
   or exists(select 1 from (values(e->'field_provenance'->col),(e->'field_provenance'->col->s.locale)) p(v)
    where lower(coalesce(v->>'source','')) in('human','manual','user','admin')) then
   return jsonb_build_object('status','skipped','reason','editorial_hold');
  end if;
  disposition:='superseded';explanation:='Vocabulary retired; obsolete translation closed without changing the dictionary.';
 $new$||needle);
end $lifecycle$;
