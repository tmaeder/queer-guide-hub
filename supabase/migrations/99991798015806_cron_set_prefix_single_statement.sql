-- Drop the `SET statement_timeout = ...;` prefix from 48 cron commands.
--
-- pg_cron here runs jobs over libpq (cron.use_background_workers = off). With a
-- two-statement command (`SET ...; SELECT ...`) the scheduler sometimes starts
-- no other job until the SELECT finishes: on 2026-12-22/23 every job due in
-- 06:16-06:18, 06:31-06:33, 06:46-06:48 and 07:01-07:02 waited, each window
-- spanning a SET-prefixed job, and a dozen or more failed with "job startup
-- timeout". It is intermittent (at 07:45 three SET-prefixed jobs ran 100-320 s
-- while 128 others started), so it reads as a race in how the launcher
-- collects the two results.
--
-- These 48 jobs cap themselves at 120 s or less, which the server default
-- (statement_timeout = 120 s) already enforces, so the SET is removed and the
-- command becomes one statement. Their tighter caps (20-110 s) become 120 s;
-- pg_cron never overlaps runs of the same job.
--
-- Not touched: the 50 jobs that need more than 120 s (or no limit), which
-- would fail without the SET; tag_medical_codes_sync (several statements);
-- venue_coord_snap and gate_snapshots_refresh (#7096 / #7095).
--
-- Registry first (canonical for sync_automations_to_cron), then the live job.

create temp table _cron_single on commit drop as
select j.jobid, j.jobname, j.command as old_cmd,
       regexp_replace(
         regexp_replace(j.command, '^\s*set\s+statement_timeout\s*=\s*''?[0-9a-z]*''?\s*;\s*', '', 'i'),
         '\s*;?\s*$', ';') as new_cmd
from cron.job j
where j.jobname in (
    'admin_automation_reap',
    'business_canonical_link_repair',
    'business_spine_repair',
    'catalogue_knowledge_tag_check',
    'city_lifecycle_close_archived',
    'content_dedup_health',
    'content_identity_audit',
    'cron_failure_sweep',
    'dedup_event_batch',
    'dedup_truth_city',
    'dedup_truth_country',
    'dedup_truth_group',
    'dedup_truth_hotel',
    'dedup_truth_marketplace',
    'dedup_truth_milestone',
    'dedup_truth_news',
    'dedup_truth_organization',
    'dedup_truth_personality',
    'dedup_truth_queer_village',
    'dedup_venue_batch',
    'entity_tag_options_cache',
    'event_dates_rebuild',
    'event_recurrence_horizon',
    'geo_reverify_review_backlog',
    'ingestion_queue_reconcile',
    'lavenderatlas-pipeline-recovery',
    'marketplace_facet_base_refresh',
    'marketplace_relevance_legacy_reclassify',
    'marketplace-quality-dimensions',
    'multilingual_event_review',
    'observances_index_cache',
    'organization_staging_commit',
    'review_autonomy_event_description',
    'review_autonomy_event_upcoming',
    'review_autonomy_geo_nonplace',
    'review_autonomy_news_staging',
    'review_autonomy_venues',
    'review_default_deny',
    'review_europlus_city_placeholders',
    'review_grouped_snapshot',
    'review_literal_tags',
    'review_local_maintenance',
    'review_publisher_confirmed_venues',
    'review_summary_cache',
    'review_tag_proposal_groups',
    'review_unmapped_import_tags',
    'search_reindex_drain',
    'tag_ontology_recompute'
  )
  and j.command ~* '^\s*set\s+statement_timeout\s*=\s*''?([0-9]+)(s)?''?\s*;'
  and (substring(j.command from '(?i)^\s*set\s+statement_timeout\s*=\s*''?([0-9]+)')::int between 1 and 120);

do $guard$
begin
  if exists (select 1 from _cron_single where new_cmd ~ ';.*\S' or new_cmd ~* '^\s*set\s') then
    raise exception 'cron single-statement: a rewritten command still has two statements';
  end if;
end
$guard$;

update public.admin_automations a
   set action = jsonb_set(a.action, '{command}', to_jsonb(c.new_cmd)), updated_at = now()
  from _cron_single c
 where coalesce(a.action->>'jobname', a.slug) = c.jobname
   and a.action ? 'command'
   and a.action->>'command' ~* '^\s*set\s+statement_timeout';

do $apply$
declare r record;
begin
  for r in select jobid, new_cmd from _cron_single loop
    perform cron.alter_job(r.jobid, command => r.new_cmd);
  end loop;
end
$apply$;

do $verify$
declare v_bad int;
begin
  select count(*) into v_bad from cron.job
   where jobname in (
    'admin_automation_reap',
    'business_canonical_link_repair',
    'business_spine_repair',
    'catalogue_knowledge_tag_check',
    'city_lifecycle_close_archived',
    'content_dedup_health',
    'content_identity_audit',
    'cron_failure_sweep',
    'dedup_event_batch',
    'dedup_truth_city',
    'dedup_truth_country',
    'dedup_truth_group',
    'dedup_truth_hotel',
    'dedup_truth_marketplace',
    'dedup_truth_milestone',
    'dedup_truth_news',
    'dedup_truth_organization',
    'dedup_truth_personality',
    'dedup_truth_queer_village',
    'dedup_venue_batch',
    'entity_tag_options_cache',
    'event_dates_rebuild',
    'event_recurrence_horizon',
    'geo_reverify_review_backlog',
    'ingestion_queue_reconcile',
    'lavenderatlas-pipeline-recovery',
    'marketplace_facet_base_refresh',
    'marketplace_relevance_legacy_reclassify',
    'marketplace-quality-dimensions',
    'multilingual_event_review',
    'observances_index_cache',
    'organization_staging_commit',
    'review_autonomy_event_description',
    'review_autonomy_event_upcoming',
    'review_autonomy_geo_nonplace',
    'review_autonomy_news_staging',
    'review_autonomy_venues',
    'review_default_deny',
    'review_europlus_city_placeholders',
    'review_grouped_snapshot',
    'review_literal_tags',
    'review_local_maintenance',
    'review_publisher_confirmed_venues',
    'review_summary_cache',
    'review_tag_proposal_groups',
    'review_unmapped_import_tags',
    'search_reindex_drain',
    'tag_ontology_recompute'
   ) and command ~* '^\s*set\s';
  if v_bad > 0 then
    raise exception 'cron single-statement: % job(s) still SET-prefixed', v_bad;
  end if;
  select count(*) into v_bad from public.admin_automations
   where coalesce(action->>'jobname', slug) in (
    'admin_automation_reap',
    'business_canonical_link_repair',
    'business_spine_repair',
    'catalogue_knowledge_tag_check',
    'city_lifecycle_close_archived',
    'content_dedup_health',
    'content_identity_audit',
    'cron_failure_sweep',
    'dedup_event_batch',
    'dedup_truth_city',
    'dedup_truth_country',
    'dedup_truth_group',
    'dedup_truth_hotel',
    'dedup_truth_marketplace',
    'dedup_truth_milestone',
    'dedup_truth_news',
    'dedup_truth_organization',
    'dedup_truth_personality',
    'dedup_truth_queer_village',
    'dedup_venue_batch',
    'entity_tag_options_cache',
    'event_dates_rebuild',
    'event_recurrence_horizon',
    'geo_reverify_review_backlog',
    'ingestion_queue_reconcile',
    'lavenderatlas-pipeline-recovery',
    'marketplace_facet_base_refresh',
    'marketplace_relevance_legacy_reclassify',
    'marketplace-quality-dimensions',
    'multilingual_event_review',
    'observances_index_cache',
    'organization_staging_commit',
    'review_autonomy_event_description',
    'review_autonomy_event_upcoming',
    'review_autonomy_geo_nonplace',
    'review_autonomy_news_staging',
    'review_autonomy_venues',
    'review_default_deny',
    'review_europlus_city_placeholders',
    'review_grouped_snapshot',
    'review_literal_tags',
    'review_local_maintenance',
    'review_publisher_confirmed_venues',
    'review_summary_cache',
    'review_tag_proposal_groups',
    'review_unmapped_import_tags',
    'search_reindex_drain',
    'tag_ontology_recompute'
   ) and action->>'command' ~* '^\s*set\s';
  if v_bad > 0 then
    raise exception 'cron single-statement: % registry row(s) still SET-prefixed', v_bad;
  end if;
end
$verify$;
