-- Exact list totals must not scan wide entity rows before returning a page.
-- Include the RLS visibility input so authenticated counts can use the index too.
SET lock_timeout = '5s';
SET statement_timeout = '120s';

CREATE INDEX venues_admin_live_updated_idx ON public.venues (updated_at DESC)
  INCLUDE (safety_gated)
  WHERE duplicate_of_id IS NULL AND (review_status IS NULL OR review_status <> 'archived');
CREATE INDEX events_admin_live_updated_idx ON public.events (updated_at DESC)
  INCLUDE (safety_gated)
  WHERE duplicate_of_id IS NULL AND (status IS NULL OR status <> 'cancelled');
CREATE INDEX organizations_admin_live_updated_idx ON public.organizations (updated_at DESC)
  INCLUDE (safety_gated)
  WHERE duplicate_of_id IS NULL AND (status IS NULL OR status <> 'archived');

-- A case snapshot can outlive a source decision made by another reviewer or cron.
-- Keep the existing work-stage, staging, authorization and view options intact.
DO $migration$
DECLARE definition text; anchor text; options text;
BEGIN
  definition := pg_get_viewdef('public.admin_review_case_worklist'::regclass, true);
  SELECT array_to_string(reloptions, ', ') INTO options FROM pg_class
    WHERE oid='public.admin_review_case_worklist'::regclass;
  anchor := CASE WHEN strpos(definition,'WHERE c.active AND') > 0
    THEN 'WHERE c.active AND' ELSE 'WHERE (c.active AND' END;
  IF (length(definition)-length(replace(definition,anchor,'')))/length(anchor) <> 1 THEN
    RAISE EXCEPTION 'Expected one active-case predicate';
  END IF;
  EXECUTE 'CREATE OR REPLACE VIEW public.admin_review_case_worklist ' ||
    CASE WHEN options IS NULL THEN '' ELSE 'WITH (' || options || ') ' END || 'AS ' ||
    replace(definition, anchor, anchor || $predicate$
      (c.review_queue_type IS DISTINCT FROM 'dedup-review' OR EXISTS (
        SELECT 1 FROM public.dedup_review_queue live_pair
        WHERE live_pair.id = (c.item->>'id')::uuid AND live_pair.status = 'open'
      )) AND$predicate$);
END $migration$;

