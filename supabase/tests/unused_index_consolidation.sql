-- Read-only regression checks for the reviewed index consolidation.
BEGIN;
SET LOCAL statement_timeout='30s';
DO $checks$
DECLARE r record; missing text;
BEGIN
 FOR r IN SELECT * FROM (VALUES
 ('public.idx_city_review_queue_open','public.uq_city_review_queue_open','CREATE UNIQUE INDEX uq_city_review_queue_open ON public.city_review_queue_legacy USING btree (city_id, field) WHERE (status = ''open''::text)'),
 ('public.idx_fk_redirect_domain_connect_operations_workspace_i_628ac1a2','public.idx_fk_redirect_domain_connect_operations_workspace_i_0f08eb0e','CREATE INDEX idx_fk_redirect_domain_connect_operations_workspace_i_0f08eb0e ON public.redirect_domain_connect_operations USING btree (workspace_id, domain_id)'),
 ('public.idx_fk_redirect_domain_instruction_mail_workspace_id_ea44e62f','public.idx_fk_redirect_domain_instruction_mail_workspace_id__ff18fe43','CREATE INDEX idx_fk_redirect_domain_instruction_mail_workspace_id__ff18fe43 ON public.redirect_domain_instruction_mail USING btree (workspace_id, domain_id)'),
 ('public.idx_fk_redirect_domain_jobs_workspace_id_268bf7a5','public.idx_fk_redirect_domain_jobs_workspace_id_domain_id_6329863d','CREATE INDEX idx_fk_redirect_domain_jobs_workspace_id_domain_id_6329863d ON public.redirect_domain_jobs USING btree (workspace_id, domain_id)'),
 ('public.marketplace_listings_link_work_idx','public.marketplace_link_stale_idx','CREATE INDEX marketplace_link_stale_idx ON public.marketplace_listings USING btree (link_checked_at NULLS FIRST, id, last_seen_at) WHERE (status = ''active''::text)'),
 ('public.idx_fk_redirect_password_branding_workspace_id_84137e05','public.idx_fk_redirect_password_branding_workspace_id_logo_a_083ee035','CREATE INDEX idx_fk_redirect_password_branding_workspace_id_logo_a_083ee035 ON public.redirect_password_branding USING btree (workspace_id, logo_asset_id)'),
 ('public.idx_fk_redirect_report_shares_workspace_id_1a99320b','public.idx_fk_redirect_report_shares_workspace_id_report_id_339af6b1','CREATE INDEX idx_fk_redirect_report_shares_workspace_id_report_id_339af6b1 ON public.redirect_report_shares USING btree (workspace_id, report_id)'),
 ('public.idx_fk_redirect_webhook_attempts_workspace_id_72e52240','public.idx_fk_redirect_webhook_attempts_workspace_id_deliver_c20df254','CREATE INDEX idx_fk_redirect_webhook_attempts_workspace_id_deliver_c20df254 ON public.redirect_webhook_attempts USING btree (workspace_id, delivery_id)'),
 ('public.idx_fk_redirect_workspace_invitations_workspace_id_1abd6d4c','public.idx_fk_redirect_workspace_invitations_workspace_id_me_6146e2ba','CREATE INDEX idx_fk_redirect_workspace_invitations_workspace_id_me_6146e2ba ON public.redirect_workspace_invitations USING btree (workspace_id, member_id)'),
 ('public.idx_fk_redirect_link_policies_workspace_id_86bdbe13','public.idx_fk_redirect_link_policies_workspace_id_redirect_i_576f664f','CREATE INDEX idx_fk_redirect_link_policies_workspace_id_redirect_i_576f664f ON public.redirect_link_policies USING btree (workspace_id, redirect_id)'),
 ('public.idx_fk_redirect_password_attempts_workspace_id_3cfaf36e','public.idx_fk_redirect_password_attempts_workspace_id_redire_ed32e052','CREATE INDEX idx_fk_redirect_password_attempts_workspace_id_redire_ed32e052 ON public.redirect_password_attempts USING btree (workspace_id, redirect_id)'),
 ('public.idx_fk_redirect_folder_members_workspace_id_815ed3c0','public.idx_fk_redirect_folder_members_workspace_id_member_id_46d8af46','CREATE INDEX idx_fk_redirect_folder_members_workspace_id_member_id_46d8af46 ON public.redirect_folder_members USING btree (workspace_id, member_id)'),
 ('public.idx_fk_redirect_access_mail_workspace_id_f6bf30da','public.idx_fk_redirect_access_mail_workspace_id_request_id_21ee818d','CREATE INDEX idx_fk_redirect_access_mail_workspace_id_request_id_21ee818d ON public.redirect_access_mail USING btree (workspace_id, request_id)')
 ) AS reviewed(removed,retained,definition) LOOP
  IF to_regclass(r.removed) IS NOT NULL THEN RAISE EXCEPTION 'Redundant index remains: %',r.removed; END IF;
  IF to_regclass(r.retained) IS NULL OR pg_get_indexdef(to_regclass(r.retained)) IS DISTINCT FROM r.definition
   OR NOT EXISTS(SELECT 1 FROM pg_index WHERE indexrelid=to_regclass(r.retained) AND indisvalid AND indisready) THEN
   RAISE EXCEPTION 'Retained coverage changed: %',r.retained;
  END IF;
 END LOOP;
 SELECT string_agg(k.conname,', ') INTO missing FROM pg_constraint k
 WHERE k.contype='f' AND k.conrelid=ANY(ARRAY['public.city_review_queue_legacy'::regclass,'public.redirect_domain_connect_operations'::regclass,'public.redirect_domain_instruction_mail'::regclass,'public.redirect_domain_jobs'::regclass,'public.marketplace_listings'::regclass,'public.redirect_password_branding'::regclass,'public.redirect_report_shares'::regclass,'public.redirect_webhook_attempts'::regclass,'public.redirect_workspace_invitations'::regclass,'public.redirect_link_policies'::regclass,'public.redirect_password_attempts'::regclass,'public.redirect_folder_members'::regclass,'public.redirect_access_mail'::regclass])
 AND NOT EXISTS(SELECT 1 FROM pg_index i WHERE i.indrelid=k.conrelid AND i.indisvalid
  AND k.conkey=(string_to_array(i.indkey::text,' ')::smallint[])[1:array_length(k.conkey,1)]);
 IF missing IS NOT NULL THEN RAISE EXCEPTION 'Foreign-key coverage regressed: %',missing; END IF;
END $checks$;
ROLLBACK;
