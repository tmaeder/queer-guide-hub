-- Owner policy: machine translations above 70% apply without a human queue.
-- Compare the captured English under a row lock; never replace an existing locale.
set local lock_timeout='5s';

create function public.auto_apply_ai_translation(p_id uuid)
returns jsonb language plpgsql security invoker set search_path='' as $fn$
declare s public.ai_suggestions; e jsonb; after_record jsonb; next_s jsonb;
 field text; col text; existing text; target_exists boolean; disposition text; explanation text; result text;
begin
 perform public.assert_admin_or_internal();
 if auth.uid() is not null then raise exception 'Internal actor required';end if;
 if exists(select 1 from public.admin_automations where slug='review_local_maintenance' and not enabled)
 then return jsonb_build_object('status','skipped','reason','paused');end if;
 select * into s from public.ai_suggestions where id=p_id for update skip locked;
 if not found then return jsonb_build_object('status','skipped','reason','unavailable');end if;
 if s.suggestion_type<>'translation' or s.status not in('pending','approved') or s.applied_at is not null
 then return jsonb_build_object('status',s.status);end if;
 if s.confidence is null or s.confidence<=0.70 or s.source not in('anthropic','openai','workers-ai')
  or (s.status='pending' and s.reviewer_id is not null)
  or (s.status='pending' and coalesce(s.review_notes,'') not in('','high-risk destination: human review before publishing')
   and coalesce(s.review_notes,'') not like 'auto-apply failed:%')
  or coalesce(s.review_notes,'') ~* '(manual hold|manual review required|do not (apply|publish)|force_review)'
 then return jsonb_build_object('status','skipped','reason','protected_or_below_threshold');end if;
 field:=s.proposed_value->>'field';col:=field||'_i18n';
 if not coalesce((s.entity_type,field) in(
  ('unified_tags','name'),('unified_tags','description'),('venues','name'),('venues','description'),
  ('personalities','name'),('personalities','description'),('queer_villages','name'),('queer_villages','description'),
  ('hotels','name'),('hotels','description'),('cities','name'),('cities','description'),
  ('countries','name'),('countries','description'),('events','title'),('events','description'),
  ('news_articles','title'),('marketplace_listings','title'),('marketplace_listings','description'))
  and s.locale ~ '^[a-z]{2}(-[A-Z]{2})?$' and s.locale<>'en'
  and jsonb_typeof(s.current_value->'value')='string'
  and jsonb_typeof(s.proposed_value->'value')='string'
  and length(btrim(s.current_value->>'value')) between 1 and 18000
  and length(btrim(s.proposed_value->>'value')) between 1 and 18000,false)
 then return jsonb_build_object('status','skipped','reason','invalid_translation');end if;
 execute format('select to_jsonb(t) from public.%I t where id=$1 for update skip locked',s.entity_type)
  into e using s.entity_id;
 -- A skipped lock is not a missing record and must not retire its proposal.
 if e is null then
  execute format('select exists(select 1 from public.%I where id=$1)',s.entity_type) into target_exists using s.entity_id;
  if target_exists then return jsonb_build_object('status','skipped','reason','target_locked');end if;
 end if;
 if e is null or e->>'duplicate_of_id' is not null or e->>'merged_into_id' is not null then
  disposition:='superseded';explanation:='Target removed or merged; regenerate against current record.';
 elsif s.entity_type='personalities' and e->>'visibility' is distinct from 'public' then
  return jsonb_build_object('status','skipped','reason','private_identity');
 elsif s.expires_at<=now() or e->>field is distinct from s.current_value->>'value' then
  disposition:='superseded';explanation:='English source changed or proposal expired; regenerate translation.';
 else
  existing:=e->col->>s.locale;
  if nullif(btrim(existing),'') is not null then
   disposition:=case when existing=s.proposed_value->>'value' then 'applied' else 'superseded' end;
   explanation:='Existing locale preserved.';
  elsif exists(select 1 from public.content_translations t where t.table_name=s.entity_type and t.record_id=s.entity_id
   and t.field_name=field and t.language=s.locale and (nullif(btrim(t.value),'') is not null
    or t.translated_by is not null or t.editorial_reviewed_by is not null)) then
   disposition:='superseded';explanation:='Separate editorial translation preserved.';
  elsif exists(select 1 from (values(e->'field_provenance'->col),(e->'field_provenance'->col->s.locale)) p(v)
   where coalesce(v,'{}') ?| array['manual_hold','manual_review_required','requires_confirm','force_review','governance_resolution']
    or v->>'human_reviewed'='true' or lower(coalesce(v->>'source','')) in('human','manual','user','admin'))
   or coalesce(jsonb_typeof(e->col),'null') not in('null','object')
   or coalesce(jsonb_typeof(e->'field_provenance'),'null') not in('null','object')
   or coalesce(jsonb_typeof(e->'field_provenance'->col),'null') not in('null','object')
   or coalesce(jsonb_typeof(e->'field_provenance'->col->s.locale),'null') not in('null','object') then
   return jsonb_build_object('status','skipped','reason','editorial_hold');
  elsif s.entity_type='unified_tags' and field='name' and s.status='pending' then
   return jsonb_build_object('status','skipped','reason','terminology_review');
  else
   result:=public.merge_i18n_translation(s.entity_type,s.entity_id,field,s.locale,s.proposed_value->>'value');
   if result not in('applied','unchanged') or result is null then raise exception 'Translation write unavailable';end if;
   execute format('select to_jsonb(t) from public.%I t where id=$1',s.entity_type) into after_record using s.entity_id;
   if after_record->col->>s.locale is distinct from s.proposed_value->>'value'
    or after_record-array[col,'updated_at'] is distinct from e-array[col,'updated_at']
    or (after_record->col)-s.locale is distinct from
     ((case when jsonb_typeof(e->col)='object' then e->col else '{}'::jsonb end)-s.locale)
   then raise exception 'Translation changed source facts or other locales';end if;
   disposition:='applied';explanation:='Automatically applied translation above 70%; no human review asserted.';
  end if;
 end if;
 update public.ai_suggestions set status=disposition,approved_at=case when disposition='applied' then coalesce(approved_at,now()) else approved_at end,
  applied_at=case when disposition='applied' then now() else null end,updated_at=now(),
  review_notes=concat_ws(E'\n',nullif(review_notes,''),explanation) where id=s.id returning to_jsonb(ai_suggestions) into next_s;
 insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
 values('ai_suggestion',s.id,'translation_autoapply:v1',jsonb_build_object('proposal',to_jsonb(s),'record',e),
  jsonb_build_object('proposal',next_s,'record',coalesce(after_record,e),'disposition',disposition));
 -- Retire only a singleton case for the exact proposal just made terminal.
 with retired as (
  update public.admin_review_cases c set active=false,updated_at=now()
  where c.active and c.family='record' and c.item->>'id'=s.id::text
   and c.item->>'queue_type' in('ai-suggestions','tag-enrichment')
   and jsonb_array_length(c.members)=1 and c.members->0->>'id'=s.id::text
   and c.members->0->>'queue_type'=c.item->>'queue_type'
  returning c.id
 ) insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
 select 'review_case',id,'translation_autoapply_case:v1','{"active":true}',jsonb_build_object('active',false,'suggestion_id',s.id) from retired;
 return jsonb_build_object('status',disposition,'reason',explanation);
