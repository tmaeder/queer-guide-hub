-- Owner-approved policy: verify descriptive translation fidelity against the
-- existing public text, including high-risk destinations. Preserve human holds.
set local lock_timeout='5s';
create function api_private.jev_description_translation_protected(s jsonb,e jsonb)
returns boolean language plpgsql stable security definer set search_path='' as $fn$
begin
 if not coalesce(pg_input_is_valid(s->>'entity_id','uuid'),false) then return true;end if;
 return coalesce((s->>'status' in('pending','approved') and (
   s->>'reviewer_id' is not null or s->>'approved_at' is not null
   or coalesce(s->>'review_notes','') not in('','high-risk destination: human review before publishing')))
  or coalesce(e#>>'{field_provenance,description_i18n,human_reviewed}','false')='true'
  or coalesce(e#>>array['field_provenance','description_i18n',(s->>'locale'),'human_reviewed'],'false')='true'
  or coalesce(e#>'{field_provenance,description_i18n}','{}') ?| array['manual_hold','manual_review_required','requires_confirm','force_review','governance_resolution']
  or coalesce(e#>array['field_provenance','description_i18n',(s->>'locale')],'{}') ?| array['manual_hold','manual_review_required','requires_confirm','force_review','governance_resolution']
  or lower(coalesce(e#>>'{field_provenance,description_i18n,source}','')) in('human','manual','user','admin')
  or lower(coalesce(e#>>array['field_provenance','description_i18n',(s->>'locale'),'source'],'')) in('human','manual','user','admin')
  or exists(select 1 from public.content_translations t where t.table_name=s->>'entity_type' and t.record_id=(s->>'entity_id')::uuid
   and t.field_name='description' and t.language=(s->>'locale') and (t.translated_by is not null or t.editorial_reviewed_by is not null)),false);
end $fn$;
revoke all on function api_private.jev_description_translation_protected(jsonb,jsonb) from public,anon,authenticated;
grant execute on function api_private.jev_description_translation_protected(jsonb,jsonb) to service_role;

create function api_private.jev_description_translation_source(s jsonb,e jsonb)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare locale text:=s->>'locale'; original text:=s#>>'{current_value,value}'; translated text:=s#>>'{proposed_value,value}';
begin
 if not coalesce(s->>'suggestion_type'='translation' and s->>'entity_type' in('cities','countries')
  and s->>'status'='pending' and s->>'reviewer_id' is null and s->>'applied_at' is null and s->>'rejected_at' is null
  and s->>'approved_at' is null and s#>>'{proposed_value,field}'='description'
  and jsonb_typeof(s#>'{current_value,value}')='string' and jsonb_typeof(s#>'{proposed_value,value}')='string'
  and length(btrim(original))>=40 and length(original)<=18000 and length(btrim(translated))>=10 and length(translated)<=18000
  and locale ~ '^[a-z]{2}(-[A-Za-z]{2,4})?$' and locale<>'en'
  and e->>'id'=s->>'entity_id' and e->>'description'=original and e->>'seo_indexable'='true'
  and coalesce(e->>'shell_status','real')='real' and e->>'duplicate_of_id' is null
  and coalesce(jsonb_typeof(e->'description_i18n'),'null') in('null','object')
  and coalesce(jsonb_typeof(e->'field_provenance'),'null') in('null','object')
  and coalesce(jsonb_typeof(e#>'{field_provenance,description_i18n}'),'null') in('null','object')
  and nullif(btrim(e->'description_i18n'->>locale),'') is null
  and coalesce(s->>'review_notes','') in('','high-risk destination: human review before publishing')
  and (s->>'expires_at' is null or (s->>'expires_at')::timestamptz>now()),false)
 then return null;end if;
 if not pg_input_is_valid(s->>'entity_id','uuid') or not pg_input_is_valid(s->>'id','uuid')
  or api_private.jev_description_translation_protected(s,e)
  or exists(select 1 from public.content_translations t where t.table_name=s->>'entity_type' and t.record_id=(s->>'entity_id')::uuid
   and t.field_name='description' and t.language=locale and (nullif(btrim(t.value),'') is not null or t.translated_by is not null or t.editorial_reviewed_by is not null))
 then return null;end if;
 return jsonb_build_object('version',1,'policy','description_fidelity:v1','suggestion_id',s->>'id','entity_type',s->>'entity_type',
  'entity_id',s->>'entity_id','locale',locale,'field','description','original',original,'translation',translated,'source_hash',md5(original));
end $fn$;
revoke all on function api_private.jev_description_translation_source(jsonb,jsonb) from public,anon,authenticated;
grant execute on function api_private.jev_description_translation_source(jsonb,jsonb) to service_role;

do $context$
declare d text; anchor text:='select coalesce(jsonb_object_agg(key,case when key in(''publisher_sources'',''category_source'')';
begin
 d:=pg_get_functiondef('api_private.jev_context(uuid,boolean)'::regprocedure);
 if position(anchor in d)=0 or position('-- Never overwrite protected review or infer a safety-critical field.' in d)=0
 then raise exception 'Translation context anchors changed';end if;
 d:=replace(d,anchor,$new$if q='ai-suggestions' and s->>'suggestion_type'='translation' then
 if not coalesce(s->>'entity_type' in('cities','countries') and s#>>'{proposed_value,field}'='description'
  and e->>'seo_indexable'='true' and coalesce(e->>'shell_status','real')='real' and e->>'duplicate_of_id' is null,false)
  or api_private.jev_description_translation_protected(s,e) then
 return jsonb_build_object('item',jsonb_build_object('queue_type',q),'record',null,'proposal',null,'related','{}'::jsonb,
  'candidates','[]'::jsonb,'urls','[]'::jsonb,'input_hash',md5(c.fingerprint||coalesce(s::text,'')||coalesce(e::text,'')),'blocker','protected_review');
 end if;
 rawrel:=rawrel||jsonb_build_object('translation_source',api_private.jev_description_translation_source(s,e));
 end if;
 select coalesce(jsonb_object_agg(key,case when key in('publisher_sources','category_source','translation_source')$new$);
 execute replace(d,'-- Never overwrite protected review or infer a safety-critical field.',$new$
 if q='ai-suggestions' and jsonb_typeof(rawrel->'translation_source')='object' then
 candidates:=candidates||jsonb_build_array(jsonb_build_object('id','approve_translation','action','approve',
  'payload',jsonb_build_object('translation_policy','description_fidelity:v1','source_hash',rawrel#>>'{translation_source,source_hash}',
   'locale',s->>'locale'),'explanation','Fill only this empty localized description when it faithfully preserves the existing public English text, names, uncertainty and meaning in the requested language. Do not add facts or translate safety, accessibility, legal, medical or private identity claims. Existing locale text, English facts and manual holds remain unchanged.'));
 end if;
 -- Never overwrite protected review or infer a safety-critical field.$new$);
end $context$;

do $apply$
declare d text; anchor text:=$old$if a<>'reject' then raise exception 'suggestion_requires_atomic_application';end if;
 update public.ai_suggestions set status='rejected',reviewer_id=null,rejected_at=now(),review_notes=note where id=i and status in ('pending','approved');$old$;
begin
 d:=pg_get_functiondef('api_private.jev_apply(public.admin_review_cases,jsonb,jsonb,text)'::regprocedure);
 if position(anchor in d)=0 or position('provenance_table text;' in d)=0 then raise exception 'Translation apply anchors changed';end if;
 d:=replace(d,'provenance_table text;','provenance_table text; translation_row jsonb; translation_source jsonb; translation_before jsonb; translation_after jsonb; translation_next jsonb;');
 execute replace(d,anchor,$new$if a='approve' then
 if q<>'ai-suggestions' or k#>>'{payload,translation_policy}' is distinct from 'description_fidelity:v1'
 then raise exception 'suggestion_requires_atomic_application';end if;
 select to_jsonb(s) into translation_row from public.ai_suggestions s where s.id=i for update;
 if translation_row->>'entity_type' not in('cities','countries') then raise exception 'translation_target_not_public';end if;
 translation_before:=api_private.jev_record(translation_row->>'entity_type',(translation_row->>'entity_id')::uuid,true);
 translation_source:=api_private.jev_description_translation_source(translation_row,translation_before);
 if translation_source is null or translation_source is distinct from ctx#>'{related,translation_source}'
  or translation_source->>'source_hash' is distinct from k#>>'{payload,source_hash}'
  or translation_source->>'locale' is distinct from k#>>'{payload,locale}' then raise exception 'translation_source_or_destination_changed';end if;
 r:=to_jsonb(public.merge_i18n_translation(translation_row->>'entity_type',(translation_row->>'entity_id')::uuid,
  'description',translation_row->>'locale',translation_row#>>'{proposed_value,value}'));
 if r#>>'{}' is distinct from 'applied' then raise exception 'translation_write_not_applied';end if;
 execute format('update public.%I set field_provenance=jsonb_set(case when jsonb_typeof(field_provenance)=''object'' then field_provenance else ''{}''::jsonb end,''{description_i18n}'',
  case when jsonb_typeof(field_provenance->''description_i18n'')=''object'' then field_provenance->''description_i18n'' else ''{}''::jsonb end||jsonb_build_object($1,$2),true) where id=$3',translation_row->>'entity_type')
 using translation_row->>'locale',jsonb_build_object('source','jev-description-translation:v1','source_hash',translation_source->>'source_hash',
  'suggestion_id',i,'human_reviewed',false,'at',now()),(translation_row->>'entity_id')::uuid;
 update public.ai_suggestions set status='applied',approved_at=now(),applied_at=now(),reviewer_id=null,review_notes=note where id=i
 returning to_jsonb(ai_suggestions) into translation_next;
 translation_after:=api_private.jev_record(translation_row->>'entity_type',(translation_row->>'entity_id')::uuid,false);
 if translation_before-array['description_i18n','field_provenance','updated_at'] is distinct from translation_after-array['description_i18n','field_provenance','updated_at']
 then raise exception 'translation_changed_english_facts';end if;
 insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
 values('ai_suggestion',i,'description_translation_fidelity:v1',jsonb_build_object('proposal',translation_row,'record',translation_before),
  jsonb_build_object('proposal',translation_next,'record',translation_after));
 r:=jsonb_build_object('ok',true,'translation_applied',true,'locale',translation_row->>'locale');
 else
 if a<>'reject' then raise exception 'suggestion_requires_atomic_application';end if;
 update public.ai_suggestions set status='rejected',reviewer_id=null,rejected_at=now(),review_notes=note where id=i and status in ('pending','approved');
 end if;$new$);
end $apply$;

do $finish$
declare d text; anchor text:='if k is null then raise exception ''No permitted candidate'';end if;';
begin
 d:=pg_get_functiondef('public.finish_jev_review_job(uuid,uuid,text,jsonb,jsonb,boolean)'::regprocedure);
 if position(anchor in d)=0 then raise exception 'Translation decision anchor changed';end if;
 execute replace(d,anchor,anchor||$new$
 if jsonb_typeof(ctx#>'{related,translation_source}')='object' then
 a:=p_result#>'{evaluation,answers,translation_fidelity}';
 if a->>'type' is distinct from 'choice' or a->>'choice' is distinct from (case when k->>'action'='approve' then 'faithful' else 'changed' end)
  or jsonb_typeof(a->'confidence') is distinct from 'number' or (a->>'confidence')::numeric not between threshold and 1
  or jsonb_typeof(a#>array['probabilities',a->>'choice']) is distinct from 'number'
  or (a#>>array['probabilities',a->>'choice'])::numeric not between threshold and 1
 then raise exception 'Translation fidelity is unverified';end if;
 end if;$new$);
end $finish$;
