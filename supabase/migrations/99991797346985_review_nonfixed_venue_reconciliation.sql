-- Past edits to an event are not a hold on a machine-generated venue finding.
-- Keep explicit holds and reviewed findings; leave event facts untouched.
set local lock_timeout='5s';
do $nonfixed$
declare d text;anchor text:=$a$   and not exists(select 1 from public.content_revisions h where h.source_table='events' and h.source_id=e.id
    and h.actor_kind='human' and h.changed_fields&&array['venue_id','venue_name','address'])$a$;
begin
 d:=regexp_replace(pg_get_functiondef('api_private.reconcile_event_no_fixed_venue(integer,boolean)'::regprocedure),'--[^'||chr(10)||']*','','g');
 if (length(d)-length(replace(d,anchor,'')))/length(anchor)<>1
 then raise exception 'Nonfixed venue history guard changed';end if;
 d:=replace(d,anchor,'   and ('||substring(anchor from length('   and ')+1)||$a$
    or q.details-'event_venue_name'=jsonb_build_object('source','venue_quality_v2',
     'resolution','no_precision_match','ambiguous',true,'candidates','[]'::jsonb))$a$);
 d:=replace(d,'select q.id,to_jsonb(q) before_row,k.kind','select q.id,q.entity_id event_id,to_jsonb(q) before_row,k.kind');
 -- Reconcile after each source closes; a mixed case stays open until both do.
 d:=replace(d,'r.before_row,v_after);','r.before_row,v_after);'||E'\n  perform api_private.reconcile_completed_venue_review_cases(array[r.event_id]);');
 if (length(d)-length(replace(d,'perform api_private.reconcile_completed_venue_review_cases(array[r.event_id]);','')))
  /length('perform api_private.reconcile_completed_venue_review_cases(array[r.event_id]);')<>2
 then raise exception 'Nonfixed venue completion anchors changed';end if;
 execute d;
end $nonfixed$;

-- Older completed venue cases were excluded from the recurring record-case scan.
create function api_private.reconcile_completed_venue_cases(p_batch integer default 100,p_dry_run boolean default true)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare event_ids uuid[];n integer:=0;
begin
 perform public.assert_admin_or_internal();
 if auth.uid() is not null then raise exception 'Internal actor required';end if;
 if p_batch is null or p_batch not between 0 and 100 or p_dry_run is null then raise exception 'Invalid venue case batch';end if;
 if exists(select 1 from public.admin_automations where slug='review_case_reconcile' and not enabled)
 then return jsonb_build_object('skipped','paused');end if;
 select array_agg(event_id) into event_ids from (
  select case when pg_input_is_valid(c.item->>'entity_id','uuid') then (c.item->>'entity_id')::uuid end event_id
  from public.admin_review_cases c
  where c.active and c.family='venue' and c.item->>'entity_table'='events'
   and pg_input_is_valid(c.item->>'entity_id','uuid')
   and case when jsonb_typeof(c.members)='array' then jsonb_array_length(c.members)>0 else false end
   and not exists(select 1 from jsonb_array_elements(case when jsonb_typeof(c.members)='array' then c.members else '[]'::jsonb end) m
    where not coalesce((m->>'queue_type'='general-review' and m#>>'{meta,review_type}'='venue_link_candidate')
     or (m->>'queue_type'='event-quality' and m#>>'{meta,issue_code}'='NAMED_VENUE_UNLINKED'),false)
     or not coalesce(pg_input_is_valid(m->>'id','uuid'),false)
     or exists(select 1 from public.review_queue q where m->>'queue_type'='general-review'
      and q.id=case when pg_input_is_valid(m->>'id','uuid') then (m->>'id')::uuid end and q.status='pending')
     or exists(select 1 from public.event_quality_issues i where m->>'queue_type'='event-quality'
      and i.id=case when pg_input_is_valid(m->>'id','uuid') then (m->>'id')::uuid end and i.status='open'))
  order by c.id limit p_batch
 ) candidates;
 if not p_dry_run then n:=api_private.reconcile_completed_venue_review_cases(event_ids);end if;
 return jsonb_build_object('dry_run',p_dry_run,'candidate_events',coalesce(cardinality(event_ids),0),'cases_closed',n);
end $fn$;
revoke all on function api_private.reconcile_completed_venue_cases(integer,boolean) from public,anon,authenticated;
grant execute on function api_private.reconcile_completed_venue_cases(integer,boolean) to service_role;

do $completion$
declare d text;anchor text:=$a$return jsonb_build_object('dry_run',v_dry,'completed_cases',total$a$;
begin
 d:=regexp_replace(pg_get_functiondef('api_private.reconcile_completed_record_cases(integer,boolean)'::regprocedure),'--[^'||chr(10)||']*','','g');
 if (length(d)-length(replace(d,anchor,'')))/length(anchor)<>1
 then raise exception 'Completed record case return changed';end if;
 execute replace(d,anchor,$a$return jsonb_build_object('venue_cases',api_private.reconcile_completed_venue_cases(least(v_limit,100),v_dry))
  || jsonb_build_object('dry_run',v_dry,'completed_cases',total$a$);
end $completion$;
