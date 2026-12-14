-- Close a case only after every original venue finding has actually disappeared
-- from its authoritative source view. Keep mixed or still-open cases visible.
set local lock_timeout='5s';
create function api_private.reconcile_completed_venue_review_cases(p_event_ids uuid[])
returns integer language plpgsql security definer set search_path='' as $fn$
declare r record; after_case jsonb; n integer:=0;
begin
 perform public.assert_admin_or_internal();
 if auth.uid() is not null then raise exception 'Internal actor required';end if;
 if coalesce(cardinality(p_event_ids),0)>100 then raise exception 'At most 100 events';end if;
 for r in select c.* from public.admin_review_cases c
  where c.active and c.family='venue' and c.item->>'entity_table'='events'
   and c.item->>'entity_id'=any(array(select id::text from unnest(p_event_ids) id))
   and jsonb_typeof(c.members)='array' and jsonb_array_length(c.members)>0
  order by c.id for update of c skip locked
 loop
  if exists(select 1 from jsonb_array_elements(r.members) m where
   not coalesce((m->>'queue_type'='general-review' and m#>>'{meta,review_type}'='venue_link_candidate')
    or (m->>'queue_type'='event-quality' and m#>>'{meta,issue_code}'='NAMED_VENUE_UNLINKED'),false)
   or not coalesce(pg_input_is_valid(m->>'id','uuid'),false))
  then continue;end if;
  if exists(select 1 from jsonb_array_elements(r.members) m
   where public.admin_review_item(m->>'queue_type',(m->>'id')::uuid) is not null)
  then continue;end if;
  update public.admin_review_cases set active=false,updated_at=now() where id=r.id
   returning to_jsonb(admin_review_cases) into after_case;
  insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
   values('review_case',r.id,'venue_findings_reconciled:v1',to_jsonb(r),after_case);
  n:=n+1;
 end loop;
 return n;
end $fn$;
revoke all on function api_private.reconcile_completed_venue_review_cases(uuid[]) from public,anon,authenticated;
grant execute on function api_private.reconcile_completed_venue_review_cases(uuid[]) to service_role;

do $hook$
declare d text;
 a text:=$a$open_issue_codes=array_remove(open_issue_codes,'NAMED_VENUE_UNLINKED') where event_id=r.id;$a$;
begin
 d:=pg_get_functiondef('api_private.reconcile_outxout_event_venues(integer,boolean)'::regprocedure);
 if (length(d)-length(replace(d,a,'')))/length(a)<>1 then raise exception 'Publisher repair completion changed';end if;
 execute replace(d,a,a||E'\n  perform api_private.reconcile_completed_venue_review_cases(array[r.id]);');
end $hook$;
