-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 99991795956210 with no repo file — the signature of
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
-- Durable bounded cohorts for the five remaining staging domains. Parent flags
-- remain off until their live canaries are observed. No source fetcher is retired.
CREATE TABLE api_private.ingestion_domain_controls (
 domain text PRIMARY KEY CHECK(domain IN('venue','event','personality','news','marketplace')),
 target_table text NOT NULL UNIQUE,parent_slug text NOT NULL UNIQUE,
 validation_ids uuid[] DEFAULT '{}'::uuid[],
 required_flags text[] NOT NULL,stages jsonb NOT NULL CHECK(jsonb_typeof(stages)='array'),
 batch_size integer NOT NULL DEFAULT 2 CHECK(batch_size BETWEEN 1 AND 10),
 max_batches_per_hour integer NOT NULL DEFAULT 6 CHECK(max_batches_per_hour BETWEEN 1 AND 120),
 hour_start timestamptz NOT NULL DEFAULT date_trunc('hour',now()),claimed_in_hour integer NOT NULL DEFAULT 0,
 last_claimed_at timestamptz
);
CREATE TABLE api_private.ingestion_domain_queue (
 staging_id uuid PRIMARY KEY REFERENCES public.ingestion_staging(id) ON DELETE CASCADE,
 domain text NOT NULL REFERENCES api_private.ingestion_domain_controls(domain),
 generation bigint NOT NULL DEFAULT 1,processed_generation bigint NOT NULL DEFAULT 0,claimed_generation bigint,
 stage_cursor integer NOT NULL DEFAULT 0,attempts integer NOT NULL DEFAULT 0,
 next_attempt_at timestamptz NOT NULL DEFAULT now(),enqueued_at timestamptz NOT NULL DEFAULT now(),
 lease_token uuid,lease_expires_at timestamptz,last_error text,last_summary jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX ingestion_domain_queue_ready_idx ON api_private.ingestion_domain_queue(domain,next_attempt_at,enqueued_at)
 WHERE generation>processed_generation OR stage_cursor>0;
CREATE INDEX ingestion_domain_queue_lease_idx ON api_private.ingestion_domain_queue(lease_token) WHERE lease_token IS NOT NULL;
CREATE TABLE api_private.ingestion_domain_dispatch_state(singleton boolean PRIMARY KEY CHECK(singleton),last_dispatched_at timestamptz);
INSERT INTO api_private.ingestion_domain_dispatch_state VALUES(true,null);
ALTER TABLE api_private.ingestion_domain_controls ENABLE ROW LEVEL SECURITY;
ALTER TABLE api_private.ingestion_domain_queue ENABLE ROW LEVEL SECURITY;
ALTER TABLE api_private.ingestion_domain_dispatch_state ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON api_private.ingestion_domain_controls,api_private.ingestion_domain_queue,api_private.ingestion_domain_dispatch_state FROM PUBLIC,anon,authenticated;
GRANT SELECT ON api_private.ingestion_domain_controls,api_private.ingestion_domain_queue,api_private.ingestion_domain_dispatch_state TO service_role;

INSERT INTO api_private.ingestion_domain_controls(domain,target_table,parent_slug,required_flags,stages) VALUES
('venue','venues','venue_ingestion_queue',ARRAY['vn_drain_validate','vn_drain_dedup','vn_drain_review','vn_drain_commit'],
 '[{"name":"normalize","endpoint":"pipeline-normalize"},{"name":"validate","endpoint":"pipeline-validate"},{"name":"dedup","endpoint":"pipeline-deduplicate"},{"name":"review","endpoint":"pipeline-review-gate"},{"name":"commit"}]'),
('event','events','event_ingestion_queue',ARRAY['ev_drain_normalize','ev_drain_validate','ev_drain_dedup','ev_drain_quality','ev_drain_review','ev_drain_commit'],
 '[{"name":"normalize","endpoint":"pipeline-normalize"},{"name":"validate","endpoint":"pipeline-validate"},{"name":"dedup","endpoint":"pipeline-deduplicate"},{"name":"quality","endpoint":"pipeline-quality-score"},{"name":"review","endpoint":"pipeline-review-gate"},{"name":"commit"}]'),
('personality','personalities','personality_ingestion_queue',ARRAY['personality_drain_validate','personality_drain_dedup','personality_drain_review','personality_drain_commit'],
 '[{"name":"normalize","endpoint":"pipeline-normalize"},{"name":"validate","endpoint":"pipeline-validate"},{"name":"dedup","endpoint":"pipeline-deduplicate"},{"name":"review","endpoint":"pipeline-review-gate"},{"name":"commit"}]'),
('news','news_articles','news_ingestion_queue',ARRAY['news_drain_validate','news_drain_dedup','news_drain_commit','news_commit_backlog_drain'],
 '[{"name":"normalize","endpoint":"pipeline-normalize"},{"name":"validate","endpoint":"pipeline-validate"},{"name":"dedup","endpoint":"pipeline-deduplicate"},{"name":"review","endpoint":"pipeline-review-gate"},{"name":"commit"},{"name":"commit_backlog"}]'),
('marketplace','marketplace_listings','marketplace_ingestion_queue',ARRAY['mp_drain_validate','mp_drain_dedup','mp_drain_relevance_fresh','mp_drain_relevance_backlog','mp_drain_quality','mp_drain_review','mp_drain_commit','mp_drain_propagate','marketplace_commit_drain'],
 '[{"name":"normalize","endpoint":"pipeline-normalize"},{"name":"validate","endpoint":"pipeline-validate"},{"name":"relevance_fresh","endpoint":"marketplace-relevance","body":{"order":"newest","daily_cap":4000}},{"name":"relevance_backlog","endpoint":"marketplace-relevance","body":{"order":"oldest","daily_cap":4000}},{"name":"dedup","endpoint":"pipeline-deduplicate"},{"name":"quality","endpoint":"pipeline-quality-score"},{"name":"review","endpoint":"pipeline-review-gate"},{"name":"commit"},{"name":"propagate"}]');

INSERT INTO public.admin_automations(slug,name,description,managed_by,enabled,trigger,conditions,action,schedule,lifecycle_state)
SELECT parent_slug,initcap(domain)||' queued ingestion',
 'Bounded staging cohorts with existing validation, relevance, review and canonical commit gates. Owned by ingestion_queue_dispatch.',
 'system',false,'{"type":"queue"}','[]',jsonb_build_object('type','queue_domain','domain',domain),null,'paused'
FROM api_private.ingestion_domain_controls ON CONFLICT(slug) DO NOTHING;

CREATE FUNCTION api_private.ingestion_run_is_live(p_run uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $fn$
 SELECT EXISTS(SELECT 1 FROM public.pipeline_runs r WHERE r.id=p_run AND r.completed_at IS NULL
  AND r.status NOT IN('completed','failed','cancelled','timed_out','aborted'));
$fn$;
CREATE FUNCTION public.ingestion_domain_backstop_allowed(p_domain text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $fn$
 SELECT NOT EXISTS(SELECT 1 FROM api_private.ingestion_domain_queue q WHERE q.domain=p_domain AND q.lease_expires_at>now())
 AND NOT EXISTS(SELECT 1 FROM api_private.ingestion_domain_controls c JOIN public.admin_automations a ON a.slug=c.parent_slug WHERE c.domain=p_domain AND a.enabled);
$fn$;
CREATE FUNCTION public.dispatch_ingestion_domain_queue()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE v_request bigint;v_due boolean;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.admin_automations WHERE slug='ingestion_queue_dispatch' AND enabled)
 THEN RETURN '{"skipped":"paused"}';END IF;
 IF NOT pg_try_advisory_xact_lock(hashtext('ingestion_domain_claim')) THEN RETURN '{"skipped":"busy"}';END IF;
 IF (SELECT count(DISTINCT coalesce(lease_token,('00000000-0000-0000-0000-'||substr(md5(domain),1,12))::uuid)) FROM api_private.ingestion_domain_queue WHERE lease_expires_at>now())>=2
 THEN RETURN '{"skipped":"capacity"}';END IF;
 SELECT EXISTS(SELECT 1 FROM api_private.ingestion_domain_queue q
  JOIN api_private.ingestion_domain_controls c ON c.domain=q.domain
  JOIN public.admin_automations a ON a.slug=c.parent_slug AND a.enabled
  JOIN public.ingestion_staging s ON s.id=q.staging_id
  WHERE (q.generation>q.processed_generation OR q.stage_cursor>0) AND q.next_attempt_at<=now()
   AND (q.lease_expires_at IS NULL OR q.lease_expires_at<=now())
   AND (s.disposition IN('pending','approved') OR (q.domain='marketplace' AND s.disposition='committed'))
   AND (c.validation_ids IS NULL OR q.staging_id=ANY(c.validation_ids))
   AND NOT api_private.ingestion_run_is_live(s.pipeline_run_id)
   AND NOT EXISTS(SELECT 1 FROM api_private.ingestion_domain_queue busy WHERE busy.domain=q.domain AND busy.lease_expires_at>now())
   AND (c.hour_start<date_trunc('hour',now()) OR c.claimed_in_hour<c.max_batches_per_hour)
   AND NOT EXISTS(SELECT 1 FROM unnest(c.required_flags) f LEFT JOIN public.admin_automations flag ON flag.slug=f WHERE NOT coalesce(flag.enabled,false))) INTO v_due;
 IF NOT v_due THEN RETURN '{"skipped":"no_due_work"}';END IF;
 UPDATE api_private.ingestion_domain_dispatch_state SET last_dispatched_at=now()
 WHERE singleton AND (last_dispatched_at IS NULL OR last_dispatched_at<now()-interval '5 seconds');
 IF NOT FOUND THEN RETURN '{"skipped":"coalesced"}';END IF;
 SELECT net.http_post(url:='https://xqeacpakadqfxjxjcewc.supabase.co/functions/v1/ingestion-domain-worker',
  headers:=jsonb_build_object('Content-Type','application/json','x-internal-secret',
   (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='internal_invoke_secret')),
  body:='{}'::jsonb,timeout_milliseconds:=90000) INTO v_request;
 RETURN jsonb_build_object('request_id',v_request);
END $fn$;

CREATE FUNCTION api_private.enqueue_ingestion_domain()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE v_domain text;
BEGIN
 SELECT domain INTO v_domain FROM api_private.ingestion_domain_controls WHERE target_table=NEW.target_table;
 IF v_domain IS NULL THEN RETURN NULL;END IF;
 IF TG_OP='UPDATE' AND (to_jsonb(NEW)-ARRAY['updated_at','processed_at']) IS NOT DISTINCT FROM (to_jsonb(OLD)-ARRAY['updated_at','processed_at'])
 THEN RETURN NULL;END IF;
 IF NEW.disposition NOT IN('pending','approved') AND NOT(v_domain='marketplace' AND NEW.disposition='committed') THEN RETURN NULL;END IF;
 IF api_private.ingestion_run_is_live(NEW.pipeline_run_id) THEN RETURN NULL;END IF;
 INSERT INTO api_private.ingestion_domain_queue AS q(staging_id,domain)
 VALUES(NEW.id,v_domain) ON CONFLICT(staging_id) DO UPDATE SET generation=q.generation+1,
  next_attempt_at=CASE WHEN q.attempts=0 AND q.lease_expires_at IS NULL THEN now() ELSE q.next_attempt_at END;
 BEGIN PERFORM public.dispatch_ingestion_domain_queue();EXCEPTION WHEN OTHERS THEN RAISE LOG 'Ingestion wakeup deferred: %',SQLSTATE;END;
 RETURN NULL;
END $fn$;
CREATE TRIGGER ingestion_domain_queue_insert AFTER INSERT ON public.ingestion_staging FOR EACH ROW
 WHEN(NEW.target_table IN('venues','events','personalities','news_articles','marketplace_listings')) EXECUTE FUNCTION api_private.enqueue_ingestion_domain();
CREATE TRIGGER ingestion_domain_queue_update AFTER UPDATE ON public.ingestion_staging FOR EACH ROW
 WHEN(NEW.target_table IN('venues','events','personalities','news_articles','marketplace_listings')) EXECUTE FUNCTION api_private.enqueue_ingestion_domain();

CREATE FUNCTION public.claim_ingestion_domain_queue()
RETURNS TABLE(domain text,parent_slug text,target_table text,lease_token uuid,staging_ids uuid[],stage_cursor integer,stages jsonb)
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE v_first record;v_control api_private.ingestion_domain_controls%rowtype;v_ids uuid[];v_token uuid:=gen_random_uuid();
BEGIN
 IF NOT pg_try_advisory_xact_lock(hashtext('ingestion_domain_claim')) THEN RETURN;END IF;
 IF NOT EXISTS(SELECT 1 FROM public.admin_automations WHERE slug='ingestion_queue_dispatch' AND enabled) THEN RETURN;END IF;
 IF (SELECT count(DISTINCT coalesce(q.lease_token,('00000000-0000-0000-0000-'||substr(md5(q.domain),1,12))::uuid)) FROM api_private.ingestion_domain_queue q WHERE q.lease_expires_at>now())>=2 THEN RETURN;END IF;
 SELECT q.domain,q.stage_cursor INTO v_first FROM api_private.ingestion_domain_queue q
 JOIN api_private.ingestion_domain_controls c ON c.domain=q.domain
 JOIN public.admin_automations a ON a.slug=c.parent_slug AND a.enabled
 JOIN public.ingestion_staging s ON s.id=q.staging_id
 WHERE(q.generation>q.processed_generation OR q.stage_cursor>0) AND q.next_attempt_at<=now()
  AND(q.lease_expires_at IS NULL OR q.lease_expires_at<=now())
  AND(s.disposition IN('pending','approved') OR(q.domain='marketplace' AND s.disposition='committed'))
  AND (c.validation_ids IS NULL OR q.staging_id=ANY(c.validation_ids))
   AND NOT api_private.ingestion_run_is_live(s.pipeline_run_id)
  AND NOT EXISTS(SELECT 1 FROM api_private.ingestion_domain_queue busy WHERE busy.domain=q.domain AND busy.lease_expires_at>now())
  AND(c.hour_start<date_trunc('hour',now()) OR c.claimed_in_hour<c.max_batches_per_hour)
  AND NOT EXISTS(SELECT 1 FROM unnest(c.required_flags) f LEFT JOIN public.admin_automations flag ON flag.slug=f WHERE NOT coalesce(flag.enabled,false))
 ORDER BY c.last_claimed_at NULLS FIRST,q.enqueued_at,q.staging_id LIMIT 1 FOR UPDATE OF q SKIP LOCKED;
 IF NOT FOUND THEN RETURN;END IF;
 SELECT * INTO v_control FROM api_private.ingestion_domain_controls c WHERE c.domain=v_first.domain FOR UPDATE;
 SELECT array_agg(id ORDER BY created_at,id) INTO v_ids FROM(
  SELECT q.staging_id id,s.created_at FROM api_private.ingestion_domain_queue q JOIN public.ingestion_staging s ON s.id=q.staging_id
  WHERE q.domain=v_first.domain AND q.stage_cursor=v_first.stage_cursor
   AND(q.generation>q.processed_generation OR q.stage_cursor>0) AND q.next_attempt_at<=now()
   AND(q.lease_expires_at IS NULL OR q.lease_expires_at<=now())
   AND(s.disposition IN('pending','approved') OR(q.domain='marketplace' AND s.disposition='committed'))
   AND (v_control.validation_ids IS NULL OR q.staging_id=ANY(v_control.validation_ids))
   AND NOT api_private.ingestion_run_is_live(s.pipeline_run_id)
  ORDER BY q.enqueued_at,q.staging_id LIMIT v_control.batch_size FOR UPDATE OF q SKIP LOCKED
 ) claimed;
 IF coalesce(cardinality(v_ids),0)=0 THEN RETURN;END IF;
 UPDATE api_private.ingestion_domain_queue q SET lease_token=v_token,lease_expires_at=now()+interval '10 minutes',claimed_generation=q.generation
 WHERE q.staging_id=ANY(v_ids);
 UPDATE api_private.ingestion_domain_controls c SET last_claimed_at=now(),
  claimed_in_hour=CASE WHEN c.hour_start<date_trunc('hour',now()) THEN 1 ELSE c.claimed_in_hour+1 END,hour_start=date_trunc('hour',now()) WHERE c.domain=v_first.domain;
 RETURN QUERY SELECT v_first.domain::text,v_control.parent_slug,v_control.target_table,v_token,v_ids,v_first.stage_cursor::integer,v_control.stages;
END $fn$;

CREATE FUNCTION public.ingestion_domain_lease_valid(p_lease_token uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $fn$
 SELECT EXISTS(SELECT 1 FROM api_private.ingestion_domain_queue q
 JOIN api_private.ingestion_domain_controls c ON c.domain=q.domain
 JOIN public.admin_automations a ON a.slug=c.parent_slug AND a.enabled
 WHERE q.lease_token=p_lease_token AND q.lease_expires_at>now()
 AND NOT EXISTS(SELECT 1 FROM unnest(c.required_flags) f LEFT JOIN public.admin_automations flag ON flag.slug=f WHERE NOT coalesce(flag.enabled,false)))
 AND EXISTS(SELECT 1 FROM public.admin_automations WHERE slug='ingestion_queue_dispatch' AND enabled);
$fn$;

-- A successful transport is not proof that a silently failed write advanced a
-- row. Keep unchanged, still-actionable inputs retryable with bounded backoff.
CREATE FUNCTION api_private.ingestion_domain_row_ready(s public.ingestion_staging)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $fn$
 SELECT CASE WHEN s.disposition='committed' AND s.target_table='marketplace_listings' THEN
  s.classification_result @> '{"lgbti_relevant":true}' AND s.review_status='approved'
  AND EXISTS(SELECT 1 FROM public.marketplace_listings l WHERE l.id=s.target_record_id AND l.lgbti_relevance_score IS NULL)
 ELSE s.disposition IN('pending','approved') AND (
  (s.normalized_data IS NULL AND s.ai_validation_status<>'rejected')
  OR(s.ai_validation_status='pending' AND s.normalized_data IS NOT NULL)
  OR(s.ai_validation_status='approved' AND s.dedup_status='pending')
  OR(s.target_table IN('events','marketplace_listings') AND s.ai_validation_status IN('pending','approved')
   AND((s.enrichment_status='pending' AND s.enriched_data->>'quality_score' IS NULL)
    OR(s.enrichment_status='enriched' AND s.enriched_data->>'quality_status' IS NOT NULL)))
  OR(s.target_table='marketplace_listings' AND s.ai_validation_status='approved'
   AND s.classification_result IS NULL AND s.dedup_status IN('pending','unique','merge_candidate')
   AND NOT EXISTS(SELECT 1 FROM public.admin_review_decisions d WHERE d.queue_key='staging' AND d.item_id=s.id AND d.actor_kind='staff'))
  OR(s.ai_validation_status='approved' AND s.review_status='auto')
  OR(s.ai_validation_status='approved' AND coalesce(s.review_status,'auto') IN('auto','approved')
   AND coalesce(s.dedup_status,'unique') IN('unique','duplicate','merge_candidate')
   AND(s.target_table<>'marketplace_listings' OR s.classification_result @> '{"lgbti_relevant":true}')
   AND(s.target_table<>'news_articles' OR coalesce(s.enriched_data->>'quality_status','') NOT IN('','review','rejected')))
 ) END;
$fn$;
REVOKE ALL ON FUNCTION api_private.ingestion_domain_row_ready(public.ingestion_staging) FROM PUBLIC,anon,authenticated;

CREATE FUNCTION public.finish_ingestion_domain_queue(p_lease_token uuid,p_next_stage integer,p_more boolean,p_error text,p_deferred boolean,p_summary jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE v_domain text;v_count integer;v_stages integer;
BEGIN
 SELECT q.domain,jsonb_array_length(c.stages) INTO v_domain,v_stages FROM api_private.ingestion_domain_queue q
 JOIN api_private.ingestion_domain_controls c ON c.domain=q.domain WHERE q.lease_token=p_lease_token AND q.lease_expires_at>now() LIMIT 1;
 IF v_domain IS NULL THEN RAISE EXCEPTION 'stale ingestion lease' USING ERRCODE='40001';END IF;
 IF p_next_stage<0 OR p_next_stage>=v_stages THEN RAISE EXCEPTION 'invalid stage cursor';END IF;
 UPDATE api_private.ingestion_domain_queue q SET
  processed_generation=CASE WHEN s.disposition NOT IN('pending','approved') AND NOT(q.domain='marketplace' AND s.disposition='committed' AND p_more) THEN q.generation
   WHEN NOT p_more AND p_error IS NULL AND NOT coalesce(api_private.ingestion_domain_row_ready(s),false) THEN q.generation
   WHEN NOT p_more AND p_error IS NULL AND q.generation>q.claimed_generation THEN q.claimed_generation ELSE q.processed_generation END,
  stage_cursor=CASE WHEN s.disposition NOT IN('pending','approved') AND NOT(q.domain='marketplace' AND s.disposition='committed' AND p_more) THEN 0 ELSE p_next_stage END,
  attempts=CASE WHEN p_error IS NULL THEN 0 ELSE least(q.attempts+1,10) END,
  next_attempt_at=CASE WHEN p_error IS NOT NULL THEN greatest(q.lease_expires_at,now()+interval '10 minutes')
   WHEN p_deferred OR(NOT p_more AND q.generation=q.claimed_generation AND coalesce(api_private.ingestion_domain_row_ready(s),false)) THEN now()+interval '1 hour' ELSE now() END,
  lease_expires_at=CASE WHEN p_error IS NULL THEN null ELSE q.lease_expires_at END,
  lease_token=null,last_error=CASE WHEN p_error IS NOT NULL THEN left(p_error,2000)
   WHEN NOT p_more AND q.generation=q.claimed_generation AND coalesce(api_private.ingestion_domain_row_ready(s),false) THEN 'unchanged_ready_row' ELSE null END,last_summary=coalesce(p_summary,'{}')
 FROM public.ingestion_staging s WHERE s.id=q.staging_id AND q.lease_token=p_lease_token AND q.lease_expires_at>now();
 GET DIAGNOSTICS v_count=ROW_COUNT;
 RETURN jsonb_build_object('domain',v_domain,'finished',v_count,'deferred',p_deferred);
END $fn$;

-- Parent switches change schedule ownership, never the individual step flags.
CREATE FUNCTION api_private.ingestion_domain_schedule_ownership()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE c record;a record;v_job record;v_original jsonb;v_cmd text;v_schedule text;v_jobname text;
BEGIN
 IF NEW.enabled IS NOT DISTINCT FROM OLD.enabled THEN RETURN NEW;END IF;
 SELECT * INTO c FROM api_private.ingestion_domain_controls WHERE parent_slug=NEW.slug;
 IF NOT FOUND THEN RETURN NEW;END IF;
 FOR a IN SELECT * FROM public.admin_automations WHERE slug=ANY(c.required_flags) LOOP
  IF NEW.enabled THEN
   IF NOT a.action ? 'ingestion_queue_original' THEN
    SELECT j.schedule,j.command INTO v_job FROM cron.job j WHERE j.jobname=coalesce(a.action->>'jobname',a.slug);
    v_original:=jsonb_build_object('action',a.action,'schedule',a.schedule,'jobname',coalesce(a.action->>'jobname',a.slug),'command',coalesce(a.action->>'command',v_job.command));
   ELSE v_original:=a.action->'ingestion_queue_original';END IF;
   UPDATE public.admin_automations SET schedule=null,action=jsonb_build_object('type','queue_stage','parent',NEW.slug,
    'jobname',coalesce(a.action->>'jobname',a.slug),'ingestion_queue_original',v_original),updated_at=now() WHERE slug=a.slug;
   IF EXISTS(SELECT 1 FROM cron.job WHERE jobname=coalesce(a.action->>'jobname',a.slug)) THEN PERFORM cron.unschedule(coalesce(a.action->>'jobname',a.slug));END IF;
  ELSE
   v_original:=a.action->'ingestion_queue_original';IF v_original IS NULL THEN CONTINUE;END IF;
   v_cmd:=format($cmd$DO $ingestion_backstop$ BEGIN IF public.ingestion_domain_backstop_allowed(%L) THEN EXECUTE %L;END IF;END $ingestion_backstop$;$cmd$,c.domain,v_original->>'command');
   v_schedule:=v_original->>'schedule';v_jobname:=v_original->>'jobname';
   UPDATE public.admin_automations SET schedule=v_schedule,
    action=(v_original->'action')||jsonb_build_object('type','cron','jobname',v_jobname,'command',v_cmd,'ingestion_queue_original',v_original),updated_at=now() WHERE slug=a.slug;
   IF a.enabled AND v_schedule IS NOT NULL AND v_original->>'command' IS NOT NULL THEN PERFORM cron.schedule(v_jobname,v_schedule,v_cmd);END IF;
  END IF;
 END LOOP;
 RETURN NEW;
END $fn$;
CREATE TRIGGER ingestion_domain_parent_switch AFTER UPDATE OF enabled ON public.admin_automations FOR EACH ROW
 WHEN(NEW.slug IN('venue_ingestion_queue','event_ingestion_queue','personality_ingestion_queue','news_ingestion_queue','marketplace_ingestion_queue'))
 EXECUTE FUNCTION api_private.ingestion_domain_schedule_ownership();

INSERT INTO public.admin_automations(slug,name,description,managed_by,enabled,trigger,conditions,action,schedule,lifecycle_state)
VALUES('ingestion_queue_dispatch','Dispatch queued ingestion','Wake bounded per-domain staging cohorts; two active leases maximum, per-domain hourly budgets.',
 'system',true,'{"type":"schedule"}','[]',jsonb_build_object('type','cron','jobname','ingestion_queue_dispatch','command','select public.dispatch_ingestion_domain_queue();'),'* * * * *','active') ON CONFLICT(slug) DO NOTHING;
REVOKE ALL ON FUNCTION api_private.ingestion_run_is_live(uuid),api_private.enqueue_ingestion_domain(),api_private.ingestion_domain_schedule_ownership() FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.ingestion_domain_backstop_allowed(text),public.dispatch_ingestion_domain_queue(),public.claim_ingestion_domain_queue(),public.ingestion_domain_lease_valid(uuid),public.finish_ingestion_domain_queue(uuid,integer,boolean,text,boolean,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ingestion_domain_backstop_allowed(text),public.dispatch_ingestion_domain_queue(),public.claim_ingestion_domain_queue(),public.ingestion_domain_lease_valid(uuid),public.finish_ingestion_domain_queue(uuid,integer,boolean,text,boolean,jsonb) TO service_role;
SELECT public.sync_automations_to_cron(true);

-- Periodic recovery supplies rows stranded when a DAG finishes without another
-- staging write. Completed queue generations are not blindly re-enqueued.
CREATE FUNCTION public.reconcile_ingestion_domain_queue(p_limit integer DEFAULT 500)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE v_count integer;
BEGIN
 INSERT INTO api_private.ingestion_domain_queue(staging_id,domain,enqueued_at)
 SELECT s.id,c.domain,s.created_at FROM public.ingestion_staging s
 JOIN api_private.ingestion_domain_controls c ON c.target_table=s.target_table
 JOIN public.admin_automations a ON a.slug=c.parent_slug AND a.enabled
 WHERE s.disposition IN('pending','approved') AND NOT api_private.ingestion_run_is_live(s.pipeline_run_id)
 AND c.validation_ids IS NULL
 AND NOT EXISTS(SELECT 1 FROM api_private.ingestion_domain_queue q WHERE q.staging_id=s.id)
 ORDER BY s.created_at,s.id LIMIT greatest(1,least(coalesce(p_limit,500),1000)) ON CONFLICT DO NOTHING;
 GET DIAGNOSTICS v_count=ROW_COUNT;
 PERFORM public.dispatch_ingestion_domain_queue();RETURN jsonb_build_object('enqueued',v_count);
END $fn$;
REVOKE ALL ON FUNCTION public.reconcile_ingestion_domain_queue(integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.reconcile_ingestion_domain_queue(integer) TO service_role;
INSERT INTO public.admin_automations(slug,name,description,managed_by,enabled,trigger,conditions,action,schedule,lifecycle_state)
VALUES('ingestion_queue_reconcile','Recover orphaned ingestion rows','Bounded recovery of unfinished rows after their DAG has ended; held rows remain held.',
 'system',true,'{"type":"schedule"}','[]',jsonb_build_object('type','cron','jobname','ingestion_queue_reconcile','command','select public.reconcile_ingestion_domain_queue(500);'),'13,43 * * * *','active') ON CONFLICT(slug) DO NOTHING;
SELECT public.sync_automations_to_cron(true);
;
