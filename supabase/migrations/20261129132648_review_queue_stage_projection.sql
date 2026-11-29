SET LOCAL lock_timeout='15s';
SET LOCAL search_path=public,pg_temp;
CREATE OR REPLACE VIEW public.admin_review_case_worklist WITH(security_invoker=true) AS
SELECT c.id,
    c.case_key,
    c.family,
    c.stage,
    c.required_role,
    c.item,
    c.members,
    c.fingerprint,
    c.active,
    c.created_at,
    c.updated_at,
    COALESCE(a.status, j.status) AS research_status,
    COALESCE(a.attempts, j.attempts) AS attempts,
    COALESCE(a.updated_at, j.last_attempt_at) AS last_attempt_at,
    COALESCE(a.next_attempt_at, j.next_attempt_at) AS next_attempt_at,
    COALESCE(a.outcome, j.outcome) AS outcome,
        CASE
            WHEN c.stage = 'ready'::text AND a.status = 'blocked'::text AND (a.review_block_reason = ANY (ARRAY['visual_evidence_requires_human_review'::text, 'mandatory_human_publication_review'::text, 'protected_review'::text])) THEN 'ready'::text
            WHEN a.status = 'blocked'::text THEN 'blocked'::text
            WHEN a.status = ANY (ARRAY['queued'::text, 'running'::text, 'retry'::text]) THEN 'research'::text
            WHEN c.stage = 'ready'::text OR j.fingerprint = c.fingerprint AND j.review_decision_ready THEN 'ready'::text
            WHEN j.fingerprint = c.fingerprint AND j.status = 'blocked'::text THEN 'blocked'::text
            ELSE 'research'::text
        END AS work_stage,
    c.source_keys,
    c.review_member_count AS member_count,
    c.review_risk AS read_risk,
    c.review_confidence AS read_confidence
   FROM admin_review_cases c
     LEFT JOIN admin_review_research_jobs j ON j.case_id = c.id
     LEFT JOIN admin_review_automation_jobs a ON a.case_id = c.id AND a.fingerprint = c.fingerprint AND a.policy_version = 'jev-review-v1'::text
  WHERE c.active AND (c.review_queue_type IS DISTINCT FROM 'staging'::text OR (EXISTS ( SELECT 1
           FROM triage_src_staging s
          WHERE s.id = c.review_staging_id)));
