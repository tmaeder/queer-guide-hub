ALTER TABLE public.ingestion_staging ADD COLUMN pipeline_run_id uuid,ADD COLUMN job_id uuid,ADD COLUMN source_name text,
 ADD COLUMN enriched_data jsonb,ADD COLUMN enrichment_status text DEFAULT 'pending',ADD COLUMN classification_result jsonb,
 ADD COLUMN target_record_id uuid,ADD COLUMN processed_at timestamptz,ADD COLUMN ai_confidence_score numeric,
 ADD COLUMN ai_validation_result jsonb DEFAULT '{}',ADD COLUMN reviewed_by uuid,ADD COLUMN reviewed_at timestamptz,ADD COLUMN review_notes text,
 ADD COLUMN dedup_match_id uuid;
CREATE TABLE public.pipeline_runs(id uuid PRIMARY KEY,status text,completed_at timestamptz);
CREATE TABLE public.admin_review_decisions(queue_key text,item_id uuid,actor_kind text);
CREATE TABLE public.source_reliability(source_slug text,entity_type text,weight numeric);
CREATE FUNCTION public.assert_admin_or_internal() RETURNS void LANGUAGE plpgsql AS $$ BEGIN RETURN;END $$;
CREATE TABLE public.ingestion_events(id bigserial PRIMARY KEY,staging_id uuid,stage text,new_status text,actor text,payload jsonb,created_at timestamptz DEFAULT now());
ALTER TABLE public.marketplace_listings ADD COLUMN lgbti_relevance_score numeric,ADD COLUMN sensitivity_flags jsonb,ADD COLUMN classified_at timestamptz;
CREATE TABLE public.news_articles(id uuid PRIMARY KEY,fingerprint text,url text,quality_status text,seo_indexable boolean);
CREATE FUNCTION public.news_compute_fingerprint(text,timestamptz,uuid,text) RETURNS text LANGUAGE sql AS $$ SELECT null::text $$;
CREATE FUNCTION public.news_commit_staging_batch(uuid,uuid,integer) RETURNS TABLE(inserted integer,updated integer,skipped integer,errors integer,details jsonb) LANGUAGE sql AS $$ SELECT 0,0,0,0,'[]'::jsonb $$;
CREATE FUNCTION public.commit_venue_staging_item(p_id uuid,p_actor text) RETURNS TABLE(venue_id uuid,action text) LANGUAGE plpgsql AS $$ BEGIN UPDATE public.ingestion_staging SET disposition='committed',processed_at=now() WHERE id=p_id; RETURN QUERY SELECT p_id,'inserted'::text; END $$;
CREATE FUNCTION public.commit_event_staging_item(p_id uuid,p_actor text) RETURNS TABLE(event_id uuid,action text) LANGUAGE plpgsql AS $$ BEGIN UPDATE public.ingestion_staging SET disposition='committed',processed_at=now() WHERE id=p_id; RETURN QUERY SELECT p_id,'inserted'::text; END $$;
CREATE FUNCTION public.commit_personality_staging_item(p_id uuid,p_actor text) RETURNS TABLE(personality_id uuid,action text) LANGUAGE plpgsql AS $$ BEGIN UPDATE public.ingestion_staging SET disposition='committed',processed_at=now() WHERE id=p_id; RETURN QUERY SELECT p_id,'inserted'::text; END $$;
CREATE FUNCTION public.commit_news_staging_item(p_id uuid,p_actor text) RETURNS TABLE(article_id uuid,action text) LANGUAGE plpgsql AS $$ BEGIN UPDATE public.ingestion_staging SET disposition='committed',processed_at=now() WHERE id=p_id; RETURN QUERY SELECT p_id,'inserted'::text; END $$;
CREATE FUNCTION cron.unschedule(p_name text) RETURNS boolean LANGUAGE plpgsql AS $$ BEGIN DELETE FROM cron.job WHERE jobname=p_name;RETURN FOUND;END $$;
CREATE FUNCTION cron.schedule(p_name text,p_schedule text,p_command text) RETURNS bigint LANGUAGE plpgsql AS $$ BEGIN DELETE FROM cron.job WHERE jobname=p_name;INSERT INTO cron.job VALUES(p_name,p_schedule,p_command);RETURN 1;END $$;
INSERT INTO public.admin_automations(slug,enabled,action,schedule,lifecycle_state)
SELECT slug,true,jsonb_build_object('type','cron','jobname',slug,'command','SELECT 1;'),'0 * * * *','active' FROM unnest(ARRAY[
 'vn_drain_validate','vn_drain_dedup','vn_drain_review','vn_drain_commit',
 'ev_drain_normalize','ev_drain_validate','ev_drain_dedup','ev_drain_quality','ev_drain_review','ev_drain_commit',
 'personality_drain_validate','personality_drain_dedup','personality_drain_review','personality_drain_commit',
 'news_drain_validate','news_drain_dedup','news_drain_commit','news_commit_backlog_drain',
 'mp_drain_validate','mp_drain_dedup','mp_drain_relevance_fresh','mp_drain_relevance_backlog','mp_drain_quality','mp_drain_review','mp_drain_commit','mp_drain_propagate','marketplace_commit_drain']) slug;
INSERT INTO cron.job SELECT slug,schedule,action->>'command' FROM public.admin_automations WHERE schedule='0 * * * *';
