-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 20261215173051 with no repo file — the signature of
-- MCP `apply_migration`, which stamps a version and commits nothing. An applied
-- version with no file fails migration-versions on every PR in the repo and
-- makes `db push` refuse to run.
--
-- Reconstructed from `schema_migrations.statements`, which holds the PARSED
-- statements: trailing semicolons are stripped (re-added here) and any original
-- comment header is NOT recorded, so the reasoning that accompanied this
-- migration is lost. Verified by md5 against a server-computed digest.
--
-- Never re-run: `db push` matches on version and skips an applied one. The file
-- exists so history is complete and a rebuild from zero works.
-- Revisit blocked discovery when the catalogue changes; leave negative checks visible.
set local lock_timeout='5s';
create function api_private.recheck_review_venue_candidates(p_batch integer default 5,p_dry_run boolean default true)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare r record;candidate_exists boolean;checked integer:=0;requeued integer:=0;after_job jsonb;
begin
 perform api_private.assert_jev_internal();
 if auth.uid() is not null then raise exception 'Internal actor required';end if;
 if p_batch is null or p_batch not between 0 and 10 or p_dry_run is null then raise exception 'Invalid venue recheck batch';end if;
 if exists(select 1 from public.admin_automations where slug in('review_jev','review_autonomy') and not enabled)
 then return jsonb_build_object('skipped','paused');end if;
 for r in select j.case_id,(c.item->>'entity_id')::uuid event_id,to_jsonb(j) before_job
  from public.admin_review_automation_jobs j join public.admin_review_cases c on c.id=j.case_id
  where c.active and c.family='venue' and j.fingerprint=c.fingerprint and j.status='blocked'
   and j.outcome->>'reason'='missing_action_candidate'
   and case when pg_input_is_valid(j.outcome#>>'{venue_candidates,checked_at}','timestamptz')
    then (j.outcome#>>'{venue_candidates,checked_at}')::timestamptz<now()-interval '1 day' else true end
  order by j.updated_at,j.case_id limit p_batch for update of j skip locked
 loop
  checked:=checked+1;
  select exists(select 1 from api_private.jev_venue_candidate_ids(r.event_id)) into candidate_exists;
  if candidate_exists then requeued:=requeued+1;end if;
  if p_dry_run then continue;end if;
  if candidate_exists then
   update public.admin_review_automation_jobs j set status='queued',next_attempt_at=now(),lease_token=null,lease_expires_at=null,
    outcome=jsonb_build_object('reason','policy_changed','retry_policy','venue_evidence:v1','previous_outcome',j.outcome),updated_at=now()
    where case_id=r.case_id returning to_jsonb(j) into after_job;
   insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
    values('review_automation_job',r.case_id,'venue_evidence_retry:v1',r.before_job,after_job);
  else
   update public.admin_review_automation_jobs set outcome=outcome||jsonb_build_object('venue_candidates',
    jsonb_build_object('checked_at',now(),'available',false)),updated_at=now() where case_id=r.case_id;
  end if;
 end loop;
 return jsonb_build_object('dry_run',p_dry_run,'checked',checked,'candidates_available',requeued);
end $fn$;
revoke all on function api_private.recheck_review_venue_candidates(integer,boolean) from public,anon,authenticated;
grant execute on function api_private.recheck_review_venue_candidates(integer,boolean) to service_role;

do $maintenance$
declare d text;anchor text:=$a$return jsonb_build_object('optional_brand_links',$a$;
begin
 d:=regexp_replace(pg_get_functiondef('api_private.run_review_autonomy(integer,boolean)'::regprocedure),'--[^'||chr(10)||']*','','g');
 if (length(d)-length(replace(d,anchor,'')))/length(anchor)<>1 then raise exception 'Review autonomy hook changed';end if;
 execute replace(d,anchor,$a$return jsonb_build_object('venue_candidate_recovery',api_private.recheck_review_venue_candidates(least(v_limit,5),p_dry_run)) ||
  jsonb_build_object('optional_brand_links',$a$);
end $maintenance$;
;
