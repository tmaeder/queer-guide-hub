-- Group human decisions before filtering/paging. Machine cases stay independent.
begin;
set local lock_timeout='5s';

create function api_private.review_proposal_group_spec(p_item jsonb)
returns jsonb language plpgsql immutable set search_path='' as $fn$
declare t text:=p_item->>'entity_table';q text:=p_item->>'queue_type';
 m jsonb:=coalesce(p_item->'meta','{}');kind text;locale text;cause text;
begin
 t:=case t when 'event' then 'events' when 'venue' then 'venues'
  when 'organization' then 'organizations' when 'city' then 'cities'
  when 'country' then 'countries' when 'personality' then 'personalities'
  when 'hotel' then 'hotels' else t end;
 if t is null or t not in('events','venues','organizations','cities','countries','personalities',
  'hotels','queer_villages','news_articles','marketplace_listings','unified_tags')
  or coalesce(p_item->>'entity_id','') !~ '^[0-9a-fA-F-]{36}$' then return null;end if;
 if q='tags' and m->>'tag_id' is not null and t<>'unified_tags' then kind:='tags';
 elsif q in('quality-city','quality-venue','quality-village','quality-personality','quality-marketplace','quality-tag','quality-other')
  and nullif(m->>'field','') is not null then kind:='fields';
 elsif q in('ai-suggestions','tag-enrichment') and m->>'suggestion_type'='translation'
  and m->>'locale' ~ '^[a-z]{2}(-[A-Za-z]{2,4})?$' then kind:='translations';locale:=m->>'locale';
 elsif q='tag-enrichment' and t='unified_tags' and m->>'suggestion_type'='description' then kind:='fields';
 elsif q='event-quality' and nullif(m->>'issue_code','') is not null then
  kind:='findings';cause:=q||':'||(m->>'issue_code');
 else return null;end if;
 return jsonb_build_object('kind',kind,'table',t,'entity_id',p_item->>'entity_id','locale',locale,'cause',cause,
  'key',concat_ws(':',kind,t,p_item->>'entity_id',locale,cause));
end $fn$;

