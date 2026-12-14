-- Completed source decisions must not wait behind full worklist research.
set local lock_timeout='5s';
create function api_private.reconcile_completed_record_cases(p_batch integer default 500,p_dry_run boolean default true)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare source record; selector text; n integer; total integer:=0; per_source jsonb:='{}';
 v_limit integer:=greatest(0,least(coalesce(p_batch,0),2000)); v_dry boolean:=p_dry_run is distinct from false;
begin
 perform public.assert_admin_or_internal();
 if auth.uid() is not null then raise exception 'Internal actor required';end if;
 if exists(select 1 from public.admin_automations where slug='review_case_reconcile' and not enabled)
 then return jsonb_build_object('skipped','paused');end if;
 if not pg_try_advisory_xact_lock(hashtext('review_case_reconcile'))
 then return jsonb_build_object('skipped','already_running');end if;
 for source in select s.queue_key,s.view_name from public.admin_review_sources s
  where s.active and exists(select 1 from public.admin_review_cases c where c.active and c.family='record'
   and c.review_queue_type=s.queue_key)
  order by s.queue_key
 loop
  exit when total>=v_limit;
  selector:=format($query$
   select c.* from public.admin_review_cases c
   left join public.%I current_item on current_item.id=case when pg_input_is_valid(c.item->>'id','uuid') then (c.item->>'id')::uuid end
   where c.active and c.family='record' and c.review_queue_type=$1 and c.item->>'queue_type'=$1
    and case when jsonb_typeof(c.members)='array' then jsonb_array_length(c.members)=1 else false end
    and c.members->0->>'queue_type'=$1 and c.members->0->>'id'=c.item->>'id'
    and pg_input_is_valid(c.item->>'id','uuid') and current_item.id is null
   order by c.id limit $2 for update of c skip locked
  $query$,source.view_name);
  if v_dry then
   execute 'select count(*) from ('||selector||') candidates' into n using source.queue_key,v_limit-total;
  else
   execute 'with withdrawn as materialized ('||selector||$update$), closed as (
    update public.admin_review_cases c set active=false,updated_at=now()
    from withdrawn old where c.id=old.id and c.active and c.fingerprint=old.fingerprint
    returning c.id,to_jsonb(c) next_value
   ) insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
    select 'review_case',old.id,'completed_source_case_reconciled:v1',to_jsonb(old),closed.next_value
    from withdrawn old join closed using(id)
   $update$ using source.queue_key,v_limit-total;
   get diagnostics n=row_count;
  end if;
  total:=total+n;
  if n>0 then per_source:=per_source||jsonb_build_object(source.queue_key,n);end if;
 end loop;
 return jsonb_build_object('dry_run',v_dry,'completed_cases',total,'cases_closed',case when v_dry then 0 else total end,
  'items_examined',total,'items_changed',case when v_dry then 0 else total end,'sources',per_source);
end $fn$;
revoke all on function api_private.reconcile_completed_record_cases(integer,boolean) from public,anon,authenticated;
grant execute on function api_private.reconcile_completed_record_cases(integer,boolean) to service_role;

insert into public.admin_automations(slug,name,description,managed_by,enabled,trigger,schedule,action,lifecycle_state)
values('review_case_reconcile','Sync completed review cases',
 'Retire completed single-source cases after their authoritative review source closes. Preserve open findings and grouped research.',
 'system',true,'{"type":"schedule"}','1-59/5 * * * *',
 jsonb_build_object('type','cron','jobname','review_case_reconcile','fn','api_private.reconcile_completed_record_cases',
  'command','set statement_timeout=''45s''; select api_private.reconcile_completed_record_cases(500,false);'),'active')
on conflict(slug) do update set name=excluded.name,description=excluded.description,managed_by=excluded.managed_by,
 schedule=excluded.schedule,action=excluded.action,updated_at=now();
select cron.schedule('review_case_reconcile',schedule,
 public.admin_automation_effective_command(slug,action->>'command'))
from public.admin_automations where slug='review_case_reconcile' and enabled and lifecycle_state='active';
