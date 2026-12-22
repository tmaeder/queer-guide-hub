-- A shared artwork decision can cover 100+ issues. Check current evidence
-- under lock, then update issues, event summaries and audit rows in batches.
begin;
set local search_path='';
do $patch$
declare
 d text := pg_get_functiondef('api_private.decide_admin_review_case(uuid,text,text,text,boolean,jsonb)'::regprocedure);
 lookup text := $old$v_live:=public.admin_review_item(m->>'queue_type',(m->>'id')::uuid);$old$;
 actions text := $old$   for m in select value from jsonb_array_elements(c.members) where value->>'id'=any(v_ids) loop
    perform public.admin_review_action(m->>'queue_type',(m->>'id')::uuid,'reject',p_notes,true,'{}');
   end loop;$old$;
 anchor text := $old$  for m in select value from jsonb_array_elements(c.members) where value->>'id'=any(v_ids) loop$old$;
begin
 if position(lookup in d)=0 or position(actions in d)=0 or position(anchor in d)=0 then
  raise exception 'Review case decision contract changed';
 end if;
 d:=replace(d,actions,$new$   declare
    event_ids uuid[];
    changed integer;
   begin
    with accepted as (
     update public.event_quality_issues
     set status='accepted', resolution=nullif(btrim(p_notes),''), resolved_at=null,
         reviewed_at=now(), reviewed_by=auth.uid()
     where id=any(v_ids::uuid[]) and status='open' and severity is distinct from 'critical'
       and issue_code in ('IMAGE_REUSED','IMAGE_CONTENT_REUSED')
     returning id,event_id
    ), audited as (
     insert into public.admin_review_decisions(queue_key,item_id,actor_id,decision,notes)
     select 'event-quality',id,auth.uid(),'reject',p_notes from accepted
     returning item_id
    )
    select array_agg(distinct event_id), (select count(*) from audited)
     into event_ids,changed from accepted;
    if changed<>cardinality(v_ids) then
     raise exception 'Artwork selection changed or contains critical issues. Reload the case.' using errcode='40001';
    end if;
    update public.event_quality_current q set open_issue_codes=array(
     select i.issue_code from public.event_quality_issues i
     where i.event_id=q.event_id and i.status='open' order by i.issue_code
    ) where q.event_id=any(event_ids);
   end;$new$);
 d:=replace(d,anchor,$new$  if c.family='artwork' then
   perform public.assert_admin_or_internal();
   if not coalesce(public.has_role_jwt('admin'::public.app_role),false) then
    raise exception 'Admin access required' using errcode='42501';
   end if;
   perform pg_advisory_xact_lock(hashtextextended('event-quality:'||x,0))
    from unnest(v_ids) x order by x;
  end if;
$new$||anchor);
 execute replace(d,lookup,$new$if c.family='artwork' then
    select jsonb_build_object('meta',s.meta) into v_live
     from public.admin_review_src_event_quality s
     where m->>'queue_type'='event-quality' and s.id=(m->>'id')::uuid
       and s.entity_id=(m->>'entity_id')::uuid for update of s;
   else
    v_live:=public.admin_review_item(m->>'queue_type',(m->>'id')::uuid);
   end if;$new$);
end $patch$;
commit;