create function api_private.review_proposal_group_title(p_spec jsonb,p_fallback text)
returns text language plpgsql stable set search_path='' as $fn$
declare title text;
begin
 if p_spec is null then return p_fallback;end if;
 -- Staff can read every supported target except inactive organizations, whose
 -- RLS policy reserves access to database administrators.
 execute format('select case when $2 and to_jsonb(t)->>''status'' is distinct from ''active'' then null
  else coalesce(to_jsonb(t)->>''title'',to_jsonb(t)->>''name'') end from public.%I t where id=$1',p_spec->>'table')
  into title using (p_spec->>'entity_id')::uuid,
   p_spec->>'table'='organizations' and not coalesce(api_private.is_admin(auth.uid()),false);
 return coalesce(title,p_fallback);
end $fn$;

create view api_private.admin_review_grouped_worklist as
with authorized as materialized (
 select c.*,case when c.family='record' then api_private.review_proposal_group_spec(c.item) end spec
 from public.admin_review_case_worklist c
 where c.source_keys <@ (select public.admin_review_authorized_source_keys())
), keyed as (
 select a.*,case when spec is null then 'case:'||id else spec->>'key' end grouping_key,
  api_private.admin_review_needs_human(source_keys,item,read_risk,work_stage,read_escalated) needs_human
 from authorized a
), groups as (
 select grouping_key,count(*) n,
  (array_agg(to_jsonb(k) order by needs_human desc,created_at,id))[1] representative,
  jsonb_agg(item order by created_at,id) grouped_members,
  min(created_at) first_at,max(updated_at) latest_at,min(read_confidence) confidence,
  bool_or(read_risk='safety') safety,bool_or(read_risk='integrity') integrity,
  bool_or(read_escalated) escalated,bool_or(needs_human) needs_human,
  bool_or(required_role='admin') admin_role,bool_or(required_role='moderator') moderator_role
 from keyed k group by grouping_key
), projected as (
 select case when representative->'spec' is null or representative->'spec'='null'::jsonb
   or (representative#>>'{spec,kind}'='findings' and n=1)
  then representative
  else representative||jsonb_build_object(
   'id',md5('review-group:'||grouping_key)::uuid,'case_key',grouping_key,'family','proposal_group',
   'members',grouped_members,'member_count',n,'created_at',first_at,'updated_at',latest_at,
   'required_role',case when admin_role then 'admin' when moderator_role then 'moderator' else 'editor' end,
   'read_risk',case when safety then 'safety' when integrity then 'integrity' else 'routine' end,
   'read_confidence',confidence,'read_escalated',escalated,
   'work_stage',case when needs_human then 'ready' else representative->>'work_stage' end,
   'source_keys',(select jsonb_agg(distinct m->>'queue_type') from jsonb_array_elements(grouped_members) m),
   'item',(representative->'item')||jsonb_build_object(
    'entity_table',representative#>>'{spec,table}',
    'risk',case when safety then 'safety' when integrity then 'integrity' else 'routine' end,
    'confidence_score',confidence,
    'source_label',case representative#>>'{spec,kind}' when 'tags' then 'Tag suggestions'
     when 'fields' then 'Field corrections' when 'translations' then 'Translations' else 'Repeated findings' end,
    'subtitle',n||case representative#>>'{spec,kind}' when 'tags' then ' suggested tags'
     when 'fields' then ' proposed corrections' when 'translations' then ' translations · '|| (representative#>>'{spec,locale}') else ' matching findings' end,
    'meta',coalesce(representative#>'{item,meta}','{}')||jsonb_build_object('review_group',representative->'spec'))
  ) end row_data
 from groups
)
select (jsonb_populate_record(null::public.admin_review_case_worklist,row_data)).* from projected;
revoke all on api_private.admin_review_grouped_worklist from public,anon,authenticated;

-- Clone read contracts; automation continues to call the original RPCs.
do $clone$
declare d text;
begin
 d:=regexp_replace(regexp_replace(pg_get_functiondef('api_private.get_admin_review_worklist(text[],text,text,text,integer,integer)'::regprocedure),
  '/\*.*?\*/','','gs'),'--[^\n]*','','g');
 if position('FROM public.admin_review_case_worklist' in d)=0 or position('FROM public.admin_review_cases c' in d)=0
 then raise exception 'Review worklist contract changed';end if;
 d:=replace(d,'api_private.get_admin_review_worklist(','api_private.get_admin_review_grouped_worklist(');
 d:=replace(d,'public.admin_review_case_worklist','api_private.admin_review_grouped_worklist');
 d:=replace(d,'FROM public.admin_review_cases c','FROM api_private.admin_review_grouped_worklist c');
 d:=replace(d,'FROM public.admin_review_cases source','FROM api_private.admin_review_grouped_worklist source');
 -- Resolve target names only for the page, or while explicitly searching.
 -- Summary and ordinary filtering do not fetch every underlying content row.
 d:=replace(d,'ELSE item->>''title'' END',
  'ELSE api_private.review_proposal_group_title(item#>''{meta,review_group}'',item->>''title'') END');
 d:=replace(d,'api_private.review_member_search_text(c.members)',
  '(api_private.review_member_search_text(c.members)||'' ''||lower(coalesce(api_private.review_proposal_group_title(c.item#>''{meta,review_group}'',c.item->>''title''),'''')))');
 d:=replace(d,'AND EXISTS (SELECT 1 FROM jsonb_array_elements(c.members) m WHERE',
  'AND (strpos(lower(coalesce(api_private.review_proposal_group_title(c.item#>''{meta,review_group}'',c.item->>''title''),'''')),lower(btrim(p_search)))>0 OR EXISTS (SELECT 1 FROM jsonb_array_elements(c.members) m WHERE');
 d:=replace(d,'lower(btrim(p_search)))>0)'||chr(10)||' ), authorized',
  'lower(btrim(p_search)))>0))'||chr(10)||' ), authorized');
 d:=replace(d,'WHERE source.id=a.id AND EXISTS (',
  'WHERE source.id=a.id AND (strpos(lower(coalesce(api_private.review_proposal_group_title(source.item#>''{meta,review_group}'',source.item->>''title''),'''')),lower(btrim(p_search)))>0 OR EXISTS (');
 d:=replace(d,'     )'||chr(10)||'    )'||chr(10)||'   END',
  '     ))'||chr(10)||'    )'||chr(10)||'   END');
 d:=replace(d,'ELSE ''review-case'' END','WHEN family=''proposal_group'' THEN ''review-group'' ELSE ''review-case'' END');
 execute d;
 d:=regexp_replace(regexp_replace(pg_get_functiondef('api_private.get_admin_review_work_summary()'::regprocedure),
  '/\*.*?\*/','','gs'),'--[^\n]*','','g');
 if position('public.admin_review_case_worklist' in d)=0 then raise exception 'Review summary contract changed';end if;
 d:=replace(d,'api_private.get_admin_review_work_summary()','api_private.get_admin_review_grouped_summary()');
 execute replace(d,'public.admin_review_case_worklist','api_private.admin_review_grouped_worklist');
end $clone$;

create function api_private.review_proposal_group_members(p_spec jsonb)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare r record;rows jsonb;members jsonb:='[]';
begin
 for r in select s.queue_key,s.view_name from public.admin_review_sources s
  where s.active and s.queue_key=any(public.admin_review_authorized_source_keys())
  and s.queue_key in('tags','quality-city','quality-venue','quality-village','quality-personality',
   'quality-marketplace','quality-tag','quality-other','ai-suggestions','tag-enrichment','event-quality','news-quality')
  order by s.queue_key
 loop
  execute format('select coalesce(jsonb_agg(public.admin_review_item($1,u.id)),''[]'') from public.%I u
   where u.entity_id=$2 and api_private.review_proposal_group_spec(to_jsonb(u))->>''key''=$3',r.view_name)
   into rows using r.queue_key,(p_spec->>'entity_id')::uuid,p_spec->>'key';
  members:=members||rows;
 end loop;
 -- Versions, tag identity/status and evidence belong to the displayed snapshot.
 select coalesce(jsonb_agg(m||jsonb_build_object('meta',coalesce(m->'meta','{}')||jsonb_build_object(
  'group_source',case when m->>'queue_type'='tags' then (select to_jsonb(s) from public.tag_suggestions s where s.id=(m->>'id')::uuid)
   when m->>'queue_type' in('ai-suggestions','tag-enrichment') then (select to_jsonb(s) from public.ai_suggestions s where s.id=(m->>'id')::uuid)
   when m->>'queue_type' like 'quality-%' then (select to_jsonb(s) from public.entity_review_queue s where s.id=(m->>'id')::uuid) end,
  'group_tag',case when m->>'queue_type'='tags' then (select jsonb_build_object('id',t.id,'name',t.name,'status',t.status,
   'merged_into',t.merged_into_id,'entity_kind',t.entity_kind) from public.unified_tags t where t.id=(m#>>'{meta,tag_id}')::uuid) end
  )) order by m->>'queue_type',m->>'id'),'[]') into members from jsonb_array_elements(members) m where m is not null and m<>'null'::jsonb;
 return members;
end $fn$;

create function api_private.get_admin_review_group_details(p_group_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare c public.admin_review_case_worklist;spec jsonb;members jsonb;target jsonb;fp text;item jsonb;
begin
 if auth.uid() is null or not public.has_any_role_jwt(array['admin','moderator','editor']::public.app_role[])
 then raise exception 'Staff access required' using errcode='42501';end if;
 select * into c from api_private.admin_review_grouped_worklist where id=p_group_id and family='proposal_group';
 if not found then return null;end if;
 spec:=c.item#>'{meta,review_group}';members:=api_private.review_proposal_group_members(spec);
 if jsonb_array_length(members)=0 then return null;end if;
 -- Only hash target here. Client preview retains target RLS.
 execute format('select to_jsonb(t) from public.%I t where id=$1',spec->>'table') into target using (spec->>'entity_id')::uuid;
 fp:=md5(jsonb_build_array(spec,members,target-'updated_at')::text);
 item:=c.item||jsonb_build_object('id',p_group_id,'queue_type','review-group','entity_table',spec->>'table',
  'title',api_private.review_proposal_group_title(spec,c.item->>'title'),'can_reopen',false,
  'meta',c.item->'meta'||jsonb_build_object('review_group',spec||jsonb_build_object('fingerprint',fp,'member_count',jsonb_array_length(members))));
 return jsonb_build_object('item',item,'spec',spec,'members',members,'fingerprint',fp);
end $fn$;

create function api_private.decide_admin_review_group(p_group_id uuid,p_fingerprint text,p_selected text[],p_action text,
 p_payload jsonb default '{}',p_reviewed_values jsonb default '{}')
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare details jsonb;spec jsonb;m jsonb;source_key text;ids text[];chosen boolean;result jsonb;
 s public.ai_suggestions;field text;value text;merge_result text;lock_table text;target_id uuid;chunk record;locked_count integer;
begin
 if auth.uid() is null or not coalesce(public.has_any_role_jwt(array['admin','moderator','editor']::public.app_role[]),false)
 then raise exception 'Staff access required' using errcode='42501';end if;
 if p_action is null or p_action not in('approve','reject') or p_selected is null or p_fingerprint is null
 then raise exception 'Invalid grouped decision';end if;
 perform pg_advisory_xact_lock(hashtextextended('review-group:'||p_group_id,0));
 details:=api_private.get_admin_review_group_details(p_group_id);spec:=details->'spec';
 if details is null then raise exception 'This group is no longer pending. Refresh the queue.' using errcode='40001';end if;
 target_id:=(spec->>'entity_id')::uuid;
 for m in select x from jsonb_array_elements(details->'members') x order by x->>'queue_type',x->>'id' loop
  source_key:=m->>'queue_type';
  perform pg_advisory_xact_lock(hashtextextended(source_key||':'||(m->>'id'),0));
  lock_table:=case when source_key='tags' then 'tag_suggestions'
   when source_key in('ai-suggestions','tag-enrichment') then 'ai_suggestions'
   when source_key like 'quality-%' then 'entity_review_queue'
   when source_key='event-quality' then 'event_quality_issues' end;
  if lock_table is null then raise exception 'Unsupported grouped source';end if;
  execute format('select id from public.%I where id=$1 for update',lock_table) using (m->>'id')::uuid;
 end loop;
 execute format('select id from public.%I where id=$1 for update',spec->>'table') using target_id;
 get diagnostics locked_count=row_count;
 if p_action='approve' and cardinality(p_selected)>0 and locked_count<>1
 then raise exception 'Content is no longer available; proposals were not applied' using errcode='40001';end if;
 details:=api_private.get_admin_review_group_details(p_group_id);
 if details is null or details->>'fingerprint' is distinct from p_fingerprint
 then raise exception 'Suggestions or content changed. Refresh and review the current group.' using errcode='40001';end if;
 select array_agg(x->>'queue_type'||':'||(x->>'id')) into ids from jsonb_array_elements(details->'members') x;
 if not p_selected <@ ids or cardinality(p_selected)<>(select count(distinct x) from unnest(p_selected) x)
 then raise exception 'Selection does not belong to this group';end if;
 if p_action='reject' and cardinality(p_selected)>0 then raise exception 'Reject cannot apply selected proposals';end if;
 if spec->>'kind' in('fields','translations') and exists(
  select 1 from jsonb_array_elements(details->'members') x
  where (x->>'queue_type'||':'||(x->>'id'))=any(p_selected)
  group by coalesce(x#>>'{meta,field}',x#>>'{meta,group_source,proposed_value,field}','description')
  having count(distinct case when x->>'queue_type' in('ai-suggestions','tag-enrichment')
   then x#>'{meta,group_source,proposed_value,value}' else x#>'{meta,proposed_value}' end)>1
 ) then raise exception 'Choose one proposed value per field';end if;
 if exists(select 1 from jsonb_object_keys(coalesce(p_reviewed_values,'{}')) k where not k=any(p_selected))
 then raise exception 'Edited value does not belong to the selection';end if;
 for m in select x from jsonb_array_elements(details->'members') x order by x->>'queue_type',x->>'id' loop
  source_key:=m->>'queue_type';chosen:=(source_key||':'||(m->>'id'))=any(p_selected) and p_action='approve';
  if source_key in('ai-suggestions','tag-enrichment') then
   if not coalesce(public.has_role_jwt('admin'::public.app_role),false) then raise exception 'Admin access required' using errcode='42501';end if;
   select * into s from public.ai_suggestions where id=(m->>'id')::uuid;
   if chosen and s.suggestion_type='description' and s.entity_type='unified_tags' then
    result:=public.admin_review_apply_tag_description(s.id,s.entity_id,s.proposed_value,s.current_value,s.review_notes,null);
    if not coalesce((result->>'ok')::boolean,false) then raise exception 'Description approval failed';end if;
   elsif chosen and s.suggestion_type='translation' then
    if (p_reviewed_values ? (source_key||':'||s.id) and jsonb_typeof(p_reviewed_values->(source_key||':'||s.id)) is distinct from 'string')
     or (not p_reviewed_values ? (source_key||':'||s.id) and jsonb_typeof(s.proposed_value->'value') is distinct from 'string')
    then raise exception 'Translation requires reviewed text';end if;
    field:=s.proposed_value->>'field';value:=coalesce(p_reviewed_values->>(source_key||':'||s.id),s.proposed_value->>'value');
    if value is null or length(btrim(value))=0 or length(value)>50000 then raise exception 'Translation value required';end if;
    merge_result:=public.merge_i18n_translation(s.entity_type,s.entity_id,field,s.locale,value);
    if merge_result is null or merge_result not in('applied','unchanged') then raise exception 'Translation target unavailable';end if;
    update public.ai_suggestions set proposed_value=jsonb_set(proposed_value,'{value}',to_jsonb(value)),status='applied',
     reviewer_id=auth.uid(),approved_at=now(),applied_at=now(),updated_at=now() where id=s.id;
    insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
     values('ai_suggestion',s.id,'review_group_translation:v1',to_jsonb(s),
      jsonb_build_object('value',value,'field',field,'locale',s.locale,'actor_id',auth.uid()));
    insert into public.admin_review_decisions(queue_key,item_id,actor_id,decision,notes)
     values(source_key,s.id,auth.uid(),'approve',null);
   elsif not chosen then
    update public.ai_suggestions set status='rejected',reviewer_id=auth.uid(),rejected_at=now(),updated_at=now() where id=s.id;
    insert into public.admin_review_decisions(queue_key,item_id,actor_id,decision,notes)
     values(source_key,s.id,auth.uid(),'reject',null);
   else raise exception 'Unsupported grouped proposal';end if;
  else
   -- Native repair may already close another identical finding in this batch.
   if spec->>'kind'<>'findings' or public.admin_review_item(source_key,(m->>'id')::uuid) is not null then
    result:=public.admin_review_action(source_key,(m->>'id')::uuid,case when chosen then 'approve' else 'reject' end,
     null,true,coalesce(p_payload,'{}'));
    if result->>'ok' is distinct from 'true' or result->>'error' is not null then
     raise exception '%',coalesce(result->>'error','Source refused grouped decision');end if;
   end if;
  end if;
 end loop;
 if exists(select 1 from jsonb_array_elements(details->'members') x
  where public.admin_review_item(x->>'queue_type',(x->>'id')::uuid) is not null)
 then raise exception 'A source decision is still pending; nothing was saved';end if;
 for source_key in select distinct x->>'queue_type' from jsonb_array_elements(details->'members') x loop
  for chunk in select array_agg(id) ids from (
   select (x->>'id')::uuid id,(row_number() over(order by x->>'id')-1)/100 batch
   from jsonb_array_elements(details->'members') x where x->>'queue_type'=source_key
  ) batches group by batch loop
   perform public.reconcile_admin_review_cases(source_key,chunk.ids);
  end loop;
 end loop;
 return jsonb_build_object('ok',true,'decided',jsonb_array_length(details->'members'));
end $fn$;

create function api_private.get_admin_review_group_for_item(p_queue_type text,p_item_id uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare item jsonb;spec jsonb;
begin
 if auth.uid() is null or not coalesce(public.has_any_role_jwt(array['admin','moderator','editor']::public.app_role[]),false)
 then raise exception 'Staff access required' using errcode='42501';end if;
 item:=public.admin_review_item(p_queue_type,p_item_id);
 if item is null then return null;end if;
 spec:=api_private.review_proposal_group_spec(item);
 if spec is null then return null;end if;
 return api_private.get_admin_review_group_details(md5('review-group:'||(spec->>'key'))::uuid);
end $fn$;

create function public.get_admin_review_grouped_worklist(p_queue_types text[] default null,p_search text default null,
 p_scope text default 'ready',p_sort text default 'priority',p_page integer default 1,p_per_page integer default 50)
returns jsonb language sql stable set search_path='' as $fn$
 select api_private.get_admin_review_grouped_worklist($1,$2,$3,$4,$5,$6)
$fn$;
create function public.get_admin_review_grouped_summary()
returns jsonb language sql stable set search_path='' as $fn$select api_private.get_admin_review_grouped_summary()$fn$;
create function public.get_admin_review_group_details(p_group_id uuid)
returns jsonb language sql stable set search_path='' as $fn$select api_private.get_admin_review_group_details($1)$fn$;
create function public.get_admin_review_group_for_item(p_queue_type text,p_item_id uuid)
returns jsonb language sql stable set search_path='' as $fn$select api_private.get_admin_review_group_for_item($1,$2)$fn$;
create function public.decide_admin_review_group(p_group_id uuid,p_fingerprint text,p_selected text[],p_action text,
 p_payload jsonb default '{}',p_reviewed_values jsonb default '{}')
returns jsonb language sql set search_path='' as $fn$select api_private.decide_admin_review_group($1,$2,$3,$4,$5,$6)$fn$;

revoke all on function api_private.review_proposal_group_spec(jsonb),api_private.review_proposal_group_title(jsonb,text),api_private.review_proposal_group_members(jsonb),
 api_private.get_admin_review_group_for_item(text,uuid),public.get_admin_review_group_for_item(text,uuid),
 api_private.get_admin_review_group_details(uuid),api_private.decide_admin_review_group(uuid,text,text[],text,jsonb,jsonb),
 api_private.get_admin_review_grouped_worklist(text[],text,text,text,integer,integer),api_private.get_admin_review_grouped_summary(),
 public.get_admin_review_group_details(uuid),public.decide_admin_review_group(uuid,text,text[],text,jsonb,jsonb),
 public.get_admin_review_grouped_worklist(text[],text,text,text,integer,integer),public.get_admin_review_grouped_summary()
 from public,anon,authenticated;
grant execute on function api_private.get_admin_review_group_details(uuid),api_private.decide_admin_review_group(uuid,text,text[],text,jsonb,jsonb),
 api_private.get_admin_review_group_for_item(text,uuid),public.get_admin_review_group_for_item(text,uuid),
 api_private.get_admin_review_grouped_worklist(text[],text,text,text,integer,integer),api_private.get_admin_review_grouped_summary(),
 public.get_admin_review_group_details(uuid),public.decide_admin_review_group(uuid,text,text[],text,jsonb,jsonb),
 public.get_admin_review_grouped_worklist(text[],text,text,text,integer,integer),public.get_admin_review_grouped_summary()
 to authenticated,service_role;
commit;

