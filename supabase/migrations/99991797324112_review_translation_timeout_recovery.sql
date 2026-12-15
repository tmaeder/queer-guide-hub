-- Resume already-approved machine translations after transient write failures.
-- Approval, current English text, public visibility and an empty locale are all required.
set local lock_timeout='5s';

create function api_private.translation_timeout_retry_eligible(s jsonb,e jsonb)
returns boolean language sql immutable set search_path='' as $fn$
 select coalesce(s->>'suggestion_type'='translation' and s->>'status'='approved'
  and s->>'reviewer_id' is null and s->>'approved_at' is not null
  and s->>'applied_at' is null and s->>'rejected_at' is null
  and s->>'source'='anthropic' and s->>'source_model' like 'claude-%'
  and s->>'source_run_id' is not null and s->'confidence'='0.9'::jsonb
  and s->>'review_notes'='auto-apply failed: translation write failed: canceling statement due to statement timeout'
  and ((s->>'entity_type'='events' and s#>>'{proposed_value,field}' in('title','description') and e->>'status'='active')
    or (s->>'entity_type'='venues' and s#>>'{proposed_value,field}'='description' and e->>'closed_at' is null))
  and e->>'id'=s->>'entity_id' and e->>'seo_indexable'='true'
  and e->>'review_status'='approved' and e->>'duplicate_of_id' is null
  and s->>'locale' ~ '^[a-z]{2}(-[A-Za-z]{2,4})?$' and s->>'locale'<>'en'
  and jsonb_typeof(s#>'{current_value,value}')='string'
  and jsonb_typeof(s#>'{proposed_value,value}')='string'
  and length(btrim(s#>>'{current_value,value}')) between 1 and 18000
  and length(btrim(s#>>'{proposed_value,value}')) between 1 and 18000
  and s#>>'{proposed_value,value}' !~ '&(#[0-9]+|#x[0-9A-Fa-f]+|[A-Za-z]+);|<[^>]+>'
  and e->>(s#>>'{proposed_value,field}')=s#>>'{current_value,value}'
  and coalesce(jsonb_typeof(e->(s#>>'{proposed_value,field}'||'_i18n')),'null') in('null','object')
  and nullif(btrim(e->(s#>>'{proposed_value,field}'||'_i18n')->>(s->>'locale')),'') is null
  and coalesce(jsonb_typeof(e->'field_provenance'),'null') in('null','object')
  and coalesce(jsonb_typeof(e->'field_provenance'->(s#>>'{proposed_value,field}'||'_i18n')),'null') in('null','object')
  and not exists(select 1 from (values
    (e->'field_provenance'->(s#>>'{proposed_value,field}'||'_i18n')),
    (e->'field_provenance'->(s#>>'{proposed_value,field}'||'_i18n')->(s->>'locale'))
   ) p(provenance) where coalesce(provenance,'{}') ?|
    array['manual_hold','manual_review_required','requires_confirm','force_review','governance_resolution']
    or provenance->>'human_reviewed'='true'
    or lower(coalesce(provenance->>'source','')) in('human','manual','user','admin')),false)
$fn$;
revoke all on function api_private.translation_timeout_retry_eligible(jsonb,jsonb) from public,anon,authenticated;
grant execute on function api_private.translation_timeout_retry_eligible(jsonb,jsonb) to service_role;

create function api_private.retry_approved_translation_timeouts(p_limit integer default 5,p_dry_run boolean default true)
returns jsonb language plpgsql security invoker set search_path='' as $fn$
declare s public.ai_suggestions;record_before jsonb;record_after jsonb;attempt integer;
 checked integer:=0;applied integer:=0;failures integer:=0;result text;error_code text;error_message text;
 changes jsonb:='[]';
begin
 perform public.assert_admin_or_internal();
 if auth.uid() is not null then raise exception 'Internal actor required';end if;
 if p_limit is null or p_limit not between 1 and 25 or p_dry_run is null then raise exception 'Invalid retry batch';end if;
 if exists(select 1 from public.admin_automations where slug='review_local_maintenance' and not enabled)
 then return jsonb_build_object('skipped','paused');end if;
 for s in
  select a.* from public.ai_suggestions a
  cross join lateral (
   select to_jsonb(e) rec from public.events e where a.entity_type='events' and e.id=a.entity_id
   union all select to_jsonb(v) from public.venues v where a.entity_type='venues' and v.id=a.entity_id
  ) target
  cross join lateral (select count(*) attempts,max(r.created_at) latest from public.admin_review_repairs r
   where r.entity_type='ai_suggestion' and r.entity_id=a.id and r.reason='translation_timeout_recovery') retries
  where a.status='approved' and a.suggestion_type='translation'
   and api_private.translation_timeout_retry_eligible(to_jsonb(a),target.rec)
   and (a.expires_at is null or a.expires_at>now()) and retries.attempts<3
   and (retries.latest is null or retries.latest<now()-interval '15 minutes')
   and not exists(select 1 from public.content_translations t where t.table_name=a.entity_type
    and t.record_id=a.entity_id and t.field_name=a.proposed_value->>'field' and t.language=a.locale
    and (nullif(btrim(t.value),'') is not null or t.translated_by is not null or t.editorial_reviewed_by is not null))
  order by a.created_at,a.id limit p_limit for update of a skip locked
 loop
  execute format('select to_jsonb(t) from public.%I t where id=$1 for update skip locked',s.entity_type)
   into record_before using s.entity_id;
  if not api_private.translation_timeout_retry_eligible(to_jsonb(s),record_before) then continue;end if;
  -- A separately stored editorial translation can appear while the target lock is awaited.
  if exists(select 1 from public.content_translations t where t.table_name=s.entity_type
   and t.record_id=s.entity_id and t.field_name=s.proposed_value->>'field' and t.language=s.locale
   and (nullif(btrim(t.value),'') is not null or t.translated_by is not null or t.editorial_reviewed_by is not null)) then continue;end if;
  checked:=checked+1;
  select count(*)+1 into attempt from public.admin_review_repairs
   where entity_type='ai_suggestion' and entity_id=s.id and reason='translation_timeout_recovery';
  if p_dry_run then changes:=changes||jsonb_build_array(jsonb_build_object('id',s.id,'attempt',attempt));continue;end if;
  begin
   result:=public.merge_i18n_translation(s.entity_type,s.entity_id,s.proposed_value->>'field',s.locale,s.proposed_value->>'value');
   if result not in('applied','unchanged') or result is null then raise exception 'Translation target unavailable';end if;
   execute format('select to_jsonb(t) from public.%I t where id=$1',s.entity_type) into record_after using s.entity_id;
   if record_after->(s.proposed_value->>'field'||'_i18n')->>s.locale is distinct from s.proposed_value->>'value'
    or record_after->>(s.proposed_value->>'field') is distinct from s.current_value->>'value'
    or (record_after->(s.proposed_value->>'field'||'_i18n'))-s.locale is distinct from
     (case when jsonb_typeof(record_before->(s.proposed_value->>'field'||'_i18n'))='object'
      then (record_before->(s.proposed_value->>'field'||'_i18n'))-s.locale else '{}'::jsonb end)
   then raise exception 'Translation write verification failed';end if;
   update public.ai_suggestions set status='applied',applied_at=now(),updated_at=now(),
    review_notes='Recovered approved translation after transient database timeout.' where id=s.id;
   insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
    values('ai_suggestion',s.id,'translation_timeout_recovery',to_jsonb(s),jsonb_build_object('status','applied','attempt',attempt,
     'locale',s.locale,'field',s.proposed_value->>'field','value',s.proposed_value->>'value'));
   applied:=applied+1;
   changes:=changes||jsonb_build_array(jsonb_build_object('id',s.id,'status','applied','attempt',attempt));
  exception when query_canceled or others then
   get stacked diagnostics error_code=returned_sqlstate,error_message=message_text;
   insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
    values('ai_suggestion',s.id,'translation_timeout_recovery',to_jsonb(s),jsonb_build_object('status','failed','attempt',attempt,
     'sqlstate',error_code,'error',left(error_message,300)));
   failures:=failures+1;
   changes:=changes||jsonb_build_array(jsonb_build_object('id',s.id,'status','failed','attempt',attempt,'sqlstate',error_code));
   -- Respect the enclosing maintenance timeout instead of continuing after its timer fires.
   if error_code='57014' then exit;end if;
  end;
 end loop;
 return jsonb_build_object('dry_run',p_dry_run,'checked',checked,'applied',applied,'failed',failures,'changes',changes);
end $fn$;
revoke all on function api_private.retry_approved_translation_timeouts(integer,boolean) from public,anon,authenticated;
grant execute on function api_private.retry_approved_translation_timeouts(integer,boolean) to service_role;

do $maintenance$
declare d text;anchor text:=$a$return jsonb_build_object('mechanical',mechanical,'research',research);$a$;
begin
 d:=pg_get_functiondef('api_private.run_review_local_maintenance()'::regprocedure);
 if position(anchor in d)=0 then raise exception 'Review maintenance contract changed';end if;
 execute replace(d,anchor,$a$return jsonb_build_object('mechanical',mechanical,'research',research,
  'translations',api_private.retry_approved_translation_timeouts(5,false));$a$);
end $maintenance$;
