-- Only reconcile terminal fetch receipts. Publication is owned by separate drains.
WITH receipts AS (
  SELECT job_id, min(status) AS status, min(items_staged) AS staged, min(completed_at) AS finished
  FROM public.scrape_runs
  GROUP BY job_id HAVING count(*) = 1
), repaired AS (
  UPDATE public.import_jobs_enhanced j
  SET status = r.status, completed_at = r.finished, phase = 'cleanup', progress_percentage = 100,
      pipeline_stage = CASE WHEN r.status = 'failed' THEN 'failed' ELSE 'staged' END
  FROM receipts r
  WHERE r.job_id = j.id AND j.type = 'web-scraping' AND j.source_type = 'web_scraping'
    AND j.completed_at IS NULL AND r.finished IS NOT NULL AND j.items_fetched = r.staged
    AND ((j.status = 'processing' AND j.pipeline_stage = 'ai_validation' AND r.status = 'completed' AND r.staged > 0)
      OR (j.status = 'completed' AND r.status = 'failed' AND r.staged = 0))
  RETURNING j.status
)
SELECT status, count(*) FROM repaired GROUP BY status;

-- Preserve old payloads. Never overwrite newer attempts or mark a product approved.
WITH old_rows AS (
  SELECT id, source_type, created_at, normalized_data->>'external_url' AS url
  FROM public.ingestion_staging
  WHERE target_table = 'marketplace_products' AND disposition = 'pending'
    AND created_at >= '2026-11-17 00:00:00+00' AND created_at < '2026-11-18 00:00:00+00'
    AND ai_validation_status = 'pending' AND review_status = 'auto' AND dedup_status = 'pending'
    AND source_type = normalized_data->>'source_slug' AND normalized_data->>'external_url' LIKE 'https://%'
    AND entity_type IS NULL AND target_record_id IS NULL
  FOR UPDATE
), classified AS MATERIALIZED (
  SELECT o.*, EXISTS (
    SELECT 1 FROM public.ingestion_staging n WHERE n.target_table = 'marketplace_listings'
      AND n.source_name = o.source_type AND n.source_entity_id = o.url AND n.created_at > o.created_at
  ) OR EXISTS (SELECT 1 FROM public.marketplace_listings l WHERE l.external_url = o.url) AS known
  FROM old_rows o
), skipped AS (
  UPDATE public.ingestion_staging s SET disposition = 'skipped', processed_at = now(),
    review_notes = 'Legacy scrape superseded by newer staging row or existing listing with identical URL'
  FROM classified c WHERE s.id = c.id AND c.known RETURNING s.id
), requeued AS (
  UPDATE public.ingestion_staging s SET target_table = 'marketplace_listings', entity_type = 'marketplace',
    source_name = c.source_type, source_entity_id = c.url,
    raw_data = s.raw_data || jsonb_build_object('name', s.normalized_data->>'name', 'url', c.url),
    normalized_data = s.normalized_data || jsonb_build_object('urls', jsonb_build_array(c.url),
      'metadata', jsonb_build_object('product_url', c.url, 'merchant_deep_link', c.url,
        'price', s.normalized_data->'price_amount', 'currency', s.normalized_data->'currency',
        'brand', s.normalized_data->'brand', 'business_name', s.normalized_data->'source_name'))
  FROM classified c WHERE s.id = c.id AND NOT c.known RETURNING s.id
)
SELECT (SELECT count(*) FROM skipped) AS skipped, (SELECT count(*) FROM requeued) AS requeued;
