-- Review default-deny: close cases the automation researched and could not verify.
--
-- Owner decision 2026-12-18: a proposal that automated research could not
-- verify is rejected, not parked for a person. Rejecting never publishes and
-- never changes the record: a staging row stays unpublished, a tag is not
-- added, a duplicate pair stays two records, a field keeps its current value,
-- an unmatched venue link leaves the event unlinked. A new source or a new
-- proposal reopens the work through the normal producers.
--
-- Measured before this file: 8,206 active cases, 5,406 "needs you"; 4,975
-- blocked. After the Europlus city-only retirement (separate job) about
-- 2,100 blocked cases remain, all with a jev outcome such as missing_source,
-- insufficient_confidence, conflicting_identity, missing_action_candidate.
--
-- Scope, per case member queue:
--   record cases         -> api_private.jev_apply(reject): the automation's own
--                           audited reject path (staging, tags, dedup-review,
--                           quality-*, ai-suggestions, tag-enrichment,
--                           milestone-*, entity-links, liveness, news-quality).
--   general-review       -> review_queue row rejected (current value kept).
--   event-quality        -> decide_event_quality_issue(..,'accepted').
--   business-quality     -> entity_quality_findings waived.
-- Left for a person: geography (a verification cannot be asserted),
-- moderation / submissions / private consent, mandatory publication review,
-- visual evidence, and source_not_authorized (Europlus, being verified).
-- A member that raises leaves its case open and is counted as skipped.
set lock_timeout='5s';

create or replace function api_private.run_review_default_deny(p_batch integer default 100, p_dry_run boolean default true)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare
 w record; c public.admin_review_cases; m jsonb; v_note text; v_ok boolean;
 v_closed integer := 0; v_skipped integer := 0; v_by_reason jsonb := '{}'; v_errors jsonb := '{}';
 human_only constant text[] := array['moderation','submissions','group-requests','feedback','automation',
  'trip-geography','geography','content','sensitive-tags','tag-editorial','tag-restoration','brand-ownership',
  'venue-kind','personality-publication','editorial','association-membership'];
 keep_reasons constant text[] := array['source_not_authorized','private_consent_or_moderation',
  'mandatory_human_publication_review','visual_evidence_requires_human_review'];