end $fn$;
revoke all on function public.auto_apply_ai_translation(uuid) from public,anon,authenticated;
grant execute on function public.auto_apply_ai_translation(uuid) to service_role;

create function api_private.process_automatic_translations(p_limit integer default 20,p_dry_run boolean default true)
returns jsonb language plpgsql security invoker set search_path='' as $fn$
declare s public.ai_suggestions;r jsonb;results jsonb:='[]';error_code text;error_message text;
begin
 perform public.assert_admin_or_internal();
 if auth.uid() is not null then raise exception 'Internal actor required';end if;
 if p_limit is null or p_limit not between 1 and 50 or p_dry_run is null then raise exception 'Invalid translation batch';end if;
 if exists(select 1 from public.admin_automations where slug='review_local_maintenance' and not enabled)
 then return jsonb_build_object('skipped','paused');end if;
 if not pg_try_advisory_xact_lock(hashtext('review_automatic_translations')) then return jsonb_build_object('skipped','already_running');end if;
 for s in select a.* from public.ai_suggestions a
  left join lateral(select max(created_at) latest from public.admin_review_repairs
   where entity_type='ai_suggestion' and entity_id=a.id and reason='translation_autoapply_attempt:v1') retry on true
  where a.suggestion_type='translation' and a.status in('pending','approved') and a.confidence>0.70
   and a.source in('anthropic','openai','workers-ai') and a.applied_at is null
   and not exists(select 1 from public.personalities p where a.entity_type='personalities' and p.id=a.entity_id
    and p.visibility is distinct from 'public')
   and (retry.latest is null or retry.latest<now()-interval '15 minutes')
  order by a.created_at,a.id limit p_limit for update of a skip locked
 loop
  if p_dry_run then results:=results||jsonb_build_array(jsonb_build_object('id',s.id,'status','candidate'));continue;end if;
  begin
   r:=public.auto_apply_ai_translation(s.id);
   if r->>'status'='skipped' then
    insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
    values('ai_suggestion',s.id,'translation_autoapply_attempt:v1','{}',r);
   end if;
  exception when query_canceled or others then
   get stacked diagnostics error_code=returned_sqlstate,error_message=message_text;
   r:=jsonb_build_object('status','failed','sqlstate',error_code,'error',left(error_message,300));
   insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
   values('ai_suggestion',s.id,'translation_autoapply_attempt:v1','{}',r);
  end;
  results:=results||jsonb_build_array(jsonb_build_object('id',s.id)||r);
  if error_code='57014' then exit;end if;
 end loop;
 return jsonb_build_object('dry_run',p_dry_run,'results',results);
end $fn$;
revoke all on function api_private.process_automatic_translations(integer,boolean) from public,anon,authenticated;
grant execute on function api_private.process_automatic_translations(integer,boolean) to service_role;

do $maintenance$
declare d text;anchor text:='api_private.retry_approved_translation_timeouts(5,false)';
begin
 d:=regexp_replace(pg_get_functiondef('api_private.run_review_local_maintenance()'::regprocedure),'--[^'||chr(10)||']*','','g');
 if position(anchor in d)=0 then raise exception 'Translation maintenance contract changed';end if;
 execute replace(d,anchor,'api_private.process_automatic_translations(20,false)');
end $maintenance$;
