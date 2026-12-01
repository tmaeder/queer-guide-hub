-- Logo quality: decide in the same pass instead of opening a review row that the
-- review autonomy pass closes a minute later.
--
-- Measured 2026-12-01: every logo_quality review_queue row written by
-- logo_quality_finish since review_autonomy went live (2026-11-30 18:58) was closed
-- by api_private.run_review_autonomy with 'logo_kept_current' -- 7,058 closures,
-- median ~1 min after insert. Each one cost a review_queue insert + update, an
-- admin_review_repairs row and a retention delete, and whether it ALSO became an
-- admin_review_cases row (opened, then closed) depended only on which of two crons
-- (autonomy */2, worklist refresh 4-59/5) ran first. On 2026-11-27, before the
-- autonomy pass existed, this path produced 16,395 cases that were later closed.
--
-- The autonomy rule is deterministic, so logo_quality_finish now applies it itself:
-- when it would open a new review row, autonomy is enabled, and the job is not in a
-- source-repair attempt (the one state autonomy leaves open), it marks the job
-- superseded / auto_kept_current -- the exact state autonomy writes -- and opens no
-- review row. No logo changes: the published logo (current, or null after a
-- quarantine) is decided earlier in the same function, exactly as before.
-- Everything else still opens a row: autonomy paused, source repair in progress.
-- An existing pending row is left alone as before (no new row either way).
--
-- Patched from pg_get_functiondef with an exactly-once anchor, not restated, so the
-- live body (which differs from older repo files) is preserved.
set local lock_timeout = '5s';

do $patch$
declare
 v_src text := pg_get_functiondef('public.logo_quality_finish(text,uuid,uuid,text,text,text,jsonb,boolean)'::regprocedure);
 v_from text := $a$   if not exists(select 1 from public.review_queue where entity_type=et and entity_id=p_id and review_type='logo_quality' and status in ('pending','open','pending_review','review')) then$a$;
 v_to text := $b$   if not exists(select 1 from public.review_queue where entity_type=et and entity_id=p_id and review_type='logo_quality' and status in ('pending','open','pending_review','review'))
    and not exists(select 1 from public.admin_automations a where a.slug='review_autonomy' and not a.enabled)
    and not (j.source_repair_attempted_at is not null and j.attempts<3) then
     -- decide_inline:v1 same outcome api_private.run_review_autonomy writes; no review row.
     update public.logo_quality_jobs set status='superseded',reason='auto_kept_current',updated_at=now()
     where entity_table=p_table and entity_id=p_id;
   elsif not exists(select 1 from public.review_queue where entity_type=et and entity_id=p_id and review_type='logo_quality' and status in ('pending','open','pending_review','review')) then$b$;
 v_hits int;
begin
 if position('elsif not exists(select 1 from public.review_queue' in v_src) > 0 then return; end if; -- already applied
 v_hits := (length(v_src) - length(replace(v_src, v_from, ''))) / length(v_from);
 if v_hits <> 1 then raise exception 'logo_quality_finish anchor found % times, expected 1', v_hits; end if;
 execute replace(v_src, v_from, v_to);
end $patch$;

do $verify$
declare v_src text := regexp_replace(pg_get_functiondef('public.logo_quality_finish(text,uuid,uuid,text,text,text,jsonb,boolean)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
begin
 if position('elsif not exists(select 1 from public.review_queue' in v_src) = 0 then raise exception 'logo_quality_finish not patched'; end if;
 if position('reason=''auto_kept_current''' in v_src) = 0 then raise exception 'inline decision missing'; end if;
 if position('insert into public.review_queue' in v_src) = 0 then raise exception 'review row path for undecidable jobs lost'; end if;
 if position('j.source_repair_attempted_at is not null and j.attempts<3' in v_src) = 0 then raise exception 'source-repair exemption lost'; end if;
end $verify$;
