-- Tag visibility for signed-in people is not permission for machine review.
-- Keep current protected venue suggestions visible to an authorized individual
-- human administrator only; never project their record or source to a model.
-- No changes to existing suggestions or assignments are made by this migration.
create or replace function api_private.protected_venue_tag_entity(p_type text,p_entity_id uuid)
returns boolean language sql stable security definer set search_path='' as $fn$
 select case when lower(btrim(coalesce(p_type,''))) not in('venue','venues') then false
 else not exists(select 1 from public.venues v where v.id=p_entity_id
  and v.duplicate_of_id is null and v.review_status='approved' and v.seo_indexable is true
  and v.closed_at is null and v.closed_on is null and v.closure_status in ('open','unknown')
  and v.safety_gated is false and v.gated_location_private is false
  and v.category is not null and v.category is distinct from 'cruising'
  and public.venue_is_safety_gated(v.country_id,v.city_id,v.category,v.sensitivity_flags) is false
  and public.is_private_host_listing(v.booking_url,v.website) is false) end;
$fn$;
revoke all on function api_private.protected_venue_tag_entity(text,uuid) from public,anon,authenticated;
grant execute on function api_private.protected_venue_tag_entity(text,uuid) to service_role;

create or replace function api_private.protected_venue_tag_suggestion(p_id uuid,p_lock boolean default false)
returns boolean language plpgsql security definer set search_path='' as $fn$
declare t text;e uuid;
begin
 if p_lock then select entity_type,entity_id into t,e from public.tag_suggestions where id=p_id for update;
 else select entity_type,entity_id into t,e from public.tag_suggestions where id=p_id;end if;
 if not found or lower(btrim(coalesce(t,''))) not in('venue','venues') then return false;end if;
 if p_lock then perform 1 from public.venues where id=e for update;end if;
 return api_private.protected_venue_tag_entity(t,e);
end;
$fn$;
revoke all on function api_private.protected_venue_tag_suggestion(uuid,boolean) from public,anon,authenticated;

-- Preserve the existing tag-pair semantics and column shape. Add a marker to
-- meta as well as risk_flags: meta is part of the durable worklist fingerprint.
create or replace view public.triage_src_tags as
select id,queue_type,content_type,title,subtitle,status,confidence_score,created_at,source,entity_id,entity_table,has_diff,reporter_id,meta,flag_type,risk_flags
from (select ts.id,'tags'::text queue_type,coalesce(ts.entity_type,'unknown') content_type,
 case when ts.entity_type='tag' and flagged.name is not null and match.name is not null then flagged.name||' ⇄ '||match.name
 else coalesce(ts.suggested_tag_name,ts.suggested_name,'Tag suggestion') end title,
 case when ts.entity_type='tag' then coalesce(ts.suggested_tag_name,ts.source) else ts.source end subtitle,
 ts.status,ts.confidence confidence_score,ts.created_at,ts.source,ts.entity_id,ts.entity_type entity_table,
 false has_diff,null::uuid reporter_id,
 jsonb_build_object('tag_id',ts.tag_id,'reason',ts.reason,'ai_model',ts.ai_model,'flagged_tag',flagged.name,
 'flagged_usage',flagged.usage_count,'match_tag',match.name,'match_usage',match.usage_count)
 || case when p.protected then jsonb_build_object('protected_venue_tag',true) else '{}'::jsonb end meta,
 null::text flag_type,
 case when ts.entity_type='tag' then jsonb_build_object('approve_unsupported',true)
 when p.protected then jsonb_build_object('risk','safety','protected_venue_tag',true,'requires_confirm',true,'confirm_rejection',true,'manual_review_required',true)
 else '{}'::jsonb end risk_flags
 from public.tag_suggestions ts
 left join public.unified_tags flagged on flagged.id=ts.entity_id and ts.entity_type='tag'
 left join public.unified_tags match on match.id=ts.tag_id and ts.entity_type='tag'
 cross join lateral (select api_private.protected_venue_tag_entity(ts.entity_type,ts.entity_id) as protected) p
 where ts.status='pending') proposed
 where entity_id is not null and meta->>'tag_id' is not null;

