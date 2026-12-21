-- Page event IDs before loading any publisher copy, translations or cruise
-- itineraries. Ordering the enriched view let a merge join read unrelated cruises.
do $migration$
declare
  definition text := pg_get_functiondef('api_private.catalogue_tag_batch(text,uuid,integer)'::regprocedure);
  previous constant text := $old$    return query select d.* from api_private.catalogue_event_tag_documents d
      where d.entity_id>p_after order by d.entity_id limit p_limit;$old$;
  bounded constant text := $new$    return query
    select d.*
    from (
      select e.id from public.events e
      where e.id>p_after
        and e.is_public and not e.safety_gated and e.duplicate_of_id is null
        and e.review_status in ('approved','auto')
        and e.status in ('active','unconfirmed','completed')
      order by e.id limit p_limit
    ) page
    cross join lateral (
      select d.* from api_private.catalogue_event_tag_documents d
      where d.entity_id=page.id offset 0
    ) d
    order by page.id;$new$;
begin
  if strpos(definition,previous)=0 then
    raise exception 'Catalogue batch definition changed';
  end if;
  execute replace(definition,previous,bounded);
end
$migration$;

-- Programme rules use the same evidence, once per eligible document and tag.
do $migration$
declare
  definition text := pg_get_functiondef('api_private.check_catalogue_tag_batch(uuid[],text,integer,boolean)'::regprocedure);
  previous_head constant text := $old$  ), programme_evidence as (
    -- Reuse the existing publisher programme/service rules, including their
    -- negation and venue-context checks. A prose candidate alone is insufficient.
    select distinct e.entity_id,e.id,true as eligible
    from written_evidence e
    join searchable s on s.entity_id=e.entity_id
$old$;
  bounded_head constant text := $new$  ), programme_candidates as materialized (
    select distinct e.entity_id,e.id,t.slug
    from written_evidence e
$new$;
  previous_tail constant text := $old$      and api_private.literal_tag_excerpt(progress.content_type,t.slug,null,s.source_body) is not null
  ), structured_labels as materialized ($old$;
  bounded_tail constant text := $new$  ), programme_evidence as (
    select e.entity_id,e.id,true as eligible
    from programme_candidates e
    join searchable s on s.entity_id=e.entity_id
    where api_private.literal_tag_excerpt(progress.content_type,e.slug,null,s.source_body) is not null
  ), structured_labels as materialized ($new$;
begin
  if strpos(definition,previous_head)=0 or strpos(definition,previous_tail)=0 then
    raise exception 'Catalogue programme evidence definition changed';
  end if;
  execute replace(replace(definition,previous_head,bounded_head),previous_tail,bounded_tail);
end
$migration$;

-- Restore the timeout-paused schedule. Keep any deliberate manual pause.
do $schedule$
declare
  automation public.admin_automations%rowtype;
begin
  perform set_config('app.automation_state_source','migration',true);
  perform set_config('app.automation_state_reason','Catalogue matcher work bounded after timeout',true);

  update public.admin_automations a
  set action=jsonb_set(a.action,'{command}',
        to_jsonb($job$set statement_timeout='50s'; select api_private.check_catalogue_tags(null,80,false);$job$::text)),
      enabled=a.enabled or a.lifecycle_state='auto_paused',
      consecutive_failures=case when a.lifecycle_state='auto_paused' then 0 else a.consecutive_failures end
  where a.slug='catalogue_knowledge_tag_check'
    and (a.action->>'command'=$job$set statement_timeout='65s'; select api_private.check_catalogue_tags(null,500,false);$job$
      or strpos(a.action->>'command','do $catalogue_recovery$')>0)
  returning a.* into automation;

  if found and automation.enabled then
    perform cron.schedule(coalesce(automation.action->>'jobname',automation.slug),automation.schedule,
      public.admin_automation_effective_command(automation.slug,automation.action->>'command'));
  end if;
end
$schedule$;
