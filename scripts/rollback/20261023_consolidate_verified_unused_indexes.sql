-- Restore only the removed indexes; run with psql autocommit.
SET lock_timeout='30s';
SET statement_timeout='120s';
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_city_review_queue_open ON public.city_review_queue_legacy USING btree (city_id, field) WHERE (status = 'open'::text);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_fk_redirect_domain_connect_operations_workspace_i_628ac1a2 ON public.redirect_domain_connect_operations USING btree (workspace_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_fk_redirect_domain_instruction_mail_workspace_id_ea44e62f ON public.redirect_domain_instruction_mail USING btree (workspace_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_fk_redirect_domain_jobs_workspace_id_268bf7a5 ON public.redirect_domain_jobs USING btree (workspace_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS marketplace_listings_link_work_idx ON public.marketplace_listings USING btree (link_checked_at NULLS FIRST, id) WHERE (status = 'active'::text);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_fk_redirect_password_branding_workspace_id_84137e05 ON public.redirect_password_branding USING btree (workspace_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_fk_redirect_report_shares_workspace_id_1a99320b ON public.redirect_report_shares USING btree (workspace_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_fk_redirect_webhook_attempts_workspace_id_72e52240 ON public.redirect_webhook_attempts USING btree (workspace_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_fk_redirect_workspace_invitations_workspace_id_1abd6d4c ON public.redirect_workspace_invitations USING btree (workspace_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_fk_redirect_link_policies_workspace_id_86bdbe13 ON public.redirect_link_policies USING btree (workspace_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_fk_redirect_password_attempts_workspace_id_3cfaf36e ON public.redirect_password_attempts USING btree (workspace_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_fk_redirect_folder_members_workspace_id_815ed3c0 ON public.redirect_folder_members USING btree (workspace_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_fk_redirect_access_mail_workspace_id_f6bf30da ON public.redirect_access_mail USING btree (workspace_id);