-- Existing case readers already call this authorization function. Use current
-- entity risk on every read/decision even while its cached case role is stale.
-- Retain invoker semantics/ACL: existing staff RPC callers are SECURITY DEFINER;
-- this function itself is not granted to authenticated or anonymous roles.
create or replace function public.review_case_sources_authorized(p_members jsonb)
returns boolean language sql stable set search_path to 'public','pg_temp' as $fn$
 select not exists(select 1 from jsonb_array_elements(p_members) m where not exists(
  select 1 from public.admin_review_sources r where r.queue_key=m->>'queue_type' and r.active and public.review_case_can_read(r.min_role::text))
  or (m->>'queue_type'='tags' and not coalesce(public.has_role_jwt('admin'::public.app_role),false)
    and (m#>>'{meta,protected_venue_tag}'='true' or api_private.protected_venue_tag_entity(m->>'entity_table',nullif(m->>'entity_id','')::uuid))));
$fn$;

-- Normal case refresh carries an admin-only required role for this item, not
-- a global role upgrade for the tag source. Do not force a historical refresh.
do $patch$
declare d text;d_code text;a text;b text;masked text;anchor_pos integer; fn regprocedure;
begin
 select pg_get_functiondef('public.refresh_admin_review_worklist()'::regprocedure),regexp_replace(pg_get_functiondef('public.refresh_admin_review_worklist()'::regprocedure),'--[^'||chr(10)||']*','','g') into d,d_code;
 a:=$a$%L::text min_role from public.%I u$a$;
 b:=$b$case when u.risk_flags->>''protected_venue_tag''=''true'' then ''admin'' else %L::text end min_role from public.%I u$b$;
 if position(regexp_replace(b,'--[^'||chr(10)||']*','','g') in d_code)=0 then
   if (length(d_code)-length(replace(d_code,a,'')))/length(a)<>1 then raise exception 'Review worklist protected role anchor changed';end if;
   select string_agg(case when strpos(line,'--')=0 then line else left(line,strpos(line,'--')-1)||repeat(' ',length(line)-strpos(line,'--')+1) end,chr(10) order by n)
     into masked from unnest(string_to_array(d,chr(10))) with ordinality x(line,n);
    anchor_pos:=strpos(masked,a);
    if anchor_pos=0 or substr(d,anchor_pos,length(a)) is distinct from a then raise exception 'Executable protected tag anchor cannot be mapped to original definition';end if;
    execute overlay(d placing b from anchor_pos for length(a));
 end if;
 select pg_get_functiondef('api_private.review_proposal_group_spec(jsonb)'::regprocedure),regexp_replace(pg_get_functiondef('api_private.review_proposal_group_spec(jsonb)'::regprocedure),'--[^'||chr(10)||']*','','g') into d,d_code;
 a:=$a$ if q='tags' and m->>'tag_id' is not null and t<>'unified_tags' then kind:='tags';$a$;
 b:=$b$ if q='tags' and m->>'protected_venue_tag'='true' then return null;end if;
 if q='tags' and m->>'tag_id' is not null and t<>'unified_tags' then kind:='tags';$b$;
 if position(regexp_replace(b,'--[^'||chr(10)||']*','','g') in d_code)=0 then
   if (length(d_code)-length(replace(d_code,a,'')))/length(a)<>1 then raise exception 'Review group protected tag anchor changed';end if;
   select string_agg(case when strpos(line,'--')=0 then line else left(line,strpos(line,'--')-1)||repeat(' ',length(line)-strpos(line,'--')+1) end,chr(10) order by n)
     into masked from unnest(string_to_array(d,chr(10))) with ordinality x(line,n);
    anchor_pos:=strpos(masked,a);
    if anchor_pos=0 or substr(d,anchor_pos,length(a)) is distinct from a then raise exception 'Executable protected tag anchor cannot be mapped to original definition';end if;
    execute overlay(d placing b from anchor_pos for length(a));
 end if;
 select pg_get_functiondef('api_private.admin_review_human_reason(text[],jsonb,text,text,boolean)'::regprocedure),regexp_replace(pg_get_functiondef('api_private.admin_review_human_reason(text[],jsonb,text,text,boolean)'::regprocedure),'--[^'||chr(10)||']*','','g') into d,d_code;
 a:=$a$ select case$a$;
 b:=a||$b$
  when p_item#>>'{meta,protected_venue_tag}'='true' then 'safety'$b$;
 if position(regexp_replace(b,'--[^'||chr(10)||']*','','g') in d_code)=0 then
   if (length(d_code)-length(replace(d_code,a,'')))/length(a)<>1 then raise exception 'Review human-only protected tag anchor changed';end if;
   select string_agg(case when strpos(line,'--')=0 then line else left(line,strpos(line,'--')-1)||repeat(' ',length(line)-strpos(line,'--')+1) end,chr(10) order by n)
     into masked from unnest(string_to_array(d,chr(10))) with ordinality x(line,n);
    anchor_pos:=strpos(masked,a);
    if anchor_pos=0 or substr(d,anchor_pos,length(a)) is distinct from a then raise exception 'Executable protected tag anchor cannot be mapped to original definition';end if;
    execute overlay(d placing b from anchor_pos for length(a));
 end if;
 -- Distinct early anchor: the outer context must not read the source or venue
 -- before deciding. Compatible with the Lila-specific staging guard.
 select pg_get_functiondef('api_private.jev_context(uuid,boolean)'::regprocedure),regexp_replace(pg_get_functiondef('api_private.jev_context(uuid,boolean)'::regprocedure),'--[^'||chr(10)||']*','','g') into d,d_code;
 a:=$a$ q:=c.item->>'queue_type';$a$;
 b:=a||$b$
 if q='tags' and (api_private.protected_venue_tag_suggestion((c.item->>'id')::uuid,p_lock)
  or api_private.protected_venue_tag_entity(c.item->>'entity_table',nullif(c.item->>'entity_id','')::uuid)) then
  return jsonb_build_object('item',jsonb_build_object('queue_type',q),'record',null,'proposal',null,
   'related','{}'::jsonb,'research',null,'candidates','[]'::jsonb,'urls','[]'::jsonb,
   'input_hash',md5(c.fingerprint),'blocker','protected_review');
 end if;$b$;
 if position(regexp_replace(b,'--[^'||chr(10)||']*','','g') in d_code)=0 then
   if (length(d_code)-length(replace(d_code,a,'')))/length(a)<>1 then raise exception 'JEV early protected tag anchor changed';end if;
   select string_agg(case when strpos(line,'--')=0 then line else left(line,strpos(line,'--')-1)||repeat(' ',length(line)-strpos(line,'--')+1) end,chr(10) order by n)
     into masked from unnest(string_to_array(d,chr(10))) with ordinality x(line,n);
    anchor_pos:=strpos(masked,a);
    if anchor_pos=0 or substr(d,anchor_pos,length(a)) is distinct from a then raise exception 'Executable protected tag anchor cannot be mapped to original definition';end if;
    execute overlay(d placing b from anchor_pos for length(a));
 end if;
 -- A fresh inner protection check can still discover a changed venue after
 -- the initial case check. Do not return cached item data for that blocker.
 select pg_get_functiondef('api_private.jev_context(uuid,boolean)'::regprocedure),regexp_replace(pg_get_functiondef('api_private.jev_context(uuid,boolean)'::regprocedure),'--[^'||chr(10)||']*','','g') into d,d_code;
 a:=$a$   return jsonb_build_object('item',c.item-'reporter_id','record',null,'proposal',null,'related','{}'::jsonb,
    'research',null,'candidates','[]'::jsonb,'urls','[]'::jsonb,'input_hash',md5(full_input::text),'blocker',rawrel->>'blocker');$a$;
 b:=$b$   if rawrel->>'blocker'='protected_review' then
    return jsonb_build_object('item',jsonb_build_object('queue_type',q),'record',null,'proposal',null,'related','{}'::jsonb,
     'research',null,'candidates','[]'::jsonb,'urls','[]'::jsonb,'input_hash',md5(c.fingerprint),'blocker','protected_review');
   end if;
 $b$||a;
 if position(regexp_replace(b,'--[^'||chr(10)||']*','','g') in d_code)=0 then
   if (length(d_code)-length(replace(d_code,a,'')))/length(a)<>1 then raise exception 'JEV inner protected tag response anchor changed';end if;
   select string_agg(case when strpos(line,'--')=0 then line else left(line,strpos(line,'--')-1)||repeat(' ',length(line)-strpos(line,'--')+1) end,chr(10) order by n)
     into masked from unnest(string_to_array(d,chr(10))) with ordinality x(line,n);
    anchor_pos:=strpos(masked,a);
    if anchor_pos=0 or substr(d,anchor_pos,length(a)) is distinct from a then raise exception 'Executable protected tag anchor cannot be mapped to original definition';end if;
    execute overlay(d placing b from anchor_pos for length(a));
 end if;
 foreach fn in array array['api_private.tag_review_automation_context(uuid,boolean)'::regprocedure,
 'api_private.tag_review_automation_context(uuid,boolean,boolean)'::regprocedure] loop
   select pg_get_functiondef(fn),regexp_replace(pg_get_functiondef(fn),'--[^'||chr(10)||']*','','g') into d,d_code;a:=$a$ perform api_private.assert_jev_internal();$a$;
   b:=a||$b$
 if api_private.protected_venue_tag_suggestion(p_id,p_lock) then return jsonb_build_object('blocker','protected_review');end if;$b$;
   if position(regexp_replace(b,'--[^'||chr(10)||']*','','g') in d_code)=0 then
     if (length(d_code)-length(replace(d_code,a,'')))/length(a)<>1 then raise exception 'Tag automation protected context anchor changed';end if;
     select string_agg(case when strpos(line,'--')=0 then line else left(line,strpos(line,'--')-1)||repeat(' ',length(line)-strpos(line,'--')+1) end,chr(10) order by n)
       into masked from unnest(string_to_array(d,chr(10))) with ordinality x(line,n);
      anchor_pos:=strpos(masked,a);
      if anchor_pos=0 or substr(d,anchor_pos,length(a)) is distinct from a then raise exception 'Executable protected tag anchor cannot be mapped to original definition';end if;
      execute overlay(d placing b from anchor_pos for length(a));
   end if;
 end loop;
 -- Ordinary direct approval remains unchanged. A protected proposal cannot
 -- be approved by this RPC: the individual native UI lacks a current source
 -- evidence input, so even an admin click is not sufficient. Atomic rejection
 -- of mixed bulk input preserves the other assignments as well.
 select pg_get_functiondef('api_private.approve_tag_suggestions(uuid[],uuid)'::regprocedure),regexp_replace(pg_get_functiondef('api_private.approve_tag_suggestions(uuid[],uuid)'::regprocedure),'--[^'||chr(10)||']*','','g') into d,d_code;
 a:=$a$    INSERT INTO public.unified_tag_assignments (tag_id, entity_id, entity_type)$a$;
 b:=$b$    IF api_private.protected_venue_tag_suggestion(suggestion.id,true) THEN
      RAISE EXCEPTION 'Protected venue tag approval requires a dedicated source-evidenced human review; no approval route is currently enabled' USING ERRCODE='42501';
    END IF;
    INSERT INTO public.unified_tag_assignments (tag_id, entity_id, entity_type)$b$;
 if position(regexp_replace(b,'--[^'||chr(10)||']*','','g') in d_code)=0 then
   if (length(d_code)-length(replace(d_code,a,'')))/length(a)<>1 then raise exception 'Tag approval protected guard anchor changed';end if;
   select string_agg(case when strpos(line,'--')=0 then line else left(line,strpos(line,'--')-1)||repeat(' ',length(line)-strpos(line,'--')+1) end,chr(10) order by n)
     into masked from unnest(string_to_array(d,chr(10))) with ordinality x(line,n);
    anchor_pos:=strpos(masked,a);
    if anchor_pos=0 or substr(d,anchor_pos,length(a)) is distinct from a then raise exception 'Executable protected tag anchor cannot be mapped to original definition';end if;
    execute overlay(d placing b from anchor_pos for length(a));
 end if;
 -- The existing grouped fast-path applies assignments directly rather than
 -- through approve_tag_suggestions. Guard both it and stale opened groups, so
 -- a previously grouped protected proposal cannot be approved or rejected in
 -- bulk before the new per-item projection has been refreshed.
 select pg_get_functiondef('api_private.apply_review_tag_approvals(text,uuid,uuid[])'::regprocedure),regexp_replace(pg_get_functiondef('api_private.apply_review_tag_approvals(text,uuid,uuid[])'::regprocedure),'--[^'||chr(10)||']*','','g') into d,d_code;
 a:=$a$ if kind is null or coalesce(cardinality(p_ids),0)=0 then return false; end if;$a$;
 b:=a||$b$
 if kind='venue' then
  perform 1 from public.venues where id=p_entity for update;
  if api_private.protected_venue_tag_entity(kind,p_entity) then
   raise exception 'Protected venue tags require individual administrator review; grouped approval is not permitted' using errcode='42501';
  end if;
 end if;$b$;
 if position(regexp_replace(b,'--[^'||chr(10)||']*','','g') in d_code)=0 then
   if (length(d_code)-length(replace(d_code,a,'')))/length(a)<>1 then raise exception 'Grouped tag protected assignment anchor changed';end if;
   select string_agg(case when strpos(line,'--')=0 then line else left(line,strpos(line,'--')-1)||repeat(' ',length(line)-strpos(line,'--')+1) end,chr(10) order by n)
     into masked from unnest(string_to_array(d,chr(10))) with ordinality x(line,n);
    anchor_pos:=strpos(masked,a);
    if anchor_pos=0 or substr(d,anchor_pos,length(a)) is distinct from a then raise exception 'Executable protected tag anchor cannot be mapped to original definition';end if;
    execute overlay(d placing b from anchor_pos for length(a));
 end if;
 select pg_get_functiondef('api_private.decide_admin_review_group(uuid,text,text[],text,jsonb,jsonb)'::regprocedure),regexp_replace(pg_get_functiondef('api_private.decide_admin_review_group(uuid,text,text[],text,jsonb,jsonb)'::regprocedure),'--[^'||chr(10)||']*','','g') into d,d_code;
 a:=$a$ get diagnostics locked_count=row_count;$a$;
 b:=a||$b$
 if spec->>'kind'='tags' and api_private.protected_venue_tag_entity(spec->>'table',target_id) then
  raise exception 'Protected venue tags must be considered individually; reopen the current review queue' using errcode='42501';
 end if;$b$;
 if position(regexp_replace(b,'--[^'||chr(10)||']*','','g') in d_code)=0 then
   if (length(d_code)-length(replace(d_code,a,'')))/length(a)<>1 then raise exception 'Grouped decision protected tag anchor changed';end if;
   select string_agg(case when strpos(line,'--')=0 then line else left(line,strpos(line,'--')-1)||repeat(' ',length(line)-strpos(line,'--')+1) end,chr(10) order by n)
     into masked from unnest(string_to_array(d,chr(10))) with ordinality x(line,n);
    anchor_pos:=strpos(masked,a);
    if anchor_pos=0 or substr(d,anchor_pos,length(a)) is distinct from a then raise exception 'Executable protected tag anchor cannot be mapped to original definition';end if;
    execute overlay(d placing b from anchor_pos for length(a));
 end if;
 -- The supported deliberate rejection only dismisses one unsupported proposal;
 -- no service/bulk/moderator rejection or automatic disambiguation is allowed.
 select pg_get_functiondef('api_private.triage_action(uuid,text,text,uuid,text,text,boolean,boolean,jsonb)'::regprocedure),regexp_replace(pg_get_functiondef('api_private.triage_action(uuid,text,text,uuid,text,text,boolean,boolean,jsonb)'::regprocedure),'--[^'||chr(10)||']*','','g') into d,d_code;
 a:=$a$    WHEN 'tags' THEN
      IF p_action = 'approve' THEN$a$;
 b:=$b$    WHEN 'tags' THEN
      IF api_private.protected_venue_tag_suggestion(p_item_id,true) THEN
        IF p_action='approve' THEN
          RAISE EXCEPTION 'Protected venue tag approval is on hold until an explicit source-evidence review exists' USING ERRCODE='42501';
        ELSIF p_action='reject' AND (auth.uid() IS NULL OR auth.uid() IS DISTINCT FROM p_user_id
          OR NOT coalesce(public.has_role_jwt('admin'::public.app_role),false) OR p_confirm IS DISTINCT FROM true) THEN
          RAISE EXCEPTION 'An individual confirmed administrator rejection is required for protected venue tag suggestions' USING ERRCODE='42501';
        END IF;
      END IF;
      IF p_action = 'approve' THEN$b$;
 if position(regexp_replace(b,'--[^'||chr(10)||']*','','g') in d_code)=0 then
   if (length(d_code)-length(replace(d_code,a,'')))/length(a)<>1 then raise exception 'Triage protected tag decision anchor changed';end if;
   select string_agg(case when strpos(line,'--')=0 then line else left(line,strpos(line,'--')-1)||repeat(' ',length(line)-strpos(line,'--')+1) end,chr(10) order by n)
     into masked from unnest(string_to_array(d,chr(10))) with ordinality x(line,n);
    anchor_pos:=strpos(masked,a);
    if anchor_pos=0 or substr(d,anchor_pos,length(a)) is distinct from a then raise exception 'Executable protected tag anchor cannot be mapped to original definition';end if;
    execute overlay(d placing b from anchor_pos for length(a));
 end if;
end $patch$;
