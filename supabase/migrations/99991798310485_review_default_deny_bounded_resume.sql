-- Two review automations paused themselves in December during hours when the database was overloaded:
-- review_city_identity on 21 December, review_default_deny on 23 December. Neither had wrong data.
-- Each lost a whole run to one slow step.
--
-- review_default_deny runs in one transaction. On 23 December it gained a step that closed every tag
-- proposal on a past event at once; the first run with a backlog hit the 120 s limit, rolled back all
-- its work, and the next run started from the same backlog. The run now stops by itself after 45
-- seconds and closes such proposals one by one, at most 40 per run. The rest follows five minutes later.
--
-- review_city_identity gave up on the first city it could not save. That fix is in the edge function;
-- here the automation is only switched back on.

-- functiondef-assert-ok: the anchor count must read the same raw source that replace() rewrites and executes.
do $patch$
declare d text; r record;
begin
 d:=pg_get_functiondef('api_private.run_review_default_deny(integer,boolean)'::regprocedure);
 if position('v_stop_at' in d)=0 then
  for r in select * from (values
   ($a$v_errors jsonb := '{}';$a$,
    $b$v_errors jsonb := '{}';
 v_stop_at timestamptz := clock_timestamp()+interval '45 seconds'; v_stopped boolean := false; v_tag uuid; v_tags integer := 0;$b$),
   ($a$  select * into c from public.admin_review_cases where id = w.id and active and fingerprint = w.fingerprint for update skip locked;$a$,
    $b$  if clock_timestamp()>v_stop_at then v_stopped := true; exit; end if;
  select * into c from public.admin_review_cases where id = w.id and active and fingerprint = w.fingerprint for update skip locked;$b$),
   ($a$  with d as (
   update public.tag_suggestions t set status='rejected', reviewed_by=null, reviewed_at=now()
   from public.events e
   where t.status='pending' and t.source='entity-tag-rules-v1' and t.entity_type='event'
     and t.reviewed_by is null and t.reviewed_at is null
     and e.id=t.entity_id and (e.status='completed' or e.duplicate_of_id is not null)
   returning t.id)
  update public.admin_review_cases rc set active=false, updated_at=now()
  from d where rc.active and rc.item->>'queue_type'='tags' and (rc.item->>'id')::uuid=d.id;$a$,
    $b$  for v_tag in
   select t.id from public.tag_suggestions t join public.events e on e.id=t.entity_id
   where t.status='pending' and t.source='entity-tag-rules-v1' and t.entity_type='event'
     and t.reviewed_by is null and t.reviewed_at is null
     and (e.status='completed' or e.duplicate_of_id is not null)
   order by t.id limit 40
  loop
   if clock_timestamp()>v_stop_at then v_stopped := true; exit; end if;
   begin
    update public.tag_suggestions set status='rejected', reviewed_by=null, reviewed_at=now()
     where id=v_tag and status='pending' and reviewed_by is null;
    if found then
     v_tags := v_tags + 1;
     update public.admin_review_cases rc set active=false, updated_at=now()
      where rc.active and rc.item->>'queue_type'='tags' and (rc.item->>'id')::uuid=v_tag;
    end if;
   exception when others then
    v_skipped := v_skipped + 1;
    v_errors := jsonb_set(v_errors, array[left(sqlerrm,60)], to_jsonb(coalesce((v_errors->>left(sqlerrm,60))::int,0)+1));
   end;
  end loop;$b$),
   ($a$'skipped',v_skipped,'by_reason'$a$,
    $b$'past_event_tags',v_tags,'stopped_early',v_stopped,'skipped',v_skipped,'by_reason'$b$)
  ) x(anchor,replacement) loop
   if (length(d)-length(replace(d,r.anchor,'')))/length(r.anchor)<>1 then
    raise exception 'run_review_default_deny: anchor not found exactly once: %',left(r.anchor,80);end if;
   d:=replace(d,r.anchor,r.replacement);
  end loop;
  execute d;
 end if;
end $patch$;

-- Resume. The registry stays canonical; pg_cron gets its derived command.
update public.admin_automations set enabled=true,lifecycle_state='active',consecutive_failures=0,updated_at=now()
where slug in ('review_default_deny','review_city_identity');
select cron.schedule(slug,schedule,public.admin_automation_effective_command(slug,action->>'command'))
from public.admin_automations where slug in ('review_default_deny','review_city_identity');

-- A rebuilt or CI database may have no registry rows; then there is nothing to resume.
do $verify$
declare v_missing text;
begin
 select string_agg(a.slug,', ') into v_missing from public.admin_automations a
 where a.slug in ('review_default_deny','review_city_identity')
  and not (a.enabled and a.lifecycle_state='active' and exists(select 1 from cron.job j where j.jobname=a.slug and j.active));
 if v_missing is not null then raise exception 'Not resumed: %',v_missing;end if;
end $verify$;
