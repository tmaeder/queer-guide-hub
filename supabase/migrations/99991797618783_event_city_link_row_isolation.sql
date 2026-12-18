-- event_city_link: one bad row may no longer abort the whole batch.
--
-- WHY. assert_entity_location_consistency() (a BEFORE trigger on events) RAISEs
-- "City conflicts with location coordinates: choose the geographically matching
-- city" when a write would put an event on a city its own coordinates contradict.
-- That guard is right. But run_event_city_link() does its UPDATE inside the batch
-- loop with no exception block, so the first conflicting event aborted all 300 and
-- rolled back every link already made in the run. Three nights of that and the job
-- auto-paused on 2026-12-18, so new events stopped getting a city link at all.
--
-- FIX. The UPDATE runs in its own sub-transaction. On any error other than a
-- cancellation (plpgsql's OTHERS never catches query_canceled, so a statement
-- timeout still aborts the run and is still counted), the event is stamped
-- `enrichment_status.event_city_link = {blocked: 'location_conflict', error}` with
-- needs_attention, WITHOUT touching city_id, and counted as blocked. The stamp
-- takes the row out of the selector, so it is not retried every night; a human
-- resolves it from needs_attention. If even the stamp fails, the row is skipped
-- and counted, never fatal.
--
-- The body is patched from pg_get_functiondef() with exactly-once anchors rather
-- than restated, so concurrent edits elsewhere in the function survive.

do $patch$
declare
  v_src text := pg_get_functiondef('public.run_event_city_link(integer,boolean)'::regprocedure);
  v_a1  text := E'    update public.events set\n      city_id = coalesce(v_city, city_id),';
  v_a2  text := E'    where id = r.id;\n  end loop;';
begin
  if position('location_conflict' in v_src) > 0 then
    raise notice 'run_event_city_link already isolates rows; nothing to do';
    return;
  end if;
  if (length(v_src) - length(replace(v_src, v_a1, ''))) / length(v_a1) <> 1 then
    raise exception 'anchor 1 not found exactly once in run_event_city_link';
  end if;
  if (length(v_src) - length(replace(v_src, v_a2, ''))) / length(v_a2) <> 1 then
    raise exception 'anchor 2 not found exactly once in run_event_city_link';
  end if;

  v_src := replace(v_src, v_a1, E'    begin\n' || v_a1);
  v_src := replace(v_src, v_a2, E'    where id = r.id;\n'
    || E'    exception when others then\n'
    || E'      -- one conflicting row must not abort the batch (see migration header)\n'
    || E'      if v_city is not null and not v_block then v_linked := v_linked - 1; v_blocked := v_blocked + 1; end if;\n'
    || E'      begin\n'
    || E'        update public.events set\n'
    || E'          needs_attention = true,\n'
    || E'          enrichment_status = jsonb_set(coalesce(enrichment_status, ''{}''::jsonb), ''{event_city_link}'',\n'
    || E'            jsonb_build_object(''at'', now(), ''linked'', false, ''blocked'', ''location_conflict'',\n'
    || E'                               ''candidate_city_id'', v_city, ''error'', left(sqlerrm, 300)), true)\n'
    || E'        where id = r.id;\n'
    || E'      exception when others then null;\n'
    || E'      end;\n'
    || E'    end;\n'
    || E'  end loop;');
  execute v_src;
end
$patch$;

-- Restore the job. It is a `cron` row with a stored command, so its cron is
-- recreated from the registry.
--
-- The batch shrinks from 500 to 100 and runs every four hours instead of once a
-- night: measured in a rolled-back transaction on prod, city_by_alias() costs ~2 s
-- per row, so 500 rows needed ~17 minutes against pg_cron's default ceiling. That
-- was the second reason the job kept dying, independent of the guard.
do $restore$
declare
  v_sched text;
  v_cmd   text;
begin
  perform public.cron_reschedule_logged('event_city_link', '15 */4 * * *', 'event_city_link_isolation_2026_12');
  update public.admin_automations
     set action = jsonb_set(action, '{command}',
           to_jsonb($c$SET statement_timeout='300s'; SELECT public.run_event_city_link(100)$c$::text)),
         enabled = true, consecutive_failures = 0, updated_at = now()
   where slug = 'event_city_link' and enabled = false
  returning schedule, public.admin_automation_effective_command(slug, action->>'command')
       into v_sched, v_cmd;
  if v_sched is not null and v_cmd is not null
     and not exists (select 1 from cron.job where jobname = 'event_city_link') then
    perform cron.schedule('event_city_link', v_sched, v_cmd);
  end if;
end
$restore$;

do $verify$
declare
  -- comments stripped: the body quotes nothing, but a comment must never satisfy a check
  v_src text := regexp_replace(pg_get_functiondef('public.run_event_city_link(integer,boolean)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
begin
  if position('location_conflict' in v_src) = 0 or position('exception when others' in v_src) = 0 then
    raise exception 'P1 failed: run_event_city_link does not isolate rows';
  end if;
  -- The guard itself must stay. Isolation is not permission to skip it.
  if not exists (select 1 from pg_trigger t join pg_proc p on p.oid = t.tgfoid
                  where t.tgrelid = 'public.events'::regclass and not t.tgisinternal
                    and p.proname = 'assert_entity_location_consistency') then
    raise exception 'P2 failed: the location-consistency guard is no longer attached to events';
  end if;
end
$verify$;
