-- A trigger supplies one staging ID. Let Postgres simplify the optional ID
-- predicate so that call can use the existing review_queue entity index.
alter function public.reconcile_staging_gate_reviews(uuid, integer, boolean)
  set plan_cache_mode = 'force_custom_plan';
