-- Normalize the derived hotel branch before restoring schedules. Old edge
-- versions remain compatible while deployment rolls out.


CREATE OR REPLACE FUNCTION "public"."record_dedup_decision"("p_entity_type" "text", "p_staging_id" "uuid", "p_pipeline_run_id" "uuid", "p_match_id" "uuid", "p_match_method" "text", "p_confidence" numeric, "p_decision" "text", "p_action" "text", "p_rules" "jsonb", "p_decided_by" "text" DEFAULT 'pipeline-deduplicate'::"text") RETURNS "uuid"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'public'
    AS $$
DECLARE v_id uuid;
BEGIN
  INSERT INTO scraper_dedupe_decisions(
    entity_type, entity_a_id, entity_b_id, staging_id, pipeline_run_id,
    match_method, confidence, decision, action, rules_fired, decided_by
  ) VALUES (
    case when p_entity_type='hotel' and exists(select 1 from public.ingestion_staging s where s.id=p_staging_id and s.target_table='venues') then 'venue' else p_entity_type end, p_staging_id, p_match_id, p_staging_id, p_pipeline_run_id,
    coalesce(p_match_method, 'none'), coalesce(p_confidence, 0)::float8,
    p_decision, coalesce(p_action, 'no_match'),
    coalesce(p_rules, '{}'::jsonb), p_decided_by
  ) RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;
-- Hotel matching returns venue IDs. The edge resolver now journals 'venue',
-- fixing the CHECK violation that paused both queue owner and legacy backstop.
-- Preserve ownership guards and explicit operator pauses.
do $restore$
declare job record; command_text text;
begin
  update public.admin_automations set enabled=true,lifecycle_state='active',
    consecutive_failures=0,consecutive_partials=0,last_run_status=null
  where slug='venue_ingestion_queue' and lifecycle_state='auto_paused';

  for job in select slug,schedule,action from public.admin_automations
    where slug='vn_drain_dedup' and lifecycle_state='auto_paused'
  loop
    -- Enabling the parent converts required flags to queue_stage and removes
    -- their crons. Re-enable the stage without creating a second owner.
    if job.action->>'type'='queue_stage' then
      if job.action->>'parent' is distinct from 'venue_ingestion_queue' or job.schedule is not null
        or not exists(select 1 from public.admin_automations where slug='venue_ingestion_queue' and enabled) then
        raise exception 'Venue queue stage ownership mismatch';
      end if;
      update public.admin_automations set enabled=true,lifecycle_state='active',
        consecutive_failures=0,consecutive_partials=0,last_run_status=null where slug=job.slug;
      if exists(select 1 from cron.job where jobname=job.action->>'jobname') then
        raise exception 'Queue-owned venue stage has an independent cron';
      end if;
      continue;
    end if;
    if exists(select 1 from public.admin_automations where slug='venue_ingestion_queue' and enabled) then
      raise exception 'Expected queue-owned venue stage';
    end if;
    if position('ingestion_domain_backstop_allowed' in coalesce(job.action->>'command',''))=0 then
      raise exception 'Venue backstop ownership guard missing';
    end if;
    update public.admin_automations set enabled=true,lifecycle_state='active',
      consecutive_failures=0,consecutive_partials=0,last_run_status=null where slug=job.slug;
    command_text:=public.admin_automation_effective_command(job.slug,job.action->>'command');
    perform cron.schedule(job.action->>'jobname',job.schedule,command_text);
    if not exists(select 1 from cron.job where jobname=job.action->>'jobname' and active and command=command_text)then
      raise exception 'Venue backstop restoration failed';
    end if;
  end loop;
end
$restore$;
