-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 20261215164719 with no repo file — the signature of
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
-- Owner authorizes public festival programme event copy under existing gates.
-- This changes source scope only; it grants no publication or quality waiver.
set local lock_timeout='5s';
do $programme_source$
declare d text;anchor text:=$a$'eventfrog','gay-ch'$a$;
begin
 d:=regexp_replace(pg_get_functiondef('api_private.jev_staging_source_allowed(text,text)'::regprocedure),'--[^'||chr(10)||']*','','g');
 if (length(d)-length(replace(d,anchor,'')))/length(anchor)<>1
 then raise exception 'Public event source allowlist changed';end if;
 execute replace(d,anchor,$a$'festival-programme','eventfrog','gay-ch'$a$);
end $programme_source$;

-- Re-evaluate current machine jobs; no saved decision is replayed.
with eligible as (
 select j.case_id,to_jsonb(j) before_job from public.admin_review_automation_jobs j
 join public.admin_review_cases c on c.id=j.case_id
 join public.ingestion_staging s on s.id=(c.item->>'id')::uuid
 where c.active and c.item->>'queue_type'='staging' and j.fingerprint=c.fingerprint
  and j.status='blocked' and j.outcome->>'reason'='source_not_authorized'
  and s.source_name='festival-programme' and s.source_type='festival-programme'
  and s.entity_type='event' and s.target_table='events' and s.review_status='pending_review'
  and s.disposition='pending' and s.target_record_id is null
  and s.reviewed_by is null and s.reviewed_at is null and coalesce(s.review_notes,'')=''
  and s.normalized_data->>'website' like 'https://%'
  and not(coalesce(s.enriched_data->'metadata','{}') ?|
   array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker','requires_editorial_review'])
 for update of j skip locked
), changed as (
 update public.admin_review_automation_jobs j set status='queued',next_attempt_at=now(),lease_token=null,lease_expires_at=null,
  outcome=jsonb_build_object('reason','policy_changed','retry_policy','public_festival_programme:v1','previous_outcome',j.outcome),updated_at=now()
 from eligible old where j.case_id=old.case_id returning j.case_id,old.before_job,to_jsonb(j) after_job
)
insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
 select 'review_automation_job',case_id,'public_festival_programme_retry:v1',before_job,after_job from changed;
;