begin
 perform api_private.assert_jev_internal();
 if auth.uid() is not null then raise exception 'Internal actor required' using errcode='42501'; end if;
 if p_batch is null or p_batch not between 0 and 500 or p_dry_run is null then raise exception 'Invalid default-deny batch'; end if;
 if exists(select 1 from public.admin_automations where slug='review_default_deny' and not enabled) and not p_dry_run
 then return jsonb_build_object('skipped','paused'); end if;
 if not pg_try_advisory_xact_lock(hashtext('review_default_deny')) then return jsonb_build_object('skipped','already_running'); end if;
 perform set_config('app.actor','ai:review-default-deny',true);

 for w in
  select wl.id, wl.fingerprint, coalesce(wl.outcome->>'reason','unverified') reason
  from public.admin_review_case_worklist wl
  where wl.work_stage = 'blocked'
   and api_private.admin_review_needs_human(wl.source_keys, wl.item, wl.read_risk, wl.work_stage, wl.read_escalated)
   and not (wl.source_keys && human_only)
   and coalesce(wl.outcome->>'reason','') <> all(keep_reasons)
  order by wl.created_at, wl.id
  limit p_batch
 loop
  select * into c from public.admin_review_cases where id = w.id and active and fingerprint = w.fingerprint for update skip locked;
  if not found then continue; end if;
  v_note := 'Default deny: automated research could not verify this proposal (' || w.reason
   || '). Nothing was published or changed; a new source reopens it.';
  if p_dry_run then
   v_closed := v_closed + 1;
   v_by_reason := jsonb_set(v_by_reason, array[w.reason], to_jsonb(coalesce((v_by_reason->>w.reason)::int,0)+1));
   continue;
  end if;
  begin
   if c.family = 'record' and jsonb_array_length(c.members) = 1
     and c.item->>'queue_type' not in ('general-review','event-quality','business-quality') then
    perform api_private.jev_apply(c, '{"id":"reject","action":"reject","payload":{}}'::jsonb, '{"proposal":null}'::jsonb, v_note);
   else
    for m in select value from jsonb_array_elements(c.members) loop
     case m->>'queue_type'
      when 'general-review' then
       update public.review_queue set status='rejected', resolved_at=now(), resolved_by=null,
        details=coalesce(details,'{}')||jsonb_build_object('resolution','default_deny','review_note',v_note)
        where id=(m->>'id')::uuid and status='pending';
      when 'event-quality' then
       if exists(select 1 from public.event_quality_issues where id=(m->>'id')::uuid and status='open') then
        perform public.decide_event_quality_issue((m->>'id')::uuid,'accepted',v_note);
       end if;
      when 'business-quality' then
       update public.entity_quality_findings set waived_at=now(), waived_by=null, waiver_note=v_note
        where id=(m#>>'{meta,finding_id}')::bigint and waived_at is null;
      else
       perform api_private.jev_apply(c, '{"id":"reject","action":"reject","payload":{}}'::jsonb, '{"proposal":null}'::jsonb, v_note);
     end case;
    end loop;
   end if;
   update public.admin_review_cases set active=false, updated_at=now() where id=c.id;
   insert into public.admin_review_decisions(queue_key, item_id, actor_id, decision, notes, actor_kind)
    values ('review-case', c.id, null, 'reject', v_note, 'automation');
   v_closed := v_closed + 1;
   v_by_reason := jsonb_set(v_by_reason, array[w.reason], to_jsonb(coalesce((v_by_reason->>w.reason)::int,0)+1));
  exception when others then
   v_skipped := v_skipped + 1;
   v_errors := jsonb_set(v_errors, array[left(sqlerrm,60)], to_jsonb(coalesce((v_errors->>left(sqlerrm,60))::int,0)+1));
  end;
 end loop;

 -- Near-duplicate tag warnings are not approvable (the triage guard refuses
 -- assigning a tag to a tag); dismissing one keeps both tags as they are.
 if not p_dry_run then
  with d as (
   update public.tag_suggestions t set status='rejected', reviewed_by=null, reviewed_at=now()
   where t.status='pending' and t.source='duplicate_warning' and t.entity_type='tag'
   returning t.id)
  update public.admin_review_cases rc set active=false, updated_at=now()
  from d where rc.active and rc.item->>'queue_type'='tags' and (rc.item->>'id')::uuid=d.id;
 end if;

 return jsonb_build_object('dry_run',p_dry_run,'closed',v_closed,'skipped',v_skipped,'by_reason',v_by_reason,'errors',v_errors);
end $fn$;
revoke all on function api_private.run_review_default_deny(integer,boolean) from public, anon, authenticated, service_role;

insert into public.admin_automations(slug, name, description, managed_by, enabled, trigger, schedule, action, lifecycle_state)
values ('review_default_deny', 'Review default deny',
 'Rejects review proposals that automated research could not verify. Never publishes or changes a record.', 'system', true,
 '{"type":"schedule"}', '*/5 * * * *',
 '{"type":"cron","jobname":"review_default_deny","fn":"api_private.run_review_default_deny","command":"set statement_timeout=''110s''; select api_private.run_review_default_deny(150,false);"}',
 'active')
on conflict (slug) do nothing;
select cron.schedule(slug, schedule, public.admin_automation_effective_command(slug, action->>'command'))
 from public.admin_automations where slug = 'review_default_deny';

do $verify$
declare v jsonb;
begin
 v := api_private.run_review_default_deny(20, true);
 if v->>'dry_run' is distinct from 'true' or (v->>'closed') is null then raise exception 'P1 failed: dry run did not report: %', v; end if;
 if position('human_only' in regexp_replace(pg_get_functiondef('api_private.run_review_default_deny(integer,boolean)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0
 then raise exception 'P2 failed: human-only exclusion missing'; end if;
end $verify$;
reset lock_timeout;
