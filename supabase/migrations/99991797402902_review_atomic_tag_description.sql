-- Browser approvals carry the real authenticated reviewer into native triggers.
-- Content, source decision and case reconciliation share one transaction.
-- Reset custom settings can leave empty strings, which still mean no actor.
do $actor$
declare original text;clean text;
 anchor text:=$old$COALESCE(current_setting('app.actor', true), 'system:trigger')$old$;
begin
 select pg_get_functiondef('public.log_unified_tag_change()'::regprocedure),
  regexp_replace(regexp_replace(pg_get_functiondef('public.log_unified_tag_change()'::regprocedure),
   '/\*.*?\*/','','gs'),'--[^\n]*','','g') into original,clean;
 if (length(clean)-length(replace(clean,anchor,'')))/length(anchor)<>1
 then raise exception 'Dictionary actor guard contract changed';end if;
 execute replace(original,anchor,$new$COALESCE(NULLIF(btrim(current_setting('app.actor', true)), ''), 'system:trigger')$new$);
end $actor$;

create function api_private.admin_review_apply_tag_description(
 p_id uuid,p_expected_entity_id uuid,p_expected_proposal jsonb,p_expected_current jsonb,p_expected_notes text,p_notes text default null)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare s public.ai_suggestions;t public.unified_tags;field_name text;new_value text;
 before_source jsonb;after_source jsonb;before_record jsonb;after_record jsonb;
 previous_actor text:=current_setting('app.actor',true);reviewer uuid:=auth.uid();
begin
 if reviewer is null or not coalesce(public.has_role_jwt('admin'::public.app_role),false)
 then raise exception 'Administrator account required' using errcode='42501';end if;
 if not exists(select 1 from public.admin_review_sources where queue_key='tag-enrichment' and active)
 then raise exception 'Tag enrichment review is disabled' using errcode='42501';end if;
 select * into s from public.ai_suggestions where id=p_id for update;
 if not found then raise exception 'Suggestion not found' using errcode='40001';end if;
 if s.suggestion_type is distinct from 'description' or s.entity_type is distinct from 'unified_tags'
  or s.entity_id is distinct from p_expected_entity_id or s.locale is not null or s.proposed_value is distinct from p_expected_proposal
  or s.current_value is distinct from p_expected_current
 then raise exception 'Suggestion changed; refresh before approving' using errcode='40001';end if;
 if s.status='applied' and s.applied_at is not null then return jsonb_build_object('ok',true,'status','applied','already_applied',true);end if;
 if s.status not in('pending','approved') or s.applied_at is not null
  or s.review_notes is distinct from p_expected_notes or (s.status='pending' and s.expires_at<=now())
 then raise exception 'Suggestion is no longer available; refresh before approving' using errcode='40001';end if;
 field_name:=coalesce(s.proposed_value->>'field','description');new_value:=s.proposed_value->>'value';
 if field_name not in('description','short_description','long_description')
  or jsonb_typeof(s.proposed_value->'value') is distinct from 'string' or btrim(new_value)=''
  or jsonb_typeof(s.current_value) is distinct from 'object' or not(s.current_value ? 'value')
  or jsonb_typeof(s.current_value->'value') not in('string','null')
 then raise exception 'Description proposal needs valid text and a captured original value';end if;
 select * into t from public.unified_tags where id=s.entity_id for update;
 if not found or t.status is distinct from 'active' or t.merged_into_id is not null
 then raise exception 'Tag is no longer active; refresh before approving' using errcode='40001';end if;
 before_source:=to_jsonb(s);before_record:=to_jsonb(t);
 if (before_record->field_name) is distinct from s.current_value->'value'
  and before_record->>field_name is distinct from new_value
 then raise exception 'Description changed since proposal was created; refresh and review current text' using errcode='40001';end if;
 perform set_config('app.actor','user:'||reviewer::text,true);
 if before_record->>field_name is distinct from new_value then
  execute format('update public.unified_tags set %I=$1,human_reviewed=true,updated_at=now() where id=$2',field_name)
   using new_value,s.entity_id;
 end if;
 select to_jsonb(v) into after_record from public.unified_tags v where id=s.entity_id;
 if after_record->>field_name is distinct from new_value
 then raise exception 'Description was not saved';end if;
 update public.ai_suggestions set status='applied',reviewer_id=reviewer,approved_at=coalesce(approved_at,now()),
  applied_at=now(),review_notes=coalesce(p_notes,review_notes) where id=s.id;
 select to_jsonb(v) into after_source from public.ai_suggestions v where id=s.id;
 if after_source->>'status' is distinct from 'applied' or after_source->>'reviewer_id' is distinct from reviewer::text
  or after_source-array['status','reviewer_id','approved_at','applied_at','review_notes','updated_at']
   is distinct from before_source-array['status','reviewer_id','approved_at','applied_at','review_notes','updated_at']
 then raise exception 'Description decision was not saved';end if;
 insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
 values('ai_suggestion',s.id,'review_tag_description:v1',
  jsonb_build_object('source',before_source,'record',before_record),
  jsonb_build_object('source',after_source,'record',after_record,'actor_id',reviewer,'human_reviewed',true));
 perform public.reconcile_admin_review_cases('tag-enrichment',array[s.id]);
 perform set_config('app.actor',coalesce(previous_actor,''),true);
 return jsonb_build_object('ok',true,'status','applied');
end $fn$;
revoke all on function api_private.admin_review_apply_tag_description(uuid,uuid,jsonb,jsonb,text,text) from public,anon,service_role;
grant execute on function api_private.admin_review_apply_tag_description(uuid,uuid,jsonb,jsonb,text,text) to authenticated;
create function public.admin_review_apply_tag_description(
 p_id uuid,p_expected_entity_id uuid,p_expected_proposal jsonb,p_expected_current jsonb,p_expected_notes text,p_notes text default null)
returns jsonb language sql set search_path='' as $fn$
 select api_private.admin_review_apply_tag_description($1,$2,$3,$4,$5,$6)
$fn$;
revoke all on function public.admin_review_apply_tag_description(uuid,uuid,jsonb,jsonb,text,text) from public,anon,service_role;
grant execute on function public.admin_review_apply_tag_description(uuid,uuid,jsonb,jsonb,text,text) to authenticated;
