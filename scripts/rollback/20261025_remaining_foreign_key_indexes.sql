-- Restore the previous index inventory only; run using psql autocommit.
SET lock_timeout='2min';
SET statement_timeout='10min';
DROP INDEX CONCURRENTLY IF EXISTS public.city_transit_service_feed_key_idx;
DROP INDEX CONCURRENTLY IF EXISTS public.email_campaigns_created_by_idx;
DROP INDEX CONCURRENTLY IF EXISTS public.email_campaigns_template_key_idx;
DROP INDEX CONCURRENTLY IF EXISTS public.email_experiments_audience_id_idx;
DROP INDEX CONCURRENTLY IF EXISTS public.email_segment_versions_created_by_idx;
DROP INDEX CONCURRENTLY IF EXISTS public.email_segments_created_by_idx;
DROP INDEX CONCURRENTLY IF EXISTS public.email_segments_updated_by_idx;
DROP INDEX CONCURRENTLY IF EXISTS public.email_subscription_tokens_confirmation_outbox_id_idx;
DROP INDEX CONCURRENTLY IF EXISTS public.email_subscription_tokens_requested_user_id_idx;
